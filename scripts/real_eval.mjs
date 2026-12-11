// Held-out extraction eval on real sellers' own 402 descriptions (graphs/eval/real-sellers.labels.json,
// whose expected answers were committed before any run). Runs the read graph (no fallback) and/or the
// direct SERV call on every text, N times, and scores the four claims Tare checks after a delivery.
// A claim outside the accepted values is a miss; a count or a time window that is not accepted is
// also a "false promise": Tare would hold the seller to something the text does not say.
//
//   TARE_GRAPH_READ=gr_... node scripts/real_eval.mjs [--graph] [--direct] [--runs=3] [--save]
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { loadEnv } from "../src/tare.js";
import { extractClaims, createServComplete } from "../src/serv.js";
import { graphIdsFromEnv, createGraphExtract } from "../src/graph.js";

loadEnv();
const LABELS = "graphs/eval/real-sellers.labels.json";
const { cases } = JSON.parse(readFileSync(LABELS, "utf8"));
const apiKey = process.env.SERV_API_KEY;
const argv = process.argv.slice(2);
const RUNS = Math.max(1, Math.min(5, Number((argv.find((a) => a.startsWith("--runs=")) ?? "--runs=1").slice(7)) || 1));
const modes = [argv.includes("--graph") && "graph", argv.includes("--direct") && "direct"].filter(Boolean);
if (!modes.length) modes.push("graph", "direct");
const graphId = graphIdsFromEnv().read;
if (!apiKey || (modes.includes("graph") && !graphId)) {
  console.error("Set SERV_API_KEY, and TARE_GRAPH_READ for --graph.");
  process.exit(2);
}
const CLAIMS = ["claimed_count", "unique", "no_nulls", "max_age_hours"];
const noFallback = async (_p, err) => {
  throw err;
};
const readers = {
  graph: createGraphExtract({ graphId, apiKey, fallback: noFallback, source: "advertisement" }),
  direct: (() => {
    const complete = createServComplete({ apiKey });
    return (prose) => extractClaims(prose, { complete });
  })(),
};

const results = [];
for (const mode of modes) {
  for (let run = 1; run <= RUNS; run++) {
    let pass = 0, falsePromise = 0, errors = 0;
    for (const c of cases) {
      const t0 = Date.now();
      let out, error = null;
      try {
        out = await readers[mode](c.description);
      } catch (err) {
        error = String(err?.message ?? err).slice(0, 300);
      }
      const claims = out?.claims ?? null;
      const wrong = claims ? CLAIMS.filter((k) => !c.accept[k].includes(claims[k] ?? null)) : CLAIMS;
      const falseP = claims ? ["claimed_count", "max_age_hours"].filter((k) => wrong.includes(k) && claims[k] !== null) : [];
      if (error) errors++;
      else if (!wrong.length) pass++;
      if (falseP.length) falsePromise++;
      results.push({ mode, run, id: c.id, host: c.host, ambiguous: c.ambiguous, result: error ? "error" : wrong.length ? "miss" : "pass", wrong, false_promise: falseP, claims, fields: claims?.fields ?? null, error, ms: Date.now() - t0, run_id: out?.graph_run?.run_id ?? null, path: out?.graph_run?.path ?? null, tokens: out?.graph_run?.tokens ?? null });
      const r = results.at(-1);
      if (r.result !== "pass") console.log(`  ${mode} run ${run} · ${r.result.toUpperCase()} #${c.id} ${c.host}${r.wrong.length && claims ? ` · ${r.wrong.map((k) => `${k}=${JSON.stringify(claims[k])}`).join(", ")}` : ""}${error ? ` · ${error.slice(0, 120)}` : ""}`);
    }
    console.log(`${mode} run ${run}: ${pass}/${cases.length} pass · ${falsePromise} false promises · ${errors} errors`);
  }
}

const summary = {};
for (const mode of modes) {
  const rs = results.filter((r) => r.mode === mode);
  summary[mode] = {
    pass: Array.from({ length: RUNS }, (_, i) => rs.filter((r) => r.run === i + 1 && r.result === "pass").length),
    false_promises: Array.from({ length: RUNS }, (_, i) => rs.filter((r) => r.run === i + 1 && r.false_promise.length).length),
    errors: Array.from({ length: RUNS }, (_, i) => rs.filter((r) => r.run === i + 1 && r.result === "error").length),
    of: cases.length,
    median_ms: rs.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(rs.length / 2)],
  };
  console.log(`\n${mode}: pass ${summary[mode].pass.join(" · ")} of ${cases.length} · false promises ${summary[mode].false_promises.join(" · ")} · errors ${summary[mode].errors.join(" · ")} · median ${summary[mode].median_ms} ms`);
}
if (argv.includes("--save")) {
  const at = new Date().toISOString();
  mkdirSync("graphs/eval", { recursive: true });
  const file = `graphs/eval/${at.slice(0, 10)}-real-sellers-${modes.join("-")}.json`;
  writeFileSync(file, JSON.stringify({ at, labels: LABELS, graph_id: graphId, runs: RUNS, summary, results }, null, 1) + "\n");
  console.log(`saved ${file}`);
}
