import { test } from "node:test";
import assert from "node:assert/strict";
import { createBuyer } from "../src/buy.js";
import { memoryStore } from "../src/store.js";
import { extractClaims } from "../src/serv.js";
import { check, parseBody } from "../src/check.js";
import { graphIdsFromEnv, runGraph, createGraphExtract, createGraphVerify, verifyInput, GRAPH_SCHEMAS } from "../src/graph.js";
import { fakeKpass, fakeServ, HONEST, A_URL, B_URL, A_ORIGIN, BODY_A, BODY_B } from "./helpers.js";

const READ_ID = "gr_TESTread0001";
const VERIFY_ID = "gr_TESTverify0001";

// The verify graph's check_promises step, written straight from graphs/tare-verify-delivery.prompt.md.
function specVerify(input) {
  const rules = ({ claims: c, measured: m }) => {
    const out = [];
    if (c.claimed_count !== null && c.claimed_count !== (c.unique === true ? m.unique_ids : m.rows)) out.push("count");
    if (c.unique === true && m.unique_ids !== m.rows) out.push("unique");
    if (c.fields !== null && (m.rows_missing_field ?? []).some((x) => x.count > 0)) out.push("fields");
    if (c.no_nulls === true && (m.empty_values ?? []).some((x) => x.count > 0)) out.push("no_nulls");
    if (c.max_age_hours !== null && m.rows_outside_window > 0) out.push("fresh");
    return out;
  };
  const PREFIX = { note: "", advertisement: "advertised:", schema: "schema:", order: "requested:" };
  const failed = !input.shape_ok ? ["shape"] : input.promises.flatMap((p) => rules(p).map((f) => PREFIX[p.source] + f));
  const anyCount = input.promises.some((p) => p.claims.claimed_count != null);
  const verdict = failed.length ? "dispute" : anyCount ? "clean" : "unverifiable";
  return { verdict, failed, hold: verdict !== "clean", attempts: verdict === "clean" ? 0 : 1, path: verdict === "clean" ? "clean" : "explain" };
}

// A fake SERV Responses endpoint that runs Tare's two graphs. Records every request body.
function fakeGraphs({ read, verify, status = 200, runId = "run_TEST_1" } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, input: JSON.parse(body.instructions) });
    const input = JSON.parse(body.instructions);
    const text = status !== 200 ? JSON.stringify({ error: { message: "Graph not found." } }) : JSON.stringify({ output_text: JSON.stringify(body.model === READ_ID ? read(input) : verify(input)) });
    return { ok: status === 200, status, headers: new Map([["x-openserv-request-id", runId]]), text: async () => text };
  };
  return { calls, fetchImpl };
}

const readFromHonest = (input) => ({ ...JSON.parse(HONEST(input.prose)), max_age_hours: null, dropped: [], invalid: [], path: "read" });

function buyer({ graphs, explain = null, serv = fakeServ(HONEST) }) {
  const store = memoryStore();
  const direct = (p) => extractClaims(p, { complete: serv.complete });
  let n = 0;
  const b = createBuyer({
    store,
    kpass: fakeKpass(),
    extract: createGraphExtract({ graphId: READ_ID, apiKey: "test-key", fetchImpl: graphs.fetchImpl, fallback: direct }),
    verifyGraph: createGraphVerify({ graphId: VERIFY_ID, apiKey: "test-key", fetchImpl: graphs.fetchImpl }),
    explain,
    promptSha256: "x",
    now: () => "2026-11-09T00:00:00.000Z",
    newId: () => `id${++n}`,
  });
  return { store, b, serv };
}

test("graph ids come from TARE_GRAPH_READ / TARE_GRAPH_VERIFY; malformed ids and TARE_GRAPHS=0 turn them off", () => {
  assert.deepEqual(graphIdsFromEnv({ TARE_GRAPH_READ: " gr_abc123 ", TARE_GRAPH_VERIFY: "gr_def456" }), { read: "gr_abc123", verify: "gr_def456", offer: null, verifyVersion: 3 });
  assert.equal(graphIdsFromEnv({ TARE_GRAPH_VERIFY: "gr_def456", TARE_GRAPH_VERIFY_VERSION: "2" }).verifyVersion, 2); // audit B4: v2 only on request
  assert.deepEqual(graphIdsFromEnv({ TARE_GRAPH_READ: "abc", TARE_GRAPH_VERIFY: "", TARE_GRAPH_OFFER: "gr_off1", TARE_GRAPH_VERIFY_VERSION: "3" }), { read: null, verify: null, offer: "gr_off1", verifyVersion: 3 });
  assert.deepEqual(graphIdsFromEnv({ TARE_GRAPH_READ: "gr_abc", TARE_GRAPH_VERIFY: "gr_def", TARE_GRAPH_OFFER: "gr_x", TARE_GRAPHS: "0" }), { read: null, verify: null, offer: null, verifyVersion: 3 });
});

