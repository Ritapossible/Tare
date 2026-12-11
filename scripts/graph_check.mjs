// Live check of Tare's SERV graphs, with no payment: runs tare-read-claims on both demo sellers'
// delivery notes, then tare-verify-delivery on the numbers code measures from their rows (and, for
// verify v3, a real-seller receipt with API-schema and order promises), then tare-check-offer on a
// fixed 402 offer, and compares every answer with Tare's own code. Prints run ids, time and tokens.
//
//   TARE_GRAPH_READ=gr_... TARE_GRAPH_VERIFY=gr_... [TARE_GRAPH_VERIFY_VERSION=3] [TARE_GRAPH_OFFER=gr_...] node scripts/graph_check.mjs [--save]
//
// --save also writes graphs/eval/<date>-graph-check.json: every run with its case, branch, time and tokens.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { loadEnv } from "../src/tare.js";
import { parseBody, check } from "../src/check.js";
import { graphIdsFromEnv, createGraphExtract, createGraphVerify, createGraphOffer, GRAPH_ENV } from "../src/graph.js";
import { checkPassportChallenge, PASSPORT_CAPS, BASE_USDC } from "../src/kpass.js";

loadEnv();
const ids = graphIdsFromEnv();
const apiKey = process.env.SERV_API_KEY;
if (!ids.read && !ids.verify && !ids.offer) {
  console.error(`Set ${GRAPH_ENV.read} and/or ${GRAPH_ENV.verify} to the gr_ ids from console.openserv.ai.`);
  process.exit(2);
}
if (!apiKey) {
  console.error("Set SERV_API_KEY (in .env or the environment).");
  process.exit(2);
}

const NOW = Date.parse("2026-11-09T00:00:00Z"); // the demo rows' reference time
const noFallback = async (_prose, err) => {
  throw err; // this check never falls back to a direct SERV read
};
let ok = true;
const runs = []; // every graph run, for --save
const runLine = (kind, g, label = kind) => (runs.push({ graph: g.graph, case: label, path: g.path ?? null, ms: g.ms, tokens: g.tokens ?? null, run_id: g.run_id }), `${kind} run ${g.run_id} (${g.ms} ms, path ${g.path}, tokens ${g.tokens?.input ?? "?"}/${g.tokens?.output ?? "?"})`);
const mark = (pass, line) => {
  ok &&= pass;
  console.log(`${pass ? "PASS" : "FAIL"}  ${line}`);
};

for (const seller of ["a", "b"]) {
  const { prose, rows } = parseBody(readFileSync(`sellers/data/${seller}.json`, "utf8"));
  console.log(`\nSeller ${seller.toUpperCase()}: "${prose}" (${rows.length} rows, rows stay here)`);
  const expected = seller === "a" ? { claimed_count: 1240, unique: true, fields: ["id", "ts"], no_nulls: true, max_age_hours: null } : { claimed_count: 200, unique: null, fields: ["id", "ts"], no_nulls: true, max_age_hours: null };

  let claims = expected;
  if (ids.read) {
    try {
      const out = await createGraphExtract({ graphId: ids.read, apiKey, fallback: noFallback })(prose);
      claims = out.claims;
      console.log(`      ${runLine("read", out.graph_run, `seller ${seller.toUpperCase()} note`)} → ${JSON.stringify(claims)}`);
      mark(JSON.stringify(claims) === JSON.stringify(expected), "tare-read-claims returned the claims the text states");
      if (out.notes.length) console.log(`      notes: ${out.notes.join("; ")}`);
    } catch (err) {
      mark(false, `tare-read-claims: ${err.message}`);
      continue;
    }
  }

  if (ids.verify) {
    const local = check(rows, claims, { now: NOW });
    const receipt = { origin: `https://seller-${seller}.example`, status: local.verdict, failed: local.failed, claims, details: local.details, count: local.count, unique_count: local.unique_count };
    const g = await createGraphVerify({ graphId: ids.verify, apiKey, version: ids.verifyVersion })(receipt);
    if (!g.graph_check) {
      mark(false, `tare-verify-delivery: ${g.notes.join("; ")}`);
      continue;
    }
    console.log(`      ${runLine(`verify v${ids.verifyVersion}`, g.graph_run, `seller ${seller.toUpperCase()}, ${local.verdict}`)} → ${g.graph_check.verdict} [${g.graph_check.failed.join(", ")}]`);
    mark(g.graph_check.agrees, `tare-verify-delivery agrees with Tare's code (${local.verdict} [${local.failed.join(", ")}])`);
    if (local.verdict !== "clean") {
      mark(Boolean(g.explanation), `explanation accepted by code${g.explanation ? `: "${g.explanation}"` : ""}`);
    }
    for (const n of g.notes) console.log(`      note: ${n}`);
  }
}
// Verify v3 on a real-seller receipt: promises from the seller's API schema and the buyer's order
// (3 days ordered, 2 delivered, one record missing a required field). Numbers only, no rows.
if (ids.verify && ids.verifyVersion === 3) {
  console.log("\nReal seller (JSON delivery): API schema requires 3 fields, the order asks for 3 records, 2 arrive, 1 lacks wind_max_kmh");
  // details() shape: rows without an id field, so 0 unique ids and 0 duplicates.
  const receipt = {
    origin: "https://weather.example",
    status: "dispute",
    failed: ["schema:fields", "requested:count"],
    claims: null,
    schema_claims: { claimed_count: null, unique: null, fields: ["date", "temp_max_c", "wind_max_kmh"], no_nulls: null, max_age_hours: null },
    schema_details: { rows: 2, unique_ids: 0, duplicate_ids: 0, rows_missing_field: { wind_max_kmh: 1 } },
    requested_claims: { claimed_count: 3, unique: null, fields: null, no_nulls: null, max_age_hours: null },
    requested_details: { rows: 2, unique_ids: 0, duplicate_ids: 0 },
    count: 2,
    unique_count: 0,
  };
  const g = await createGraphVerify({ graphId: ids.verify, apiKey, version: 3 })(receipt);
  if (!g.graph_check) mark(false, `tare-verify-delivery v3: ${g.notes.join("; ")}`);
  else {
    console.log(`      ${runLine("verify v3", g.graph_run, "real seller, schema and order")} → ${g.graph_check.verdict} [${g.graph_check.failed.join(", ")}], attempts ${g.graph_check.attempts}`);
    mark(g.graph_check.agrees, "tare-verify-delivery v3 agrees with Tare's code on schema and order promises");
    mark(Boolean(g.explanation), `explanation accepted by code${g.explanation ? `: "${g.explanation}"` : ""}`);
    for (const n of g.notes) console.log(`      note: ${n}`);
  }
}

