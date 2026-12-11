// SERV Graph Sharding: Tare's three graphs (graphs/*.prompt.md), built in console.openserv.ai.
//
// A graph is called like a model on SERV's Responses endpoint: its gr_ id is the model name and the
// run input is JSON in `instructions`. The run id comes back in the x-openserv-request-id header and
// finds the run in the console.
//
// Tare's own code stays in charge:
// - tare-read-claims reads the seller's text. Its answer goes through the same parse rule and the
//   same grounding as a direct SERV read, so code can still only drop a claim, never add one.
// - tare-verify-delivery checks the promises against numbers code measured (never the rows). The
//   verdict and the hold are decided by check() in Tare's code first; the graph's verdict is compared
//   and any disagreement is written on the receipt. Its explanation is kept only if checkExplanation
//   accepts it against the receipt's own facts.
// - tare-check-offer checks the seller's 402 offer before payment, in code only, and the answer is
//   compared with the payment guard's (which alone decides whether Tare pays).
// - When a graph id is not set, or a run fails, Tare does what it did before (direct SERV calls).

import { buildUserMessage, TIME_WORDS } from "./prompt.js";
import { parseClaims, ground } from "./serv.js";
import { checkExplanation, explanationFacts, fieldNamer, scrubClaims, scrubMeasured } from "./explain.js";

export const GRAPH_BASE_URL = "https://inference-api.openserv.ai/v1";
export const GRAPH_ENV = { read: "TARE_GRAPH_READ", verify: "TARE_GRAPH_VERIFY", offer: "TARE_GRAPH_OFFER" };
export const GRAPH_NAMES = { read: "tare-read-claims", verify: "tare-verify-delivery", offer: "tare-check-offer" };
const GRAPH_ID = /^gr_[A-Za-z0-9]+$/;

// { read, verify, offer, verifyVersion } from the environment; a missing or malformed id is null.
// TARE_GRAPHS=0 turns every graph off. TARE_GRAPH_VERIFY_VERSION: 3 (the default: every promise
// source, retry loop; graphs/tare-verify-delivery.prompt.md) or 2 (the earlier graph: note +
// advertisement only).
export function graphIdsFromEnv(env = process.env) {
  const verifyVersion = String(env.TARE_GRAPH_VERIFY_VERSION ?? "").trim() === "2" ? 2 : 3;
  if (String(env.TARE_GRAPHS ?? "").trim() === "0") return { read: null, verify: null, offer: null, verifyVersion };
  const id = (k) => {
    const v = String(env[k] ?? "").trim();
    return GRAPH_ID.test(v) ? v : null;
  };
  return { read: id(GRAPH_ENV.read), verify: id(GRAPH_ENV.verify), offer: id(GRAPH_ENV.offer), verifyVersion };
}

// ---------- schemas (graphs/*.schema.json are written from these by scripts/graph_schemas.mjs) ----------
const nullable = (type) => ({ type: [type, "null"] });
const CLAIMS = {
  type: "object",
  additionalProperties: false,
  required: ["claimed_count", "unique", "fields", "no_nulls", "max_age_hours"],
  properties: {
    claimed_count: nullable("integer"),
    unique: nullable("boolean"),
    fields: { type: ["array", "null"], items: { type: "string" } },
    no_nulls: nullable("boolean"),
    max_age_hours: nullable("integer"),
  },
};
// Strict schemas only (the console rejects open maps): name → count becomes a list of { name, count }.
const COUNTS = {
  type: ["array", "null"],
  items: { type: "object", additionalProperties: false, required: ["name", "count"], properties: { name: { type: "string" }, count: { type: "integer" } } },
};
const countList = (map) => (map && typeof map === "object" ? Object.entries(map).map(([name, count]) => ({ name, count })) : null);
const MEASURED = {
  type: "object",
  additionalProperties: false,
  required: ["rows", "unique_ids", "duplicate_ids", "rows_missing_field", "empty_values", "rows_outside_window"],
  properties: {
    rows: { type: "integer" },
    unique_ids: { type: "integer" },
    duplicate_ids: { type: "integer" },
    rows_missing_field: COUNTS,
    empty_values: COUNTS,
    rows_outside_window: nullable("integer"),
  },
};
const PROMISE = {
  type: ["object", "null"],
  additionalProperties: false,
  required: ["claims", "measured"],
  properties: { claims: CLAIMS, measured: MEASURED },
};
const strings = { type: "array", items: { type: "string" } };
const SOURCED_PROMISE = {
  type: "object",
  additionalProperties: false,
  required: ["source", "claims", "measured"],
  properties: { source: { type: "string", enum: ["note", "advertisement", "schema", "order"] }, claims: CLAIMS, measured: MEASURED },
};