test("a graph run is a Responses call: gr_ id as the model, JSON input in instructions, run id from the header", async () => {
  const g = fakeGraphs({ read: readFromHonest });
  const r = await runGraph(READ_ID, { prose: "<prose>x</prose>", source: "delivery_note" }, { apiKey: "k", fetchImpl: g.fetchImpl });
  assert.equal(g.calls[0].url, "https://inference-api.openserv.ai/v1/responses");
  assert.deepEqual(Object.keys(g.calls[0].body).sort(), ["instructions", "model"]);
  assert.equal(g.calls[0].body.model, READ_ID);
  assert.equal(r.run_id, "run_TEST_1");
  await assert.rejects(runGraph("not-a-graph", {}, { apiKey: "k", fetchImpl: g.fetchImpl }), /not a graph id/);
  const missing = fakeGraphs({ status: 404 });
  await assert.rejects(runGraph(READ_ID, {}, { apiKey: "k", fetchImpl: missing.fetchImpl }), /HTTP 404.*Graph not found.*update the id/);
});

test("the read graph gets the seller's text wrapped in <prose>, and never the rows", async () => {
  const g = fakeGraphs({ read: readFromHonest, verify: specVerify });
  const { b } = buyer({ graphs: g });
  await b.buy(A_URL);
  const read = g.calls.find((c) => c.body.model === READ_ID).input;
  assert.equal(read.source, "delivery_note");
  assert.match(read.prose, /^<prose>Delivered one thousand two hundred forty unique records.*<\/prose>$/);
  for (const c of g.calls) assert.ok(!JSON.stringify(c.body).includes("r-0368"), "no row ever leaves Tare");
});

test("Tare's own grounding runs on the graph's answer: code can drop a claim the graph kept, never add one", async () => {
  const g = fakeGraphs({ read: () => ({ claimed_count: 999, unique: true, fields: null, no_nulls: null, max_age_hours: null, dropped: [], invalid: [], path: "read" }) });
  const extract = createGraphExtract({ graphId: READ_ID, apiKey: "k", fetchImpl: g.fetchImpl, fallback: async () => assert.fail("no fallback") });
  const out = await extract("Here are some unique records.");
  assert.equal(out.claims.claimed_count, null);
  assert.equal(out.claims.unique, true);
  assert.match(out.notes[0], /dropped.*claimed_count/);
  assert.equal(out.graph_run.run_id, "run_TEST_1");
});

test("a failed or invalid graph read falls back to the direct SERV read and says so", async () => {
  const serv = fakeServ(HONEST);
  const direct = (p) => extractClaims(p, { complete: serv.complete });
  const down = fakeGraphs({ status: 404 });
  const a = await createGraphExtract({ graphId: READ_ID, apiKey: "k", fetchImpl: down.fetchImpl, fallback: direct })(JSON.parse(BODY_B).prose);
  assert.equal(a.claims.claimed_count, 200);
  assert.match(a.notes[0], /unavailable, read directly by SERV/);
  assert.match(a.graph_run.error, /404/);
  const junk = fakeGraphs({ read: () => ({ claimed_count: "lots", path: "read" }) });
  const b = await createGraphExtract({ graphId: READ_ID, apiKey: "k", fetchImpl: junk.fetchImpl, fallback: direct })(JSON.parse(BODY_B).prose);
  assert.equal(b.claims.claimed_count, 200);
  assert.match(b.notes[0], /parse rule/);
});

