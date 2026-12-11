// Cost per graph run, estimated from the tokens SERV reported and SERV's own price list.
//
//   node scripts/graph_cost.mjs [--save]
//
// SERV's Responses API reports a run's total tokens, not which step used them, and its price list
// (GET /v1/models) has no price for JEV, the model behind DECISION steps. So each run gets a range:
// every token at the cheapest model Tare's graphs use (low) and at the dearest (high). The routing
// model is assumed to cost no more than that. The console's Runs panel shows the exact figure.
// Prices are read as US cents per million tokens (GPT-6-Luna's 13 = $0.13 per million).
// Reads every saved run in graphs/eval/ (graph_check --save, serv_eval --graph, real_eval, the retry stress run).
// --save writes graphs/eval/<date>-costs.json.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadEnv } from "../src/tare.js";

loadEnv();
const MODELS = { low: "gpt-6-luna", high: "gpt-5.4-mini", also: ["gpt-5.4-nano"] }; // the agent models in graphs/steps.json
const res = await fetch("https://inference-api.openserv.ai/v1/models", { headers: { Authorization: `Bearer ${process.env.SERV_API_KEY}` }, signal: AbortSignal.timeout(30_000) });
if (!res.ok) throw new Error(`price list HTTP ${res.status}`);
const items = (await res.json()).items ?? [];
const price = (id) => {
  const p = items.find((m) => m.modelId === id)?.pricing;
  if (!p || !Number.isFinite(p.input) || !Number.isFinite(p.output)) throw new Error(`no price for ${id}`);
  return { input: p.input, output: p.output };
};
const prices = Object.fromEntries([MODELS.low, MODELS.high, ...MODELS.also].map((id) => [id, price(id)]));
const usd = (t, p) => (t.input * p.input + t.output * p.output) / 100 / 1e6;

// Every saved run with tokens: { graph, path, case, tokens }
const runs = [];
for (const f of readdirSync("graphs/eval").filter((f) => f.endsWith(".json")).sort()) {
  const j = JSON.parse(readFileSync(`graphs/eval/${f}`, "utf8"));
  for (const r of Array.isArray(j.runs) ? j.runs : []) if (r.tokens && r.graph) runs.push({ file: f, graph: r.graph, path: r.path, tokens: r.tokens });
  for (const r of Array.isArray(j.results) ? j.results : []) if (r.mode === "graph" && r.tokens) runs.push({ file: f, graph: "tare-read-claims", path: r.path, tokens: r.tokens });
  if (j.mode === "graph") for (const c of j.cases ?? []) if (c.tokens) runs.push({ file: f, graph: "tare-read-claims", path: c.path, tokens: c.tokens });
  if (/retry-stress/.test(f)) for (const c of j.cases ?? []) if (c.tokens) runs.push({ file: f, graph: "tare-verify-delivery", path: c.path, tokens: c.tokens });
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const groups = {};
for (const r of runs) (groups[`${r.graph} · ${r.path}`] ??= []).push(r);
const rows = Object.entries(groups)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([key, rs]) => {
    const t = { input: median(rs.map((r) => r.tokens.input)), output: median(rs.map((r) => r.tokens.output)) };
    return { branch: key, runs: rs.length, median_tokens: t, usd_low: usd(t, prices[MODELS.low]), usd_high: usd(t, prices[MODELS.high]) };
  });
const fmt = (x) => `$${x.toFixed(5)}`;
console.log(`Prices from SERV /v1/models (US cents per million tokens, in/out): ${Object.entries(prices).map(([k, p]) => `${k} ${p.input}/${p.output}`).join(", ")}\n`);
console.log("| Graph · branch | Runs | Median tokens in / out | Cost per run (low – high) |\n|---|---|---|---|");
for (const r of rows) console.log(`| ${r.branch} | ${r.runs} | ${r.median_tokens.input.toLocaleString("en")} / ${r.median_tokens.output.toLocaleString("en")} | ${fmt(r.usd_low)} – ${fmt(r.usd_high)} |`);
if (process.argv.includes("--save")) {
  const at = new Date().toISOString();
  const file = `graphs/eval/${at.slice(0, 10)}-costs.json`;
  writeFileSync(file, JSON.stringify({ at, method: "median tokens per branch over every saved run, priced at the cheapest and dearest agent model Tare uses; JEV (routing) is not on SERV's price list and is assumed within that range; the console's Runs panel shows exact cost", unit: "US cents per million tokens", prices, rows }, null, 1) + "\n");
  console.log(`\nsaved ${file}`);
}
