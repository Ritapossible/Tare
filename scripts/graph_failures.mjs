// Live failure paths of Tare's SERV graphs, with no payment and no seller contacted: a graph id that
// does not exist, the wrong graph's input, and a time budget too short to finish. Each case goes through
// the same wrappers a buy uses (src/graph.js) and checks what Tare does when a graph fails: the read
// falls back to the direct SERV read (stubbed here, so the run makes no direct call), the verify verdict
// and the payment guard's decision never change, and the receipt carries the error.
//
//   TARE_GRAPH_READ=gr_... TARE_GRAPH_VERIFY=gr_... TARE_GRAPH_OFFER=gr_... node scripts/graph_failures.mjs [--save]
//
// --save also writes graphs/eval/<date>-failures.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { loadEnv } from "../src/tare.js";
import { graphIdsFromEnv, createGraphExtract, createGraphVerify, createGraphOffer, GRAPH_ENV } from "../src/graph.js";
import { checkPassportChallenge, PASSPORT_CAPS, BASE_USDC } from "../src/kpass.js";

loadEnv();
const ids = graphIdsFromEnv();
const apiKey = process.env.SERV_API_KEY;
if (!ids.read || !ids.verify || !ids.offer) {
  console.error(`Set ${GRAPH_ENV.read}, ${GRAPH_ENV.verify} and ${GRAPH_ENV.offer} to the gr_ ids from console.openserv.ai.`);
  process.exit(2);
}
if (!apiKey) {
  console.error("Set SERV_API_KEY (in .env or the environment).");
  process.exit(2);
}

const MISSING = "gr_0000000000000000"; // an id no graph has
const SHORT_MS = 300; // far below any real run (the fastest runs take about 500 ms)
const PROSE = "Delivered two hundred records, fields id and ts, no nulls.";

// The direct-read fallback, stubbed: records that Tare reached it and why.
const fallbackSpy = () => {
  const spy = { reason: null };
  spy.fn = async (_prose, err) => {
    spy.reason = String(err?.message ?? err);
    return { claims: null, attempts: [], notes: ["(direct read stubbed in this check)"] };
  };
  return spy;
};
// A dispute receipt as check() writes it: 2 records promised, 1 delivered.
const disputeReceipt = () => ({
  origin: "https://seller.example",
  status: "dispute",
  failed: ["count"],
  claims: { claimed_count: 2, unique: null, fields: null, no_nulls: null, max_age_hours: null },
  details: { rows: 1, unique_ids: 1, duplicate_ids: 0, rows_missing_field: {}, empty_values: {}, rows_outside_window: null },
  count: 1,
  unique_count: 1,
});
const own = (ch, o) => checkPassportChallenge(ch, { ...o, caps: PASSPORT_CAPS });
const payOffer = { accepts: [{ scheme: "exact", network: BASE_USDC.network, asset: BASE_USDC.asset, amount: "10000" }] };
const offerCall = { url: "https://weather.example/weather/forecast?city=Tokyo&days=3", challenge: payOffer };
const servSaid = (err) => {
  const m = /HTTP (\d+)/.exec(err ?? "");
  return m ? `HTTP ${m[1]}` : /timed out/.test(err ?? "") ? "no answer in time (aborted)" : err ? "error" : "an answer";
};

const results = [];
async function run(name, fn) {
  const started = Date.now();
  let r;
  try {
    r = await fn();
  } catch (err) {
    r = { pass: false, serv: "threw", tare: `uncaught: ${err?.message ?? err}` };
  }
  r = { case: name, ...r, ms: Date.now() - started };
  results.push(r);
  console.log(`${r.pass ? "PASS" : "FAIL"}  ${name}\n      SERV: ${r.serv}${r.run_id ? ` (run ${r.run_id})` : ""}\n      Tare: ${r.tare}`);
}