test("the verify graph's rules, as written in its prompt, reach the same verdict as check() on both demo sellers", () => {
  for (const body of [BODY_A, BODY_B]) {
    const { prose, rows } = parseBody(body);
    const claims = { ...JSON.parse(HONEST(`<prose>${prose}</prose>`)), max_age_hours: null };
    const local = check(rows, claims, { now: Date.parse("2026-11-09T00:00:00Z") });
    const spec = specVerify(verifyInput({ origin: "https://s.test", failed: local.failed, claims, details: local.details }));
    assert.equal(spec.verdict, local.verdict);
    assert.deepEqual(spec.failed, local.failed);
  }
});

test("the verify graph gets claims and measured numbers only; its verdict is compared, never applied", async () => {
  const g = fakeGraphs({ read: readFromHonest, verify: specVerify });
  const { b, store } = buyer({ graphs: g });
  const r = await b.buy(A_URL);
  assert.equal(r.status, "dispute");
  assert.deepEqual(r.graph_check, { verdict: "dispute", failed: r.failed, hold: true, agrees: true, version: 3, attempts: 1 });
  assert.deepEqual(r.graph_runs.map((x) => x.graph), ["tare-read-claims", "tare-verify-delivery"]);
  const input = g.calls.find((c) => c.body.model === VERIFY_ID).input;
  assert.deepEqual(Object.keys(input).sort(), ["promises", "seller", "shape_ok"]);
  assert.deepEqual(input.promises.map((p) => p.source), ["note"]);
  assert.deepEqual(Object.keys(input.promises[0].measured).sort(), ["duplicate_ids", "empty_values", "rows", "rows_missing_field", "rows_outside_window", "unique_ids"]);
  assert.ok(!JSON.stringify(input).includes("Delivered"), "no seller prose in the verify graph");

  // A graph that says "clean" on a dispute changes nothing but a note.
  const liar = fakeGraphs({ read: readFromHonest, verify: () => ({ verdict: "clean", failed: [], hold: false, explanation: null, explanation_note: null, path: "clean" }) });
  const t = buyer({ graphs: liar });
  const r2 = await t.b.buy(A_URL);
  assert.equal(r2.status, "dispute");
  assert.ok(t.store.blockEntry(A_ORIGIN), "the seller is held anyway");
  assert.equal(r2.graph_check.agrees, false);
  assert.match(r2.graph_notes[0], /disagreed.*code verdict stands/);
  assert.ok(store.blockEntry(A_ORIGIN));
});

test("the graph's explanation is kept only if code accepts it; otherwise the direct explanation is used", async () => {
  const good = "The delivery note promised 1240 unique records; 1240 rows arrived with fewer unique ids.";
  const g = fakeGraphs({ read: readFromHonest, verify: (i) => ({ ...specVerify(i), explanation: good, explanation_note: null, path: "explain" }) });
  const r = await buyer({ graphs: g, explain: async () => assert.fail("not needed") }).b.buy(A_URL);
  assert.equal(r.explanation, good);
  assert.deepEqual(r.explanation_notes, ["written by the verify graph and checked by code"]);

  const bad = fakeGraphs({ read: readFromHonest, verify: (i) => ({ ...specVerify(i), explanation: "Only 7 rows were real, a scam.", explanation_note: null, path: "explain" }) });
  const r2 = await buyer({ graphs: bad, explain: async () => ({ explanation: "fallback text", notes: [] }) }).b.buy(A_URL);
  assert.equal(r2.explanation, "fallback text");
  assert.match(r2.graph_notes.join(" "), /graph explanation discarded/);
});

test("a clean delivery is cross-checked by the graph and never explained", async () => {
  const g = fakeGraphs({ read: readFromHonest, verify: (i) => ({ ...specVerify(i), explanation: null, explanation_note: null, path: "clean" }) });
  const r = await buyer({ graphs: g, explain: async () => assert.fail("clean is never explained") }).b.buy(B_URL);
  assert.equal(r.status, "clean");
  assert.equal(r.graph_check.agrees, true);
  assert.equal(r.explanation, undefined);
});

test("a verify graph outage leaves the verdict, the hold and the direct explanation as they were", async () => {
  const g = fakeGraphs({ read: readFromHonest });
  const fetchImpl = async (url, init) => (JSON.parse(init.body).model === VERIFY_ID ? Promise.reject(new Error("socket hang up")) : g.fetchImpl(url, init));
  const { b, store } = buyer({ graphs: { fetchImpl }, explain: async () => ({ explanation: "direct", notes: [] }) });
  const r = await b.buy(A_URL);
  assert.equal(r.status, "dispute");
  assert.ok(store.blockEntry(A_ORIGIN));
  assert.equal(r.explanation, "direct");
  assert.equal(r.graph_check, null);
  assert.match(r.graph_notes[0], /not run: .*socket hang up/);
});

