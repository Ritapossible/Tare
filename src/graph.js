// SERV Graph Sharding: Tare's two graphs (graphs/*.prompt.md), built in console.openserv.ai.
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
// - When a graph id is not set, or a run fails, Tare does what it did before (direct SERV calls).

import { buildUserMessage, TIME_WORDS } from "./prompt.js";
import { parseClaims, ground } from "./serv.js";
import { checkExplanation, explanationFacts } from "./explain.js";

export const GRAPH_BASE_URL = "https://inference-api.openserv.ai/v1";
export const GRAPH_ENV = { read: "TARE_GRAPH_READ", verify: "TARE_GRAPH_VERIFY" };
export const GRAPH_NAMES = { read: "tare-read-claims", verify: "tare-verify-delivery" };
const GRAPH_ID = /^gr_[A-Za-z0-9]+$/;

// { read, verify } gr_ ids from the environment; a missing or malformed id is null. TARE_GRAPHS=0 turns both off.
export function graphIdsFromEnv(env = process.env) {
  if (String(env.TARE_GRAPHS ?? "").trim() === "0") return { read: null, verify: null };
  const id = (k) => {
    const v = String(env[k] ?? "").trim();
    return GRAPH_ID.test(v) ? v : null;
  };
  return { read: id(GRAPH_ENV.read), verify: id(GRAPH_ENV.verify) };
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
      required: ["seller", "shape_ok", "note", "advertisement"],
      properties: { seller: { type: "string" }, shape_ok: { type: "boolean" }, note: PROMISE, advertisement: PROMISE },
    },
    output: {
      type: "object",
      additionalProperties: false,
      required: ["verdict", "failed", "hold", "explanation", "explanation_note", "path"],
      properties: {
        verdict: { type: "string", enum: ["clean", "dispute", "unverifiable"] },
        failed: strings,
        hold: { type: "boolean" },
        explanation: nullable("string"),
        explanation_note: nullable("string"),
        path: { type: "string", enum: ["clean", "explain"] },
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
  401: " Check SERV_API_KEY.",
  402: " The SERV account is out of credits.",
  404: " The graph id is wrong or the graph was regenerated; update the id.",
  409: " The graph needs regenerating in the console.",
  502: " A step failed; open the run in the graph's Runs panel to see which.",
};

// One graph run. Returns { output, graph, graph_id, run_id, ms }. Throws on any failure (the error
// carries run_id when SERV gave one).
export async function runGraph(graphId, input, { apiKey, fetchImpl = globalThis.fetch, baseUrl = GRAPH_BASE_URL, timeoutMs = 120_000, graph = graphId } = {}) {
  if (!GRAPH_ID.test(String(graphId ?? ""))) throw new Error(`not a graph id: ${graphId || "(empty)"}`);
  if (!apiKey) throw new Error("SERV_API_KEY is not set");
  const started = Date.now();
  const res = await fetchImpl(`${baseUrl}/responses`, {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: graphId, instructions: JSON.stringify(input) }),
  });
  const run_id = res.headers?.get?.("x-openserv-request-id") ?? null;
  const text = await res.text();
  const fail = (msg) => Object.assign(new Error(`${graph} ${msg}${run_id ? ` (run ${run_id})` : ""}`), { run_id });
  if (!res.ok) {
    let detail = text.slice(0, 200);
    try {
      detail = JSON.parse(text)?.error?.message ?? detail;
    } catch {}
    throw fail(`failed (HTTP ${res.status}): ${detail}.${HINT[res.status] ?? ""}`);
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
  return { output, graph, graph_id: graphId, run_id, ms: Date.now() - started };
}

const runRecord = (r, extra = {}) => ({ graph: r.graph, graph_id: r.graph_id, run_id: r.run_id, ms: r.ms, ...extra });

// ---------- graph 1: read the seller's text ----------
// Same contract as serv.extractClaims: → { claims, attempts, notes, graph_run }. Falls back to
// `fallback(prose)` (the direct SERV read) when the graph fails; then graph_run carries the error.
export function createGraphExtract({ graphId, apiKey, fetchImpl, fallback, source = "delivery_note" }) {
  return async (prose, opts = {}) => {
    const src = opts.source ?? source;
    let run;
    try {
      run = await runGraph(graphId, { prose: buildUserMessage(String(prose)), source: src }, { apiKey, fetchImpl, graph: GRAPH_NAMES.read });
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
const promiseOf = (claims, measured) =>
  claims && measured
    ? {
        claims: { claimed_count: claims.claimed_count ?? null, unique: claims.unique ?? null, fields: claims.fields ?? null, no_nulls: claims.no_nulls ?? null, max_age_hours: claims.max_age_hours ?? null },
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
export function verifyInput(r) {
  const shape_ok = !(r.failed ?? []).includes("shape");
  return {
    seller: r.origin,
    shape_ok,
    note: shape_ok ? promiseOf(r.claims, r.details) : null,
    advertisement: shape_ok ? promiseOf(r.advertised_claims, r.advertised_details) : null,
  };
}

// Tare's verdict over the promises the verify graph sees: the delivery note and the advertisement.
export function graphScope(r) {
  const failed = (r.failed ?? []).filter((f) => !/^(schema|requested):/.test(f));
  if (failed.length) return { verdict: "dispute", failed };
  const anyCount = [r.claims, r.advertised_claims].some((c) => c && c.claimed_count !== null && c.claimed_count !== undefined);
  return { verdict: anyCount ? "clean" : "unverifiable", failed };
}

// → { graph_run, graph_check, explanation|null, notes }. Never throws, never changes the verdict.
export function createGraphVerify({ graphId, apiKey, fetchImpl }) {
  return async (r) => {
    let run;
    try {
      run = await runGraph(graphId, verifyInput(r), { apiKey, fetchImpl, graph: GRAPH_NAMES.verify });
    } catch (err) {
      return { graph_run: { graph: GRAPH_NAMES.verify, graph_id: graphId, run_id: err?.run_id ?? null, error: String(err?.message ?? err) }, graph_check: null, explanation: null, notes: [`graph ${GRAPH_NAMES.verify} not run: ${err?.message ?? err}`] };
    }
    const o = run.output ?? {};
    const failed = Array.isArray(o.failed) ? o.failed.map(String) : null;
    const same = (a, b) => Array.isArray(a) && a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);
    // The graph checks the delivery note and the 402 advertisement. Promises it is not given (the
    // seller's API schema, the buyer's order) are left out of the comparison.
    const own = graphScope(r);
    const agrees = o.verdict === own.verdict && same(failed, own.failed);
    const graph_check = { verdict: o.verdict ?? null, failed, hold: typeof o.hold === "boolean" ? o.hold : null, agrees };
    const notes = agrees ? [] : [`graph ${GRAPH_NAMES.verify} disagreed (graph: ${o.verdict ?? "no verdict"} [${(failed ?? []).join(", ")}]); Tare's code verdict stands`];
    let explanation = null;
    const fullScope = !r.schema_claims && !r.requested_claims; // the graph saw every promise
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
