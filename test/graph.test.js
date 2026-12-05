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
    if (c.fields !== null && Object.values(m.rows_missing_field ?? {}).some((n) => n > 0)) out.push("fields");
    if (c.no_nulls === true && Object.values(m.empty_values ?? {}).some((n) => n > 0)) out.push("no_nulls");
    if (c.max_age_hours !== null && m.rows_outside_window > 0) out.push("fresh");
    return out;
  };
  const failed = !input.shape_ok ? ["shape"] : [...rules(input.note), ...(input.advertisement ? rules(input.advertisement).map((f) => `advertised:${f}`) : [])];
  const anyCount = input.note?.claims.claimed_count != null || input.advertisement?.claims.claimed_count != null;
  const verdict = failed.length ? "dispute" : anyCount ? "clean" : "unverifiable";
  return { verdict, failed, hold: verdict !== "clean" };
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
  assert.deepEqual(graphIdsFromEnv({ TARE_GRAPH_READ: " gr_abc123 ", TARE_GRAPH_VERIFY: "gr_def456" }), { read: "gr_abc123", verify: "gr_def456" });
  assert.deepEqual(graphIdsFromEnv({ TARE_GRAPH_READ: "abc", TARE_GRAPH_VERIFY: "" }), { read: null, verify: null });
  assert.deepEqual(graphIdsFromEnv({ TARE_GRAPH_READ: "gr_abc", TARE_GRAPH_VERIFY: "gr_def", TARE_GRAPHS: "0" }), { read: null, verify: null });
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
  assert.deepEqual(r.graph_check, { verdict: "dispute", failed: r.failed, hold: true, agrees: true });
  assert.deepEqual(r.graph_runs.map((x) => x.graph), ["tare-read-claims", "tare-verify-delivery"]);
  const input = g.calls.find((c) => c.body.model === VERIFY_ID).input;
  assert.deepEqual(Object.keys(input).sort(), ["advertisement", "note", "seller", "shape_ok"]);
  assert.deepEqual(Object.keys(input.note.measured).sort(), ["duplicate_ids", "empty_values", "rows", "rows_missing_field", "rows_outside_window", "unique_ids"]);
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