test("the schemas pasted into the console are strict objects", () => {
  for (const { input, output } of Object.values(GRAPH_SCHEMAS)) {
    for (const s of [input, output]) {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
    }
  }
});

test("graph runs on the receipt page are escaped, and a disagreement says code's verdict stands", async () => {
  const { graphRunsHTML } = await import("../web/assets/render.js");
  const html = graphRunsHTML({
    graph_runs: [{ graph: "tare-read-claims", graph_id: READ_ID, run_id: "<img src=x>", ms: 812, path: "read" }],
    graph_check: { verdict: "clean", failed: [], hold: false, agrees: false },
  });
  assert.ok(!html.includes("<img"));
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /code verdict stands; graphs never decide/);
  assert.equal(graphRunsHTML({}), "");
});

test("a read graph that takes the wrong route is not trusted: Tare reads directly", async () => {
  const serv = fakeServ(HONEST);
  const direct = (p) => extractClaims(p, { complete: serv.complete });
  const g = fakeGraphs({ read: () => ({ claimed_count: null, unique: null, fields: null, no_nulls: null, max_age_hours: null, dropped: [], invalid: [], path: "empty" }) });
  const out = await createGraphExtract({ graphId: READ_ID, apiKey: "k", fetchImpl: g.fetchImpl, fallback: direct })(JSON.parse(BODY_B).prose);
  assert.equal(out.claims.claimed_count, 200);
  assert.match(out.notes[0], /wrong route \(empty\)/);
});

import { usageOf } from "../src/graph.js";
import { graphRunsHTML as runsHTML2 } from "../web/assets/render.js";

test("usageOf keeps only whole token counts SERV reported", () => {
  assert.deepEqual(usageOf({ usage: { input_tokens: 1942, output_tokens: 33, output_tokens_details: { reasoning_tokens: 0 } } }), { input: 1942, output: 33, reasoning: 0 });
  assert.equal(usageOf({}), null);
  assert.equal(usageOf({ usage: { input_tokens: "lots" } }), null);
  assert.deepEqual(usageOf({ usage: { input_tokens: -1, output_tokens: 5 } }), { input: null, output: 5, reasoning: null });
});

test("graph card shows time and tokens per run and the totals, all escaped", () => {
  const html = runsHTML2({
    graph_runs: [
      { graph: "tare-read-claims", run_id: "r1", path: "read", ms: 1200, tokens: { input: 2000, output: 40 } },
      { graph: "tare-verify-delivery", run_id: "r2", path: "<b>clean</b>", ms: 800, tokens: null },
    ],
  });
  assert.match(html, /2000 \/ 40/);
  assert.match(html, /2 graph runs on this receipt: 2000 ms, 2000 tokens in and 40 out/);
  assert.doesNotMatch(html, /<b>clean/);
});

// ---- verify graph v3: every promise source, the retry branch; v2 compatibility -----------------

import { offerInput, createGraphOffer, graphScope } from "../src/graph.js";
import { checkPassportChallenge, BASE_USDC, PASSPORT_CAPS, MAINNET_USDC } from "../src/kpass.js";

const WEATHER = JSON.stringify({ city: "Tokyo", days: [{ date: "2026-12-06", temp_max_c: 14 }, { date: "2026-12-07", temp_max_c: 15 }] });

function jsonBuyer({ graphs, explain = null, version = 3, checkOffer = null, readAdvertisement = null }) {
  const store = memoryStore();
  let n = 0;
  const b = createBuyer({
    store,
    kpass: { async execute() { return { status: 200, bodyText: WEATHER, paymentHash: "0xTEST_HASH_W", raw: "(fake)" }; } },
    extract: async () => assert.fail("no seller text to read"),
    verifyGraph: createGraphVerify({ graphId: VERIFY_ID, apiKey: "test-key", fetchImpl: graphs.fetchImpl, version }),
    readApiSchema: async () => ({ url: "https://w.test/openapi.json", doc: { components: {} }, schema: { type: "object", properties: { days: { type: "array", items: { type: "object", required: ["date", "temp_max_c", "wind_max_kmh"] } } } } }),
    checkOffer,
    readAdvertisement,
    explain,
    promptSha256: "x",
    now: () => "2026-12-06T00:00:00.000Z",
    newId: () => `w${++n}`,
  });
  return { store, buy: (u, o) => b.buy(u, o) };
}