export const GRAPH_SCHEMAS = {
  "tare-read-claims": {
    input: {
      type: "object",
      additionalProperties: false,
      required: ["prose", "source"],
      properties: { prose: { type: "string" }, source: { type: "string", enum: ["advertisement", "delivery_note"] } },
    },
    output: {
      type: "object",
      additionalProperties: false,
      required: [...CLAIMS.required, "dropped", "invalid", "path"],
      properties: { ...CLAIMS.properties, dropped: strings, invalid: strings, path: { type: "string", enum: ["empty", "read", "read+window"] } },
    },
  },
  "tare-verify-delivery": {
    input: {
      type: "object",
      additionalProperties: false,
      required: ["seller", "shape_ok", "promises"],
      properties: { seller: { type: "string" }, shape_ok: { type: "boolean" }, promises: { type: "array", items: SOURCED_PROMISE } },
    },
    output: {
      type: "object",
      additionalProperties: false,
      required: ["verdict", "failed", "hold", "explanation", "explanation_note", "attempts", "path"],
      properties: {
        verdict: { type: "string", enum: ["clean", "dispute", "unverifiable"] },
        failed: strings,
        hold: { type: "boolean" },
        explanation: nullable("string"),
        explanation_note: nullable("string"),
        attempts: { type: "integer", enum: [0, 1, 2] },
        path: { type: "string", enum: ["clean", "explain", "explain+retry"] },
      },
    },
  },
  "tare-check-offer": {
    input: {
      type: "object",
      additionalProperties: false,
      required: ["seller", "offers", "caps", "schema_fields", "example_fields", "order_count", "query"],
      properties: {
        seller: { type: "string" },
        offers: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["scheme", "network", "asset", "amount"],
            properties: { scheme: { type: "string" }, network: { type: "string" }, asset: { type: "string" }, amount: nullable("string") },
          },
        },
        caps: {
          type: "object",
          additionalProperties: false,
          required: ["per_call_units", "total_left_units"],
          properties: { per_call_units: { type: "string" }, total_left_units: { type: "string" } },
        },
        schema_fields: { type: ["array", "null"], items: { type: "string" } },
        example_fields: { type: ["array", "null"], items: { type: "string" } },
        order_count: nullable("integer"),
        query: {
          type: "array",
          items: { type: "object", additionalProperties: false, required: ["name", "value"], properties: { name: { type: "string" }, value: { type: "string" } } },
        },
      },
    },
    output: {
      type: "object",
      additionalProperties: false,
      required: ["pay", "units", "reasons", "contract_notes", "path"],
      properties: {
        pay: { type: "boolean" },
        units: nullable("string"),
        reasons: strings,
        contract_notes: strings,
        path: { type: "string", enum: ["refuse", "pay"] },
      },
    },
  },
};

// ---------- transport ----------
function outputText(data) {
  if (typeof data?.output_text === "string" && data.output_text.trim()) return data.output_text;
  for (const item of Array.isArray(data?.output) ? data.output : []) {
    for (const part of Array.isArray(item?.content) ? item.content : []) {
      if (typeof part?.text === "string" && part.text.trim()) return part.text;
    }
  }
  return null;
}

