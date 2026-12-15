// Shop around in Kite's catalog: find sellers of a kind of data, read each one's free 402 offer, and
// rank the ones Tare would pay. Nothing is paid unless you pass --buy.
//
//   node scripts/shop.mjs weather forecast --set city=London --set days=5 --expect-count 5
//   node scripts/shop.mjs weather forecast --set lat=51.5 --set lon=-0.12 --top 10 --save
//   node scripts/shop.mjs ... --buy      # then buy from the first-ranked seller through the normal
//                                        # buy flow (TARE_KPASS_NETWORK=mainnet and an approved session)
//
// Needs Kite's ksearch CLI (the kite-discovery skill's setup script installs it). With TARE_GRAPH_OFFER
// and TARE_GRAPH_READ set (and SERV_API_KEY), every offer is cross-checked by tare-check-offer and each
// ranked seller's 402 description is read by tare-read-claims.

import { mkdirSync, writeFileSync } from "node:fs";
import { createShopper, createTare, loadEnv, appendRawLog } from "../src/tare.js";
import { shopSummary } from "../src/shop.js";
import { isTxHash, noHashLabel } from "../web/assets/render.js";

loadEnv();

const args = process.argv.slice(2);
const words = [];
const values = {};
let expectCount = null;
let top = 8;
let save = false;
let buy = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--set") {
    const m = /^([A-Za-z0-9_.-]{1,64})=(.{1,200})$/.exec(args[++i] ?? "");
    if (!m) fail("--set needs name=value, e.g. --set city=London");
    values[m[1]] = m[2];
  } else if (a === "--expect-count") {
    const n = args[++i];
    if (!/^\d{1,6}$/.test(n ?? "")) fail("--expect-count needs a whole number (the records you ordered)");
    expectCount = Number(n);
  } else if (a === "--top") {
    const n = args[++i];
    if (!/^\d{1,2}$/.test(n ?? "") || Number(n) < 1 || Number(n) > 20) fail("--top needs 1 to 20");
    top = Number(n);
  } else if (a === "--save") save = true;
  else if (a === "--buy") buy = true;
  else if (a.startsWith("--")) fail(`unknown option ${a}`);
  else words.push(a);
}
if (!words.length) fail("usage: node scripts/shop.mjs <kind of data…> [--set name=value]… [--expect-count N] [--top N] [--save] [--buy]");

function fail(msg) {
  console.error(msg);
  process.exit(2);
}

const shopper = createShopper();
const result = await shopper.shop({ words: [words.join(" ")], values, expectCount, top });

const pad = (s, n) => String(s ?? "").slice(0, n).padEnd(n);
const money = (v) => (typeof v === "number" ? `$${v}` : "-");
console.log(`Kite catalog: "${result.words.join(" ")}", ${result.matched} match, ${result.candidates.length} looked at, ${result.ranked} Tare would pay\n`);
console.log(`${pad("#", 3)}${pad("seller", 37)}${pad("listed", 8)}${pad("402 asks", 9)}${pad("graph", 7)}${pad("promise read from its 402", 34)}record`);
const promise = (c) => {
  if (!c.claims) return c.advertised ? "-" : "(no description)";
  const k = c.claims;
  const parts = [];
  if (Number.isInteger(k.claimed_count)) parts.push(`${k.claimed_count} records`);
  if (Array.isArray(k.fields) && k.fields.length) parts.push(`${k.fields.length} fields`);
  if (Number.isInteger(k.max_age_hours)) parts.push(`≤${k.max_age_hours} h old`);
  return parts.join(", ") || "nothing checkable";
};
const record = (c) => (c.record.held ? `held (${c.record.held})` : c.record.buys ? `${c.record.clean} clean of ${c.record.buys}` : "no buys yet");
const sorted = [...result.candidates].sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || a.catalog.rank - b.catalog.rank);
for (const c of sorted) {
  const g = c.offer_check ? (c.offer_check.agrees ? "agrees" : "DIFFERS") : "-";
  console.log(`${pad(c.place ?? "-", 3)}${pad(c.host, 37)}${pad(money(c.catalog.price_usd), 8)}${pad(c.offer?.pay ? money(c.offer.usd) : "-", 9)}${pad(g, 7)}${pad(c.status === "ranked" ? promise(c) : "", 34)}${record(c)}`);
  if (c.status === "skipped") console.log(`     skipped: ${c.why}`);
  for (const n of c.notes) console.log(`     note: ${n}`);
}
console.log(`\ngraph runs: ${result.graph_runs}`);
console.log(result.best ? `best: ${result.best.host} at $${result.best.usd}\n      ${result.best.url}` : "best: none (no seller passed every check)");

if (save) {
  const day = result.at.slice(0, 10);
  const slug = result.words.join("-").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const path = `graphs/eval/${day}-shop-${slug}.json`;
  mkdirSync("graphs/eval", { recursive: true });
  writeFileSync(path, JSON.stringify(result, null, 2) + "\n");
  console.log(`saved ${path}`);
}

if (buy) {
  if (!result.best) fail("nothing to buy: no seller passed every check");
  const tare = createTare({ onKpassRaw: appendRawLog });
  const r = await tare.buy(result.best.url, { expect: expectCount === null ? null : { count: expectCount }, shop: shopSummary(result) });
  console.log(`\nbought from ${r.origin}: ${r.status}${r.reason ? ` (${r.reason})` : ""}`);
  console.log(`tx hash: ${isTxHash(r.tx_hash) ? r.tx_hash : noHashLabel(r.status)}`);
  console.log(`receipt: ${r.id}`);
}