test("verify v3 sees the seller's API schema and the buyer's order, and agrees with code on both", async () => {
  const g = fakeGraphs({ verify: specVerify });
  const r = await jsonBuyer({ graphs: g, explain: async () => ({ explanation: "direct", notes: [] }) }).buy("https://w.test/weather?days=3", { expect: { count: 3 } });
  assert.equal(r.status, "dispute");
  assert.deepEqual(r.failed, ["schema:fields", "requested:count"]);
  const input = g.calls.find((c) => c.body.model === VERIFY_ID).input;
  assert.deepEqual(input.promises.map((p) => p.source), ["schema", "order"]);
  assert.ok(!JSON.stringify(input).includes("Tokyo"), "no delivered values reach the graph");
  assert.equal(r.graph_check.agrees, true);
});

test("verify v3: an explanation accepted on the retry branch is kept; a clean route on a dispute is noted", async () => {
  const text = "The buyer's order asked for 3 records and 2 arrived.";
  const g = fakeGraphs({ verify: (i) => ({ ...specVerify(i), explanation: text, explanation_note: null, attempts: 2, path: "explain+retry" }) });
  const r = await jsonBuyer({ graphs: g, explain: async () => assert.fail("graph explanation used") }).buy("https://w.test/weather?days=3", { expect: { count: 3 } });
  assert.equal(r.explanation, text);
  assert.equal(r.graph_check.attempts, 2);
  assert.equal(r.graph_runs.at(-1).path, "explain+retry");

  const wrong = fakeGraphs({ verify: (i) => ({ ...specVerify(i), explanation: null, explanation_note: null, path: "clean" }) });
  const r2 = await jsonBuyer({ graphs: wrong, explain: async () => ({ explanation: "direct", notes: [] }) }).buy("https://w.test/weather?days=3", { expect: { count: 3 } });
  assert.match(r2.graph_notes.join(" "), /took the clean branch, expected explain or explain\+retry/);
  assert.equal(r2.status, "dispute");
});

test("verify v2 (the earlier graph) still gets its own input, and is compared only on what it sees", async () => {
  const v2 = (input) => {
    assert.deepEqual(Object.keys(input).sort(), ["advertisement", "note", "seller", "shape_ok"]);
    return { verdict: "unverifiable", failed: [], hold: true, explanation: null, explanation_note: null, path: "explain" };
  };
  const r = await jsonBuyer({ graphs: fakeGraphs({ verify: v2 }), version: 2, explain: async () => ({ explanation: "direct", notes: [] }) }).buy("https://w.test/weather?days=3", { expect: { count: 3 } });
  assert.equal(r.graph_check.agrees, true);
  assert.equal(r.explanation, "direct");
  assert.deepEqual(graphScope(r, { version: 2 }), { verdict: "unverifiable", failed: [] });
});

// ---- tare-check-offer: before payment, code only, compared with the guard --------------------

