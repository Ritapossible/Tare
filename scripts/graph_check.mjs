// Live check of Tare's two SERV graphs, with no payment: runs tare-read-claims on both demo sellers'
// delivery notes, then tare-verify-delivery on the numbers code measures from their rows, and
// compares every answer with Tare's own code. Prints the run ids to find in the console's Runs panel.
//
//   TARE_GRAPH_READ=gr_... TARE_GRAPH_VERIFY=gr_... node scripts/graph_check.mjs
import { readFileSync } from "node:fs";
import { loadEnv } from "../src/tare.js";
import { parseBody, check } from "../src/check.js";
import { graphIdsFromEnv, createGraphExtract, createGraphVerify, GRAPH_ENV } from "../src/graph.js";

loadEnv();
const ids = graphIdsFromEnv();
const apiKey = process.env.SERV_API_KEY;
if (!ids.read && !ids.verify) {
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
      console.log(`      read run ${out.graph_run.run_id} (${out.graph_run.ms} ms, path ${out.graph_run.path}) → ${JSON.stringify(claims)}`);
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
    const g = await createGraphVerify({ graphId: ids.verify, apiKey })(receipt);
    if (!g.graph_check) {
      mark(false, `tare-verify-delivery: ${g.notes.join("; ")}`);
      continue;
    }
    console.log(`      verify run ${g.graph_run.run_id} (${g.graph_run.ms} ms, path ${g.graph_run.path}) → ${g.graph_check.verdict} [${g.graph_check.failed.join(", ")}]`);
    mark(g.graph_check.agrees, `tare-verify-delivery agrees with Tare's code (${local.verdict} [${local.failed.join(", ")}])`);
    if (local.verdict !== "clean") {
      mark(Boolean(g.explanation), `explanation accepted by code${g.explanation ? `: "${g.explanation}"` : ""}`);
    }
    for (const n of g.notes) console.log(`      note: ${n}`);
  }
}
console.log(ok ? "\nAll graph checks passed." : "\nSome graph checks failed.");
process.exit(ok ? 0 : 1);
