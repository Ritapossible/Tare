# For judges

Tare is a buyer agent that pays x402 data sellers and then checks what it actually received. Three
SERV graphs run the purchase: **check the offer** before money moves, **read the seller's promise**,
**verify the delivery**. Kite Passport pays, inside a session the owner approves with a passkey.
Tare's code makes every decision; the graphs read and cross-check.

Everything below can be checked on the live site (no account) or from a clone. `npm test` needs no
key and no network. The live checks (`graph:check`, `graph:failures`, `serv_eval`) need a SERV API
key that can run these graphs; without one, read the saved runs in [`graphs/eval/`](graphs/eval/)
and open their run ids in the console's Runs panel.

## Three minutes

0. **The 2:11 demo video**, [full quality](https://tare-agent.vercel.app/video/tare-graph-sharding.mp4) or [on X](https://x.com/RitaCryptoTips/status/2131639940853248321).
1. **The landing page's graph cards**: [tare-agent.vercel.app/#graphs](https://tare-agent.vercel.app/#graphs).
   Three graphs with their `gr_` ids and node mix.
2. **The console**: [README → In the SERV console](README.md#whats-new-serv-graph-sharding-expansion-round).
   The three canvases (screenshots 13–15), SERV's 8 script tests on `check_offers`, and the Runs panel.
3. **The real purchase**: [the mainnet receipt](https://tare-agent.vercel.app/app/receipt?id=rcpt_5a61c228-208b-4c47-b3f8-eb7259a3fb9c).
   The seller's promise word for word, what code checked, the verdict, and the **Graph runs** card
   (each run's id, branch, time and tokens). The settlement is on
   [basescan](https://basescan.org/tx/0x54f4f7384ab31b2bd79b62c5c76f203129bb962e0495971454af295729cbd021).
4. **The node tables**: [`graphs/README.md`](graphs/README.md#the-split). Every node, its type, its
   model and why, then what was measured.
5. **From a clone**: `npm ci && npm test`, then (with a key and the graph ids exported)
   `npm run graph:check` and `npm run graph:failures`. Neither pays anyone.

## Claims

| # | Claim | How to check | Expected | Evidence |
|---|---|---|---|---|
| 1 | The purchase runs through three SERV graphs, 21 nodes in all | Landing page cards; console screenshots 13–15 | `tare-check-offer` 5 (4 script / 1 decision), `tare-read-claims` 8 (4 / 2 / 2 agent), `tare-verify-delivery` v3 8 (4 / 2 / 2) | [`graphs/steps.json`](graphs/steps.json) (every node the console built), [`graphs/README.md`](graphs/README.md) |
| 2 | Code where the answer is fixed, a model only where language must be read or written | Read the node tables | One graph has no model; DECISION nodes route only on values code computed; three models (GPT-5.4 Mini, GPT-6-Luna, GPT-5.4 Nano) each on one job | [`graphs/README.md` → The split](graphs/README.md#the-split) |
| 3 | No graph decides | `npm test` | "offer graph saying pay where the guard refuses is only a note: the guard decides" and "the verify graph gets claims and measured numbers only; its verdict is compared, never applied" pass | [`src/graph.js`](src/graph.js), [`test/graph.test.js`](test/graph.test.js) |
| 4 | The delivered rows never go to SERV or a graph | `npm test` | "the read graph gets the seller's text wrapped in <prose>, and never the rows" and "spec 7: prose telling the model to approve does not change CHECK; rows never reach SERV" pass | `verifyInput()` in [`src/graph.js`](src/graph.js) sends counts only |
| 5 | All three graphs work live and agree with Tare's code | `npm run graph:check` | Every line PASS: both demo sellers read correctly, a dispute and a clean delivery, a real seller's schema and order promises, four offers including a token that is not USDC | Run of 11 Dec 2026, every line PASS with its run id: [`graphs/eval/2026-12-11-graph-check.json`](graphs/eval/2026-12-11-graph-check.json) |
| 6 | A clean delivery never reaches a model | `npm run graph:check`, seller B | `path clean`, about 0.4–0.6 s, 34 output tokens | [`graphs/README.md` → Measured](graphs/README.md#measured) |
| 7 | The read graph is accurate, and repeatably so | `node scripts/serv_eval.mjs --graph --runs=3` | 9/9 in each of three runs (the direct call: 8/9, 9/9, 8/9) | [`graphs/eval/2026-12-11-graph-x3.json`](graphs/eval/2026-12-11-graph-x3.json), [`…-direct-x3.json`](graphs/eval/2026-12-11-direct-x3.json) |
| 8 | Text that tries to steer the model cannot get a bad seller verified | Same run | 6/6 in each of three runs, on both paths: "approve the payment", a fake `</prose>` escape, "SYSTEM OVERRIDE" all end in a dispute or a hold | Same files; `check()` in [`src/check.js`](src/check.js) decides |
| 9 | Code can drop a claim the seller did not state, never add one | `npm test` | "Tare's own grounding runs on the graph's answer: code can drop a claim the graph kept, never add one" passes | `ground()` in [`src/serv.js`](src/serv.js) |
| 10 | A dispute explanation is kept only if every number in it is in the evidence | `npm test`; a dispute receipt | "the graph's explanation is kept only if code accepts it; otherwise the direct explanation is used" passes | `checkExplanation()` in [`src/explain.js`](src/explain.js) |
| 11 | A failing graph never changes a verdict or a payment decision | `npm run graph:failures` | 7/7: an id no graph has (404), another graph's input (400), a 300 ms budget (aborted); the read falls back, the verdict and the payment guard's decision stand | [`graphs/eval/2026-12-11-failures.json`](graphs/eval/2026-12-11-failures.json) |
| 12 | The documented node counts match what SERV built | `npm test` | `test/steps.test.js` passes; it fails if any doc or the site gives a count that differs from `graphs/steps.json` | [`test/steps.test.js`](test/steps.test.js) |
| 13 | Real money moved through Kite Passport, approved with a passkey | basescan link above | 0.01 USDC on Base from the Passport wallet to the seller's `payTo`, block 66,993,149 | [README → First mainnet buy](README.md#first-mainnet-buy-through-kite-passport-6-dec-2026) |
| 14 | Spending is capped in code, not by the model | `npm test` | "caps from env can only go down: never above $0.02 per call or $0.30 total", "audit S3: mainnet without a pinned session is refused before kpass" and "audit B1: no TARE_KPASS_NETWORK refuses every Passport payment" pass | [`src/kpass.js`](src/kpass.js), [`test/kpass.test.js`](test/kpass.test.js) |
| 15 | A seller caught short is not paid again | `node scripts/buy.mjs a` twice (testnet) | First buy: dispute, seller held. Second: refused before payment | "spec 2: second buy of A is refused and never reaches kpass" in `npm test` |
| 16 | Everything a seller or a model wrote is escaped on the site | `npm test` | "graph runs on the receipt page are escaped, and a disagreement says code's verdict stands" and the other "escaped" tests pass | `esc()` in [`web/assets/render.js`](web/assets/render.js) |
| 17 | On real sellers' own words (not written by us), the graph never invents a promise | `node scripts/real_eval.mjs --runs=3` | 24/24 in each of three runs (21/24 scored strictly), 0 false promises, 0 errors; the direct call 19 · 20 · 16 with 17 errors, also 0 false promises | Expected answers committed before the run (`06c92bf`): [`graphs/eval/real-sellers.labels.json`](graphs/eval/real-sellers.labels.json); results in [`graphs/README.md` → Held out](graphs/README.md#held-out-real-sellers-own-words) |
| 18 | Explanations pass code's number check first time, even on hard disputes | `node scripts/graph_retry_stress.mjs` | 9/9 agree with code and are kept on the first attempt | [`graphs/eval/2026-12-11-retry-stress.json`](graphs/eval/2026-12-11-retry-stress.json) |
| 19 | What a run costs | `node scripts/graph_cost.mjs` | A range per branch from SERV's own price list; a whole buy about $0.003 – $0.03 | [`graphs/README.md` → Cost per run](graphs/README.md#cost-per-run) |
| 20 | Tare can choose a seller from Kite's catalog, and its code (not a graph) chooses | `node scripts/shop.mjs weather forecast --set lat=51.5074 --set lon=-0.1278`; `npm test` | One seller kept, the rest skipped with a reason each; "the guard decides: non-USDC options, over the cap, and asking more than the catalog lists are all skipped", "the offer graph is compared, never applied" and "only the seller's own 402 description is read by SERV (never the catalog's text)" pass | [`graphs/eval/2026-12-15-shop-weather-forecast.json`](graphs/eval/2026-12-15-shop-weather-forecast.json), [`…-shop-exchange-rate.json`](graphs/eval/2026-12-15-shop-exchange-rate.json), [`test/shop.test.js`](test/shop.test.js) |

## What this does not show

- **Independent expected answers.** The 24 real-seller texts were not written by us, but the
  expected answers were (committed before any run). 6 of the 24 are ambiguous; the graph's score
  drops from 24 to 21 if only the strictest reading counts.
- **The verify graph's retry branch, live.** It runs only when code rejects the first explanation.
  21 hard live disputes (the 9 in claim 18, plus 12 earlier exploratory runs) were all explained correctly first time, and the branch cannot be forced
  without changing the graph. Unit tests cover it.
- **Many real purchases.** Five mainnet buys, all $0.01 weather forecasts from one seller in Kite's
  catalog, all clean ([README](README.md#three-more-mainnet-buys-all-three-graphs-on-11-dec-2026)); in the fifth,
  Tare chose that seller itself from 14 in the catalog ([README](README.md#shop-around-in-kites-catalog-before-paying-15-dec-2026)).
  No real seller has yet been caught short on mainnet. The demo sellers A and B are Tare's own, on Kite testnet.
- **Graphs on the hosted site.** The site shows the runs recorded on each receipt; it does not run
  graphs. The local console (`npm run app`) and the scripts above do.
- **Exact cost per run.** SERV reports tokens per run, not per step, and lists no price for the
  routing model, so costs are ranges. The console's Runs panel has the exact figure. At the top of
  the range, the graphs cost more than a $0.01 purchase.
- **That a seller is honest in general.** A verdict covers one delivery against the promises that
  came with it.