// The offer graph on fixed 402 offers (no seller contacted): the pay and refuse cases, plus
// two that only the native-USDC rule gets right.
if (ids.offer) {
  const base = { scheme: "exact", network: BASE_USDC.network, asset: BASE_USDC.asset, amount: "10000" };
  const example = { extensions: { bazaar: { info: { output: { example: { days: [{ date: "2026-02-21", temp_max_c: 15.2 }] } } } } } };
  const own = (ch, o) => checkPassportChallenge(ch, { ...o, caps: PASSPORT_CAPS });
  const offer = createGraphOffer({ graphId: ids.offer, apiKey, caps: PASSPORT_CAPS, own });
  for (const [label, challenge] of [
    ["$0.01 USDC on Base (pay)", { accepts: [base, { scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", amount: "10000" }], ...example }],
    ["$0.05 USDC on Base (refuse)", { accepts: [{ ...base, amount: "50000" }] }],
    // These two pass only with the native-USDC rule (audit fix, 6 Dec 2026):
    ["USDC on Base + a token that is not USDC (refuse)", { accepts: [base, { ...base, asset: "0x000000000000000000000000000000000000dEaD" }] }],
    ["$0.01 on Base + $0.015 on Solana (pay, reserve 15000)", { accepts: [base, { scheme: "exact", network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", amount: "15000" }] }],
  ]) {
    console.log(`\nOffer: ${label}`);
    const o = await offer({ url: "https://weather.example/weather/forecast?city=Tokyo&days=3", challenge, schemaFields: ["date", "temp_max_c", "wind_max_kmh"], exampleFields: ["date", "temp_max_c"], orderCount: 3 });
    if (!o.offer_check) {
      mark(false, `tare-check-offer: ${o.notes.join("; ")}`);
      continue;
    }
    console.log(`      ${runLine("offer", o.graph_run, label)} → ${o.offer_check.pay ? "pay" : "refuse"}${o.offer_check.reasons.length ? ` (${o.offer_check.reasons.join("; ")})` : ""}`);
    for (const n of o.offer_check.contract_notes) console.log(`      contract: ${n}`);
    mark(o.offer_check.agrees, `tare-check-offer agrees with the payment guard (${o.offer_check.guard})`);
    for (const n of o.notes) console.log(`      note: ${n}`);
  }
}

console.log(ok ? "\nAll graph checks passed." : "\nSome graph checks failed.");
if (process.argv.includes("--save")) {
  const at = new Date().toISOString();
  mkdirSync("graphs/eval", { recursive: true });
  const file = `graphs/eval/${at.slice(0, 10)}-graph-check.json`;
  writeFileSync(file, JSON.stringify({ at, graphs: ids, all_pass: ok, runs }, null, 1) + "\n");
  console.log(`saved ${file}`);
}
process.exit(ok ? 0 : 1);