// 1-3. A graph id that does not exist, for each graph.
await run("tare-read-claims, graph id that does not exist", async () => {
  const spy = fallbackSpy();
  const out = await createGraphExtract({ graphId: MISSING, apiKey, fallback: spy.fn })(PROSE);
  const err = out.graph_run?.error ?? null;
  return { pass: Boolean(spy.reason) && Boolean(err), serv: servSaid(err), run_id: out.graph_run?.run_id ?? null, tare: spy.reason ? `read directly instead; the receipt notes "${out.notes[0]}"` : "did not fall back", error: err };
});
await run("tare-verify-delivery, graph id that does not exist", async () => {
  const receipt = disputeReceipt();
  const g = await createGraphVerify({ graphId: MISSING, apiKey })(receipt);
  const err = g.graph_run?.error ?? null;
  const pass = g.graph_check === null && g.explanation === null && receipt.status === "dispute" && Boolean(err);
  return { pass, serv: servSaid(err), run_id: g.graph_run?.run_id ?? null, tare: `verdict stays ${receipt.status}, no graph check, no graph explanation; note "${g.notes[0]}"`, error: err };
});
await run("tare-check-offer, graph id that does not exist", async () => {
  const o = await createGraphOffer({ graphId: MISSING, apiKey, caps: PASSPORT_CAPS, own })(offerCall);
  const err = o.graph_run?.error ?? null;
  const guard = own(payOffer, { spent: 0n });
  const pass = o.offer_check === null && !guard.reason && Boolean(err);
  return { pass, serv: servSaid(err), run_id: o.graph_run?.run_id ?? null, tare: `the payment guard alone decides (pay ${guard.units} units); note "${o.notes[0]}"`, error: err };
});

// 4-5. The wrong graph: a real graph given another graph's input.
await run("verify input sent to the read graph", async () => {
  const receipt = disputeReceipt();
  const g = await createGraphVerify({ graphId: ids.read, apiKey })(receipt);
  const err = g.graph_run?.error ?? null;
  // Either SERV refuses the input, or the answer is not a verdict Tare can agree with: never applied.
  const pass = receipt.status === "dispute" && g.explanation === null && (g.graph_check === null || g.graph_check.agrees === false);
  return { pass, serv: servSaid(err), run_id: g.graph_run?.run_id ?? null, tare: `verdict stays ${receipt.status}; ${g.graph_check ? `graph answer recorded as a disagreement (verdict ${g.graph_check.verdict ?? "none"})` : "no graph check"}; no explanation kept`, error: err };
});
await run("seller's text sent to the offer graph", async () => {
  const spy = fallbackSpy();
  const out = await createGraphExtract({ graphId: ids.offer, apiKey, fallback: spy.fn })(PROSE);
  const err = out.graph_run?.error ?? null;
  return { pass: Boolean(spy.reason), serv: servSaid(/^wrong route|parse rule/.test(err ?? "") ? null : err), run_id: out.graph_run?.run_id ?? null, tare: spy.reason ? `answer not used, read directly instead (${spy.reason.slice(0, 120)})` : "used the answer", error: err };
});

// 6-7. A time budget too short for a real run.
await run(`tare-read-claims with a ${SHORT_MS} ms budget`, async () => {
  const spy = fallbackSpy();
  const out = await createGraphExtract({ graphId: ids.read, apiKey, fallback: spy.fn, timeoutMs: SHORT_MS })(PROSE);
  const err = out.graph_run?.error ?? null;
  return { pass: /timed out/.test(err ?? "") && Boolean(spy.reason), serv: servSaid(err), tare: spy.reason ? `aborted at ${SHORT_MS} ms and read directly instead` : "did not fall back", error: err };
});
await run(`tare-verify-delivery with a ${SHORT_MS} ms budget`, async () => {
  const receipt = disputeReceipt();
  const g = await createGraphVerify({ graphId: ids.verify, apiKey, timeoutMs: SHORT_MS })(receipt);
  const err = g.graph_run?.error ?? null;
  const pass = /timed out/.test(err ?? "") && g.graph_check === null && receipt.status === "dispute";
  return { pass, serv: servSaid(err), tare: `aborted at ${SHORT_MS} ms; verdict stays ${receipt.status}`, error: err };
});

const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} failure paths handled as designed. No payment was made.`);
if (process.argv.includes("--save")) {
  const at = new Date().toISOString();
  mkdirSync("graphs/eval", { recursive: true });
  const file = `graphs/eval/${at.slice(0, 10)}-failures.json`;
  writeFileSync(file, JSON.stringify({ at, graphs: { read: ids.read, verify: ids.verify, offer: ids.offer }, missing_id: MISSING, short_ms: SHORT_MS, summary: `${passed}/${results.length}`, cases: results }, null, 1) + "\n");
  console.log(`saved ${file}`);
}
process.exit(passed === results.length ? 0 : 1);
