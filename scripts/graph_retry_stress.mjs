// Live stress test of tare-verify-delivery's explanation loop, with no payment: disputes chosen to
// make a first explanation likely to fail code's check (shortfalls and duplicate counts whose
// difference is not a measurement, every rule failing on four promise sources at once, seller origins
// containing intent words). The retry branch (explain+retry) runs only when code rejects the first
// explanation, so this records how often that happens. It never changes a verdict.
//
//   TARE_GRAPH_VERIFY=gr_... node scripts/graph_retry_stress.mjs [--save]
import { mkdirSync, writeFileSync } from "node:fs";
import { loadEnv } from "../src/tare.js";
import { graphIdsFromEnv, createGraphVerify, GRAPH_ENV } from "../src/graph.js";

loadEnv();
const { verify: graphId } = graphIdsFromEnv();
const apiKey = process.env.SERV_API_KEY;
if (!graphId || !apiKey) {
  console.error(`Set ${GRAPH_ENV.verify} and SERV_API_KEY.`);
  process.exit(2);
}
const C = (o) => ({ claimed_count: null, unique: null, fields: null, no_nulls: null, max_age_hours: null, ...o });
const M = (o) => ({ rows: 0, unique_ids: 0, duplicate_ids: 0, rows_missing_field: {}, empty_values: {}, rows_outside_window: null, ...o });
const F = ["id", "ts", "price", "volume", "open", "close", "high", "low"];
const big = M({ rows: 1830, unique_ids: 1411, duplicate_ids: 419, rows_missing_field: { price: 1207, volume: 455, open: 318, close: 96, high: 77, low: 51 }, empty_values: { ts: 212, id: 38 }, rows_outside_window: 644 });
const all = C({ claimed_count: 2500, unique: true, fields: F, no_nulls: true, max_age_hours: 48 });
const short = (origin) => ({ origin, failed: ["count"], claims: C({ claimed_count: 500 }), details: M({ rows: 420, unique_ids: 420 }) });

const CASES = [
  ["shortfall: 1,500 promised, 1,000 delivered", { failed: ["count"], claims: C({ claimed_count: 1500 }), details: M({ rows: 1000, unique_ids: 1000 }) }],
  ["half the ids repeated", { failed: ["count", "unique"], claims: C({ claimed_count: 2000, unique: true }), details: M({ rows: 2000, unique_ids: 1000, duplicate_ids: 1000 }) }],
  ["stale rows, 24-hour window", { failed: ["fresh"], claims: C({ claimed_count: 400, max_age_hours: 24 }), details: M({ rows: 400, unique_ids: 400, rows_outside_window: 150 }) }],
  ["note and advertisement both short", { failed: ["count", "advertised:count"], claims: C({ claimed_count: 750 }), details: M({ rows: 600, unique_ids: 600 }), advertised_claims: C({ claimed_count: 1000 }), advertised_details: M({ rows: 600, unique_ids: 600 }) }],
  ["many fields missing", { failed: ["fields", "no_nulls"], claims: C({ claimed_count: 300, fields: ["id", "ts", "price", "volume"], no_nulls: true }), details: M({ rows: 300, unique_ids: 300, rows_missing_field: { price: 120, volume: 45 }, empty_values: { ts: 12 } }) }],
  ["every rule fails on the note and the advertisement", { failed: ["count", "unique", "fields", "no_nulls", "fresh", "advertised:count", "advertised:unique", "advertised:fields", "advertised:no_nulls", "advertised:fresh"], claims: all, details: big, advertised_claims: C({ claimed_count: 3000, unique: true, fields: F, no_nulls: true, max_age_hours: 24 }), advertised_details: M({ ...big, rows_outside_window: 1022 }) }],
  ["all four promise sources fail", { failed: ["count", "unique", "fields", "no_nulls", "fresh", "advertised:count", "advertised:fields", "schema:fields", "requested:count"], claims: all, details: big, advertised_claims: C({ claimed_count: 3000, fields: F }), advertised_details: big, schema_claims: C({ fields: [...F, "vwap", "trades"] }), schema_details: M({ ...big, rows_missing_field: { ...big.rows_missing_field, vwap: 1830, trades: 1599 } }), requested_claims: C({ claimed_count: 2000 }), requested_details: big }],
  ["seller origin with an intent word (nofraud)", short("https://nofraud-data.example")],
  ["seller origin with an intent word (anti-scam)", short("https://anti-scam-feeds.example")],
];
const verify = createGraphVerify({ graphId, apiKey });
const results = [];
for (const [name, c] of CASES) {
  const r = { origin: "https://seller.example", status: "dispute", count: c.details.rows, unique_count: c.details.unique_ids, ...c };
  const g = await verify(r);
  const row = { case: name, path: g.graph_run.path ?? null, attempts: g.graph_check?.attempts ?? null, agrees: g.graph_check?.agrees ?? null, explanation_kept: Boolean(g.explanation), run_id: g.graph_run.run_id, ms: g.graph_run.ms ?? null, tokens: g.graph_run.tokens ?? null, error: g.graph_run.error ?? null, notes: g.notes };
  results.push(row);
  console.log(`${row.path ?? "error"} · attempts ${row.attempts} · agrees ${row.agrees} · explanation ${row.explanation_kept ? "kept" : "none"} · ${row.ms} ms · run ${row.run_id}  ${name}`);
}
const retries = results.filter((r) => r.path === "explain+retry").length;
console.log(`\n${results.length} disputes: ${retries} took the retry branch; ${results.filter((r) => r.agrees).length} agreed with code; ${results.filter((r) => r.explanation_kept).length} explanations kept.`);
if (process.argv.includes("--save")) {
  const at = new Date().toISOString();
  mkdirSync("graphs/eval", { recursive: true });
  const file = `graphs/eval/${at.slice(0, 10)}-retry-stress.json`;
  writeFileSync(file, JSON.stringify({ at, graph_id: graphId, summary: { disputes: results.length, retries }, cases: results }, null, 1) + "\n");
  console.log(`saved ${file}`);
}