const HINT = {
  400: " The input does not match this graph's input schema; check that the id belongs to this graph.",
  401: " Check SERV_API_KEY.",
  402: " The SERV account is out of credits.",
  404: " The graph id is wrong or the graph was regenerated; update the id.",
  409: " The graph needs regenerating in the console.",
  502: " A step failed; open the run in the graph's Runs panel to see which.",
};

// Token use SERV reports for a run (all nodes together), or null. Numbers only, never trusted text.
export function usageOf(data) {
  const u = data?.usage;
  if (!u || typeof u !== "object") return null;
  const n = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
  const out = { input: n(u.input_tokens), output: n(u.output_tokens), reasoning: n(u.output_tokens_details?.reasoning_tokens) };
  return out.input === null && out.output === null ? null : out;
}

// One graph run. Returns { output, graph, graph_id, run_id, ms, tokens }. Throws on any failure (the error
// carries run_id when SERV gave one).
// timeoutMs: the whole run's budget (default 120 s); a run past it is aborted and counts as failed.
export async function runGraph(graphId, input, { apiKey, fetchImpl = globalThis.fetch, baseUrl = GRAPH_BASE_URL, timeoutMs = 120_000, graph = graphId } = {}) {
  if (!GRAPH_ID.test(String(graphId ?? ""))) throw new Error(`not a graph id: ${graphId || "(empty)"}`);
  if (!apiKey) throw new Error("SERV_API_KEY is not set");
  const started = Date.now();
  const aborted = (err) => (err?.name === "TimeoutError" || err?.name === "AbortError" ? `timed out after ${timeoutMs} ms` : `request failed: ${err?.message ?? err}`);
  let res;
  try {
    res = await fetchImpl(`${baseUrl}/responses`, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: graphId, instructions: JSON.stringify(input) }),
    });
  } catch (err) {
    throw new Error(`${graph} ${aborted(err)}`);
  }
  const run_id = res.headers?.get?.("x-openserv-request-id") ?? null;
  const fail = (msg) => Object.assign(new Error(`${graph} ${msg}${run_id ? ` (run ${run_id})` : ""}`), { run_id });
  let text;
  try {
    text = await res.text();
  } catch (err) {
    throw fail(aborted(err));
  }
  if (!res.ok) {
    let detail = text.slice(0, 200);
    try {
      detail = JSON.parse(text)?.error?.message ?? detail;
    } catch {}
    throw fail(`failed (HTTP ${res.status}): ${String(detail).replace(/[.\s]+$/, "")}.${HINT[res.status] ?? ""}`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw fail("returned a body that is not JSON");
  }
  const out = outputText(data);
  if (!out) throw fail("returned no answer");
  let output;
  try {
    output = JSON.parse(out.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1"));
  } catch {
    throw fail("returned an answer that is not JSON");
  }
  return { output, graph, graph_id: graphId, run_id, ms: Date.now() - started, tokens: usageOf(data) };
}

const runRecord = (r, extra = {}) => ({ graph: r.graph, graph_id: r.graph_id, run_id: r.run_id, ms: r.ms, tokens: r.tokens ?? null, ...extra });

// ---------- graph 1: read the seller's text ----------
// Same contract as serv.extractClaims: → { claims, attempts, notes, graph_run }. Falls back to
// `fallback(prose)` (the direct SERV read) when the graph fails; then graph_run carries the error.
export function createGraphExtract({ graphId, apiKey, fetchImpl, fallback, source = "delivery_note", timeoutMs }) {
  return async (prose, opts = {}) => {
    const src = opts.source ?? source;
    let run;
    try {
      run = await runGraph(graphId, { prose: buildUserMessage(String(prose)), source: src }, { apiKey, fetchImpl, timeoutMs, graph: GRAPH_NAMES.read });
    } catch (err) {
      const out = await fallback(prose, err);
      const note = `graph ${GRAPH_NAMES.read} unavailable, read directly by SERV: ${err?.message ?? err}`;
      return { ...out, notes: [note, ...(out.notes ?? [])], graph_run: { graph: GRAPH_NAMES.read, graph_id: graphId, run_id: err?.run_id ?? null, error: String(err?.message ?? err) } };
    }
    const o = run.output ?? {};
    // The graph's DECISION nodes route on flags code computes; check the route it took against the
    // same flags here. A wrong route (e.g. "empty" on a real text) is not used: read directly instead.
    const text = String(prose).trim();
    const expectedPath = !text ? "empty" : TIME_WORDS.test(text) ? "read+window" : "read";
    if (o.path !== expectedPath) {
      const out = await fallback(prose, new Error(`${GRAPH_NAMES.read} took route "${o.path}", code expected "${expectedPath}"`));
      const note = `graph ${GRAPH_NAMES.read} took the wrong route (${o.path ?? "none"}), read directly by SERV`;
      return { ...out, notes: [note, ...(out.notes ?? [])], graph_run: runRecord(run, { path: o.path ?? null, error: `wrong route, expected ${expectedPath}` }) };
    }
    // The parse rule: an invalid answer is not used at all (same as two invalid direct reads).
    const parsed = parseClaims(JSON.stringify({ claimed_count: o.claimed_count ?? null, unique: o.unique ?? null, fields: o.fields ?? null, no_nulls: o.no_nulls ?? null, max_age_hours: o.max_age_hours ?? null }));
    if (!parsed) {
      const out = await fallback(prose, new Error(`${GRAPH_NAMES.read} answer failed the parse rule: ${JSON.stringify(o).slice(0, 200)}`));
      const note = `graph ${GRAPH_NAMES.read} answer failed the parse rule, read directly by SERV`;
      return { ...out, notes: [note, ...(out.notes ?? [])], graph_run: runRecord(run, { error: "answer failed the parse rule" }) };
    }
    // Tare's own grounding runs on top of the graph's: it can only drop more.
    const grounded = ground(parsed, prose);
    const dropped = [...new Set([...(Array.isArray(o.dropped) ? o.dropped.map(String) : []), ...grounded.dropped])];
    const notes = dropped.length ? [`claims dropped, not in the seller's text: ${dropped.join(", ")}`] : [];
    return { claims: grounded.claims, attempts: [{ raw: JSON.stringify(o), error: null, kind: "graph", run_id: run.run_id }], notes, graph_run: runRecord(run, { path: typeof o.path === "string" ? o.path : null }) };
  };
}

// ---------- graph 2: verify the delivery ----------
// A "unique" claim on records with no id at all is not checkable (check() notes it and skips it), so
// the graph is told the same: unique null.
const noIds = (m) => m && m.rows > 0 && m.unique_ids === 0 && m.duplicate_ids === 0;
const promiseOfRaw = (claims, measured) =>
  claims && measured
    ? {
        claims: { claimed_count: claims.claimed_count ?? null, unique: noIds(measured) ? null : claims.unique ?? null, fields: claims.fields ?? null, no_nulls: claims.no_nulls ?? null, max_age_hours: claims.max_age_hours ?? null },
        measured: {
          rows: measured.rows,
          unique_ids: measured.unique_ids,
          duplicate_ids: measured.duplicate_ids,
          rows_missing_field: countList(measured.rows_missing_field),
          empty_values: countList(measured.empty_values),
          rows_outside_window: measured.rows_outside_window ?? null,
        },
      }
    : null;

// The graph's input from a finished receipt: claims and code-measured numbers only (no rows, no prose).
// Version 3 sends every promise source; version 2 (the earlier graph) only the note and the 402.
export function verifyInput(r, { version = 3 } = {}) {
  const shape_ok = !(r.failed ?? []).includes("shape");
  const name = fieldNamer(); // seller-written field names never reach the graph's agent (audit S4)
  const promiseOf = (c, m) => promiseOfRaw(scrubClaims(c, name), scrubMeasured(m, name));
  if (version === 2) {
    return {
      seller: r.origin,
      shape_ok,
      note: shape_ok ? promiseOf(r.claims, r.details) : null,
      advertisement: shape_ok ? promiseOf(r.advertised_claims, r.advertised_details) : null,
    };
  }
  const sources = [
    ["note", r.claims, r.details],
    ["advertisement", r.advertised_claims, r.advertised_details],
    ["schema", r.schema_claims, r.schema_details],
    ["order", r.requested_claims, r.requested_details],
  ];
  const promises = shape_ok
    ? sources.map(([source, c, d]) => [source, promiseOf(c, d)]).filter(([, p]) => p).map(([source, p]) => ({ source, ...p }))
    : [];
  return { seller: r.origin, shape_ok, promises };
}

// Tare's verdict over the promises the verify graph sees. Version 3 sees all of them; version 2 only
// the delivery note and the advertisement.
export function graphScope(r, { version = 3 } = {}) {
  if (version === 3) return { verdict: r.status, failed: [...(r.failed ?? [])] };
  const failed = (r.failed ?? []).filter((f) => !/^(schema|requested):/.test(f));
  if (failed.length) return { verdict: "dispute", failed };
  const anyCount = [r.claims, r.advertised_claims].some((c) => c && c.claimed_count !== null && c.claimed_count !== undefined);
  return { verdict: anyCount ? "clean" : "unverifiable", failed };
}

// → { graph_run, graph_check, explanation|null, notes }. Never throws, never changes the verdict.
export function createGraphVerify({ graphId, apiKey, fetchImpl, version = 3, timeoutMs }) {
  return async (r) => {
    let run;
    try {
      run = await runGraph(graphId, verifyInput(r, { version }), { apiKey, fetchImpl, timeoutMs, graph: GRAPH_NAMES.verify });
    } catch (err) {
      return { graph_run: { graph: GRAPH_NAMES.verify, graph_id: graphId, run_id: err?.run_id ?? null, error: String(err?.message ?? err) }, graph_check: null, explanation: null, notes: [`graph ${GRAPH_NAMES.verify} not run: ${err?.message ?? err}`] };
    }
    const o = run.output ?? {};
    const failed = Array.isArray(o.failed) ? o.failed.map(String) : null;
    const same = (a, b) => Array.isArray(a) && a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);
    // The graph checks the delivery note and the 402 advertisement. Promises it is not given (the
    // seller's API schema, the buyer's order) are left out of the comparison.
    const own = graphScope(r, { version });
    const agrees = o.verdict === own.verdict && same(failed, own.failed);
    const attempts = [0, 1, 2].includes(o.attempts) ? o.attempts : null;
    const graph_check = { verdict: o.verdict ?? null, failed, hold: typeof o.hold === "boolean" ? o.hold : null, agrees, version, ...(version === 3 ? { attempts } : {}) };
    const notes = agrees ? [] : [`graph ${GRAPH_NAMES.verify} disagreed (graph: ${o.verdict ?? "no verdict"} [${(failed ?? []).join(", ")}]); Tare's code verdict stands`];
    // The route must match the code's verdict: a clean delivery never reaches a model.
    const okPaths = own.verdict === "clean" ? ["clean"] : version === 3 ? ["explain", "explain+retry"] : ["explain"];
    if (typeof o.path === "string" && !okPaths.includes(o.path)) notes.push(`graph ${GRAPH_NAMES.verify} took the ${o.path} branch, expected ${okPaths.join(" or ")}`);
    let explanation = null;
    const fullScope = version === 3 || (!r.schema_claims && !r.requested_claims); // the graph saw every promise
    if (r.status !== "clean" && fullScope && typeof o.explanation === "string") {
      const c = checkExplanation(JSON.stringify({ explanation: o.explanation }), explanationFacts(r));
      if (c.ok) explanation = c.text;
      else notes.push(`graph explanation discarded: ${c.reason}`);
    } else if (r.status !== "clean" && fullScope && o.explanation_note) {
      notes.push(`graph explanation not written: ${o.explanation_note}`);
    }
    return { graph_run: runRecord(run, { path: typeof o.path === "string" ? o.path : null }), graph_check, explanation, notes };
  };
}