const OFFER = { scheme: "exact", network: BASE_USDC.network, asset: BASE_USDC.asset, amount: "10000", payTo: "0x" + "0".repeat(40) };
const CHALLENGE = {
  accepts: [OFFER, { scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", amount: "10000" }],
  extensions: { bazaar: { info: { output: { example: { city: "Tokyo", days: [{ date: "2026-02-21", temp_max_c: 15.2 }] } } } } },
};
// The offer graph's steps, written straight from graphs/tare-check-offer.prompt.md.
function specOffer(i) {
  const reasons = [];
  if (!i.offers.length) reasons.push("no payment options");
  const net = (n) => (n === "base" ? "eip155:8453" : n);
  const native = (o) => MAINNET_USDC.some((u) => u.network === net(o.network) && String(o.asset).toLowerCase() === u.asset.toLowerCase());
  let max = null;
  for (const o of i.offers) {
    if (o.scheme !== "exact" || !native(o)) reasons.push(`${o.scheme} on ${o.network} is not native USDC with the exact scheme`);
    if (typeof o.amount !== "string" || !/^\d+$/.test(o.amount)) reasons.push(`unreadable amount on ${o.network}`);
    else {
      if (BigInt(o.amount) > BigInt(i.caps.per_call_units)) reasons.push(`${o.amount} units on ${o.network} is above the per-call cap`);
      if (max === null || BigInt(o.amount) > max) max = BigInt(o.amount);
    }
  }
  const base = i.offers.find((o) => o.scheme === "exact" && net(o.network) === "eip155:8453" && o.asset.toLowerCase() === BASE_USDC.asset.toLowerCase());
  if (!base) reasons.push("no exact USDC offer on Base");
  if (max !== null && max > BigInt(i.caps.total_left_units)) reasons.push("above what is left of the total budget");
  const pay = reasons.length === 0;
  const contract_notes = [];
  if (pay) {
    if (i.schema_fields && i.example_fields) for (const f of i.schema_fields) if (!i.example_fields.includes(f)) contract_notes.push(`the seller's own example omits required field ${f}`);
    if (i.order_count !== null) {
      const m = i.query.find((q) => /^\d+$/.test(q.value) && Number(q.value) === i.order_count);
      contract_notes.push(m ? `the order (${i.order_count}) matches the query ${m.name}=${m.value}` : `the order (${i.order_count}) is not a value in the query`);
    }
  }
  return { pay, units: pay ? String(max) : null, reasons, contract_notes, path: pay ? "pay" : "refuse" };
}
const OFFER_ID = "gr_TESToffer0001";
function offerGraph(fn, { spent = () => 0n } = {}) {
  const calls = [];
  const fetchImpl = async (_u, init) => {
    const body = JSON.parse(init.body);
    calls.push(JSON.parse(body.instructions));
    return { ok: true, status: 200, headers: new Map([["x-openserv-request-id", "run_TEST_offer"]]), text: async () => JSON.stringify({ output_text: JSON.stringify(fn(JSON.parse(body.instructions))) }) };
  };
  const check = createGraphOffer({ graphId: OFFER_ID, apiKey: "k", fetchImpl, caps: PASSPORT_CAPS, spent, own: (ch, o) => checkPassportChallenge(ch, { ...o, caps: PASSPORT_CAPS }) });
  return { calls, check };
}

test("offerInput: amounts as strings, the budget left, the query; never the description", () => {
  const i = offerInput({ url: "https://w.test/f?city=Tokyo&days=3", challenge: { ...CHALLENGE, resource: { description: "Daily forecast" } }, caps: PASSPORT_CAPS, spent: 140_000n, orderCount: 3 });
  assert.deepEqual(i.caps, { per_call_units: "20000", total_left_units: "10000" });
  assert.deepEqual(i.query, [{ name: "city", value: "Tokyo" }, { name: "days", value: "3" }]);
  assert.equal(i.offers[0].amount, "10000");
  assert.ok(!JSON.stringify(i).includes("Daily forecast"));
});

test("offer graph agrees with the guard on a Base USDC offer, and reads the seller's own contract", async () => {
  const g = offerGraph(specOffer);
  const o = await g.check({ url: "https://w.test/f?days=3", challenge: CHALLENGE, schemaFields: ["date", "temp_max_c", "wind_max_kmh"], exampleFields: ["date", "temp_max_c"], orderCount: 3 });
  assert.equal(o.offer_check.agrees, true);
  assert.equal(o.offer_check.units, "10000");
  assert.deepEqual(o.offer_check.contract_notes, ["the seller's own example omits required field wind_max_kmh", "the order (3) matches the query days=3"]);
  assert.deepEqual(o.notes, []);
});

test("offer graph saying pay where the guard refuses is only a note: the guard decides", async () => {
  const g = offerGraph(() => ({ pay: true, units: "50000", reasons: [], contract_notes: [], path: "pay" }));
  const o = await g.check({ url: "https://w.test/f", challenge: { accepts: [{ ...OFFER, amount: "50000" }] } });
  assert.equal(o.offer_check.agrees, false);
  assert.equal(o.offer_check.guard, "refuse");
  assert.match(o.notes[0], /disagreed with the payment guard.*the guard decides/);
});

test("the offer graph runs before payment and lands on the receipt with its run", async () => {
  const g = offerGraph(specOffer);
  const r = await jsonBuyer({
    graphs: fakeGraphs({ verify: specVerify }),
    explain: async () => ({ explanation: "direct", notes: [] }),
    checkOffer: g.check,
    readAdvertisement: async () => ({ description: null, challenge: CHALLENGE }),
  }).buy("https://w.test/weather?days=2", { expect: { count: 2 } });
  assert.equal(g.calls.length, 1);
  assert.equal(r.offer_check.agrees, true);
  assert.deepEqual(r.offer_check.contract_notes, ["the seller's own example omits required field wind_max_kmh", "the order (2) matches the query days=2"]);
  assert.equal(r.graph_runs[0].graph, "tare-check-offer");
});

test("offer graph spec agrees with the Passport guard on every case, including non-USDC options", async () => {
  const SOL = { scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", amount: "10000" };
  const cases = [
    [OFFER],
    [OFFER, SOL],
    [OFFER, { ...SOL, amount: "15000" }], // units = the most any option may take
    [OFFER, { ...OFFER, asset: "0xTESTnotUSDC" }], // a fake asset beside real USDC
    [OFFER, { ...SOL, scheme: "upto" }],
    [SOL], // no Base offer
    [{ ...OFFER, amount: "30000" }],
    [{ ...OFFER, amount: null }],
  ];
  for (const accepts of cases) {
    const g = offerGraph(specOffer);
    const o = await g.check({ url: "https://w.test/f", challenge: { accepts } });
    assert.equal(o.offer_check.agrees, true, JSON.stringify(accepts));
  }
});

test("a graph run past its time budget is aborted and named; the read falls back and the verify verdict stands", async () => {
  // A fetch that never answers until its signal aborts it. The interval keeps the event loop alive
  // as an open socket would (AbortSignal.timeout's own timer does not).
  const hang = async (_url, init) =>
    new Promise((_, reject) => {
      const alive = setInterval(() => {}, 1000);
      init.signal.addEventListener("abort", () => (clearInterval(alive), reject(init.signal.reason)), { once: true });
    });
  await assert.rejects(runGraph(READ_ID, {}, { apiKey: "k", fetchImpl: hang, timeoutMs: 30, graph: "tare-read-claims" }), /^Error: tare-read-claims timed out after 30 ms$/);

  let fellBack = null;
  const read = createGraphExtract({ graphId: READ_ID, apiKey: "k", fetchImpl: hang, timeoutMs: 30, fallback: async (_p, err) => ((fellBack = err.message), { claims: null, attempts: [], notes: [] }) });
  const out = await read("Delivered 200 records.");
  assert.equal(fellBack, "tare-read-claims timed out after 30 ms");
  assert.match(out.graph_run.error, /timed out after 30 ms/);

  const verify = createGraphVerify({ graphId: VERIFY_ID, apiKey: "k", fetchImpl: hang, timeoutMs: 30 });
  const receipt = { origin: "https://seller.example", status: "dispute", failed: ["count"], claims: { claimed_count: 2, unique: null, fields: null, no_nulls: null, max_age_hours: null }, details: { rows: 1, unique_ids: 1, duplicate_ids: 0, rows_missing_field: {}, empty_values: {}, rows_outside_window: null } };
  const g = await verify(receipt);
  assert.equal(g.graph_check, null);
  assert.equal(g.explanation, null);
  assert.match(g.notes[0], /not run: tare-verify-delivery timed out after 30 ms/);
  assert.equal(receipt.status, "dispute"); // never changed by a failed graph
});

test("a network error before any answer names the graph", async () => {
  const down = async () => {
    throw new TypeError("fetch failed");
  };
  await assert.rejects(runGraph(READ_ID, {}, { apiKey: "k", fetchImpl: down, graph: "tare-read-claims" }), /^Error: tare-read-claims request failed: fetch failed$/);
});

test("an HTTP error reads cleanly on the receipt: one full stop, and a hint for the wrong graph's input", async () => {
  const missing = fakeGraphs({ status: 404 });
  await assert.rejects(runGraph(READ_ID, {}, { apiKey: "k", fetchImpl: missing.fetchImpl }), (e) => !/\.\./.test(e.message) && /Graph not found\. The graph id is wrong/.test(e.message));
  const wrong = fakeGraphs({ status: 400 });
  await assert.rejects(runGraph(READ_ID, {}, { apiKey: "k", fetchImpl: wrong.fetchImpl }), /HTTP 400.*check that the id belongs to this graph/);
});