// ---------- tare-check-offer ----------

// The graph's input, from the decoded 402 and what Tare read before paying. No description text.
export function offerInput({ url, challenge, caps, spent = 0n, schemaFields = null, exampleFields = null, orderCount = null }) {
  const u = new URL(url);
  const str = (v) => (typeof v === "string" ? v : v === undefined || v === null ? "" : String(v));
  const amount = (a) => {
    const v = a?.amount ?? a?.maxAmountRequired;
    return typeof v === "string" ? v : Number.isSafeInteger(v) ? String(v) : null;
  };
  const left = caps.total > spent ? caps.total - spent : 0n;
  return {
    seller: u.origin,
    offers: (Array.isArray(challenge?.accepts) ? challenge.accepts : []).map((a) => ({ scheme: str(a?.scheme), network: str(a?.network), asset: str(a?.asset), amount: amount(a) })),
    caps: { per_call_units: String(caps.perCall), total_left_units: String(left) },
    schema_fields: schemaFields,
    example_fields: exampleFields,
    order_count: Number.isInteger(orderCount) ? orderCount : null,
    query: [...u.searchParams].map(([name, value]) => ({ name, value })),
  };
}

// own: Tare's payment guard on the same challenge → { units } or { reason }. The graph never decides;
// its answer is compared with own and written on the receipt.
// → ({ url, challenge, schemaFields, exampleFields, orderCount }) → { graph_run, offer_check, notes }. Never throws.
export function createGraphOffer({ graphId, apiKey, fetchImpl, caps, spent = () => 0n, own, timeoutMs }) {
  return async ({ url, challenge, schemaFields = null, exampleFields = null, orderCount = null }) => {
    const spentNow = spent();
    const input = offerInput({ url, challenge, caps, spent: spentNow, schemaFields, exampleFields, orderCount });
    let run;
    try {
      run = await runGraph(graphId, input, { apiKey, fetchImpl, timeoutMs, graph: GRAPH_NAMES.offer });
    } catch (err) {
      return { graph_run: { graph: GRAPH_NAMES.offer, graph_id: graphId, run_id: err?.run_id ?? null, error: String(err?.message ?? err) }, offer_check: null, notes: [`graph ${GRAPH_NAMES.offer} not run: ${err?.message ?? err}`] };
    }
    const o = run.output ?? {};
    const mine = own(challenge, { spent: spentNow });
    const myPay = !mine.reason;
    const pay = typeof o.pay === "boolean" ? o.pay : null;
    const units = typeof o.units === "string" ? o.units : null;
    const agrees = pay === myPay && (!myPay || units === String(mine.units));
    const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").map((x) => x.slice(0, 200)).slice(0, 10) : []);
    const offer_check = { pay, units, reasons: list(o.reasons), contract_notes: list(o.contract_notes), agrees, guard: myPay ? "pay" : "refuse" };
    const notes = agrees ? [] : [`graph ${GRAPH_NAMES.offer} disagreed with the payment guard (graph: ${pay === null ? "no answer" : pay ? "pay" : "refuse"}; guard: ${myPay ? "pay" : `refuse, ${mine.reason}`}); the guard decides`];
    const expectedPath = myPay ? "pay" : "refuse"; // the branch the guard's decision calls for
    if (typeof o.path === "string" && o.path !== expectedPath) notes.push(`graph ${GRAPH_NAMES.offer} took the ${o.path} branch, expected ${expectedPath}`);
    return { graph_run: runRecord(run, { path: typeof o.path === "string" ? o.path : null }), offer_check, notes };
  };
}
