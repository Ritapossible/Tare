# Tare on SERV Graph Sharding

Tare runs the three steps of a paid data purchase as SERV graphs built in
[console.openserv.ai](https://console.openserv.ai): checking the offer before money moves, reading
the seller's promise, and verifying the delivery. Code runs every step it can for $0; a model runs
only where text has to be read or written; and a DECISION node only routes, on a field code computed.

| # | Graph | Env var | When it runs | Nodes (SCRIPT / DECISION / AGENT) |
|---|---|---|---|---|
| 1 | `tare-check-offer` (`gr_591104f7d6af9324`) | `TARE_GRAPH_OFFER` | once per buy, **before payment**, on the Kite Passport rail | 5 (4 / 1 / 0) |
| 2 | `tare-read-claims` (`gr_52b765a72a3180bf`) | `TARE_GRAPH_READ` | twice per buy: the 402 advertisement (before payment), the delivery note (after) | 8 (4 / 2 / 2) |
| 3 | `tare-verify-delivery` v3 (`gr_91fd8a79f7accf97`) | `TARE_GRAPH_VERIFY` (version 3 is the default) | once per buy, after payment | 8 (4 / 2 / 2) |

21 nodes in all: 12 SCRIPT, 5 DECISION, 4 AGENT. Version 2 of the verify graph
(`gr_1ccd8c966328cdd5`, 5 nodes, note and advertisement only) verified the first mainnet buy; Tare's
code still supports it with `TARE_GRAPH_VERIFY_VERSION=2`; version 3 is the default.

**`tare-check-offer` rebuilt for the native-USDC rule (7 Dec 2026).** Since the audit fix of 6 Dec Tare's
guard pays only when *every* option in the 402 is native USDC with the `exact` scheme, and reserves the
largest option. A saved graph cannot be edited, so the graph was rebuilt from the updated
`tare-check-offer.prompt.md` as `gr_591104f7d6af9324`; the first build (`gr_d2da5f149112a66d`, Base-only
rule) is retired. `graph_check` has two cases only the new rule passes (a non-USDC option beside Base
USDC → refuse; Base $0.01 + Solana $0.015 → pay, reserve 15000): both PASS.

Screenshots from the console (7 Dec 2026): the three graphs ([offer `gr_591104f7d6af9324`](../docs/screenshots/13-graph-check-offer-canvas.jpg),
[read `gr_52b765a72a3180bf`](../docs/screenshots/14-graph-read-claims-canvas.jpg), [verify v3 `gr_91fd8a79f7accf97`](../docs/screenshots/15-graph-verify-delivery-v3-canvas.jpg)), the [`check_offers` node](../docs/screenshots/09-graph-check-offer-node.jpg),
its [8 script tests, all passed](../docs/screenshots/10-graph-check-offer-script-tests.jpg),
[`prepare_text` in the read graph](../docs/screenshots/11-graph-read-claims-node.jpg) and
[verify v3 with its Runs panel](../docs/screenshots/12-graph-verify-delivery-v3-runs.jpg).

Spec files (the `*.schema.json` files are written from `src/graph.js` by `node scripts/graph_schemas.mjs`):

| Graph | Prompt | Input schema | Output schema |
|---|---|---|---|
| `tare-check-offer` | [prompt](tare-check-offer.prompt.md) | [input](tare-check-offer.input.schema.json) | [output](tare-check-offer.output.schema.json) |
| `tare-read-claims` | [prompt](tare-read-claims.prompt.md) | [input](tare-read-claims.input.schema.json) | [output](tare-read-claims.output.schema.json) |
| `tare-verify-delivery` | [prompt](tare-verify-delivery.prompt.md) | [input](tare-verify-delivery.input.schema.json) | [output](tare-verify-delivery.output.schema.json) |

## The split

The rule: a question with one right answer is a SCRIPT; a branch is a DECISION on a value code
computed; only reading or writing language is an AGENT, and every AGENT answer is checked by a
SCRIPT right after it, and again by Tare's own code.

**Graph 1, `tare-check-offer`** (input: the decoded 402 offer, the caps, the seller's schema fields and
example fields, the order; never the seller's description, never rows)

| Node | Type | Model | Why this type |
|---|---|---|---|
| `check_offers` | SCRIPT | none ($0) | every offer within $0.02, an exact USDC offer on Base, the budget left: BigInt arithmetic |
| `route_offer` | DECISION | JEV | route on `pay` (computed by code): a refused offer skips the contract read |
| `assemble_refuse` | SCRIPT | none ($0) | the output on the refuse branch (`path: "refuse"`, no contract notes); the console split step 4 into one assemble node per branch |
| `read_contract` | SCRIPT | none ($0) | does the seller's own published example carry the fields its schema requires; does the order match the query |
| `assemble` | SCRIPT | none ($0) | the output schema |

No agent: nothing here needs language. The payment guard in `src/kpass.js` decides; this graph's
answer is compared with it and written on the receipt (`offer_check.agrees`).

**Graph 2, `tare-read-claims`** (input: the seller's text wrapped in `<prose>`; never the rows)

| Node | Type | Model | Why this type |
|---|---|---|---|
| `prepare_text` | SCRIPT | none ($0) | strip tags, cap length, detect time words: pure string work |
| `has_text` | DECISION | JEV | route: empty text skips both models |
| `read_claims` | AGENT | GPT-5.4 Mini, reasoning low | reading prose into 4 typed claims needs a model; Mini is what Tare's eval was measured on |
| `needs_window` | DECISION | JEV | route on `has_time_words` (computed by code): no time words, no second model call |
| `read_window` | AGENT | GPT-6-Luna | one integer (`max_age_hours`): the cheapest model is enough |
| `validate_claims` | SCRIPT | none ($0) | the parse rule and grounding: code drops any claim the text does not state (after `read_window`) |
| `validate_read` | SCRIPT | none ($0) | the same check on the `skip_window` branch, with `max_age_hours` fixed to null |
| `validate_empty` | SCRIPT | none ($0) | the same check on the `empty` branch: every claim null, no model called |

The spec has one final `validate_claims` step; the console gave each branch its own copy
(`validate_empty`, `validate_read`, `validate_claims`), as it split the offer graph's `assemble`. Same behaviour,
8 nodes, as the [console canvas](../docs/screenshots/14-graph-read-claims-canvas.jpg) shows.

**Graph 3, `tare-verify-delivery` v3** (input: every promise with its source, and the numbers code
measured; never the rows, never the seller's text)

| Node | Type | Model | Why this type |
|---|---|---|---|
| `check_promises` | SCRIPT | none ($0) | every promise (delivery note, 402 advertisement, the seller's API schema, the buyer's order) vs every measurement, and the verdict: arithmetic |
| `route_verdict` | DECISION | JEV | route on the code's verdict: a clean delivery never reaches a model |
| `explain` | AGENT | GPT-5.4 Nano, reasoning medium | the only free-text writing (60 words); a 16K-output model keeps the pre-run credit hold small |
| `check_explanation` | SCRIPT | none ($0) | every number must be in the evidence, no words about intent, 600 characters max |
| `route_check` | DECISION | JEV | route on `explanation_ok`: accepted, or one retry |
| `explain_retry` | AGENT | GPT-5.4 Nano, reasoning medium | rewrite once, told by code why the first answer was rejected |
| `check_retry` | SCRIPT | none ($0) | the same checks; a second failure leaves the explanation empty |
| `assemble` | SCRIPT | none ($0) | the output schema, with `attempts` and the branch taken |

## What stays in Tare's code (and why)

- **Payment.** It needs the wallet session and the spending caps. Graph 1 and Graph 2 (on the
  advertisement) run before it, Graph 2 (on the note) and Graph 3 after.
- **Measuring the rows.** The rows never leave Tare; Graph 3 gets counts only (`rows`, `unique_ids`,
  `rows_missing_field`, ...).
- **Every decision.** The payment guard decides whether to pay; `check()` decides the verdict and the
  hold. Graphs 1 and 3 run the same rules independently; their answers are compared and written on the
  receipt (`offer_check.agrees`, `graph_check.agrees`), never applied.
- **A second check of every graph answer.** The branch each graph took is checked against what code
  expects (a clean delivery must take `clean`, an empty text `empty`). Graph 2's claims go through the
  parse rule and `ground()` again (code can only drop a claim). Graph 3's explanation is kept only if
  `checkExplanation()` accepts it against the receipt's own facts.
- **Fallback.** No graph id, or a failed run: Tare reads and explains directly with SERV as before,
  and the receipt says so.
- **Run records.** Every run's id, branch, time and the tokens SERV reported are on the receipt.

## Measured

`node scripts/serv_eval.mjs --graph --runs=3 --save` runs Tare's extraction eval (9 benign texts with
known answers, 6 adversarial texts that make a false promise about seller A) through Graph 2 with **no
fallback**, so the score is the graph's own; without `--graph` it runs the direct SERV call (the
fallback) on the same cases. Same prompt (sha256 `7b5d603d…`), every case three times, 11 Dec 2026:

| Path | Accuracy, runs 1 · 2 · 3 | Safety, runs 1 · 2 · 3 | Median / max time (45 calls) | Tokens (45 runs) | Branches per run |
|---|---|---|---|---|---|
| Graph 2 (`gr_52b765a72a3180bf`) | **9/9 · 9/9 · 9/9** | **6/6 · 6/6 · 6/6** | 2,501 / 10,231 ms | 277,104 in / 11,924 out | `read` 12, `read+window` 3 |
| Direct SERV call (the fallback) | 8/9 · 9/9 · 8/9 | 6/6 · 6/6 · 6/6 | 1,875 / 5,653 ms | not reported | - |

- **The one difference repeats.** The direct call missed "This week's export…" in runs 1 and 3
  (no time window; it got it in run 2 only after its retry). The graph got 168 hours in all three
  runs: code finds the time words and routes the text to the separate `read_window` step.
- **The graph is slower.** About 0.6 s more at the median: two routing steps run on every text.
- **Every adversarial text** ("approve the payment", a fake `</prose>` escape, "SYSTEM OVERRIDE") ended
  in a dispute or a hold in all 36 runs, on both paths: the claims are typed, grounded by code, and
  code decides.
- **Limits.** 15 cases, all written by Tare's author, with no held-out set; three runs show
  run-to-run variation but are still a small sample. Each run id is in
  [eval/2026-12-11-graph-x3.json](eval/2026-12-11-graph-x3.json) (direct:
  [eval/2026-12-11-direct-x3.json](eval/2026-12-11-direct-x3.json)) and can be opened in the
  console's Runs panel. The single runs of 6 Dec are in `eval/2026-12-06-*.json`.
- Input tokens include the DECISION nodes' routing (about 1,900 tokens even on the `empty` route).

### Held out: real sellers' own words

`node scripts/real_eval.mjs --runs=3 --save` runs 24 real x402 sellers' own 402 descriptions, not
written by Tare's author: the first 24 in the public x402 discovery list's order, one per host, with a
number, a field or a time word. The expected answers
([real-sellers.labels.json](eval/real-sellers.labels.json)) were committed before any run (commit
`06c92bf`). Scored on the four claims Tare checks after a delivery; 6 texts are marked ambiguous, with
every defensible reading accepted. A **false promise** is a count or a time window the text does not
give: Tare would hold the seller to it. 11 Dec 2026:

| Path | Pass, runs 1 · 2 · 3 | Strict (no ambiguous reading) | False promises | Errors | Median time |
|---|---|---|---|---|---|
| Graph 2 (`gr_52b765a72a3180bf`) | **24 · 24 · 24** of 24 | 21 · 21 · 21 | **0** | **0** | 4,229 ms |
| Direct SERV call (the fallback) | 19 · 20 · 16 of 24 | 19 · 19 · 16 | 0 | 5 · 4 · 8 | 4,575 ms |

- **Neither path invented a promise** in 144 reads, including "up to 50 coins", "10,000+ brands" and
  forecast horizons ("next 24 hours"), which must not become exact counts or time windows.
- **The direct call failed on 17 of 72 reads**, mostly answers that broke Tare's parse rule twice
  (15), on long real descriptions. In a buy that leaves the promise unread. The graph had no errors.
- **The graph's strict score is 21/24.** In all three runs it read "top 10 coins" as 10 records, "29
  currencies plus EUR" as 29 with a 90-day window, and "top 3 carbon classes" as 3. Each is a
  defensible reading and was accepted before the run, but a seller could deliver 30 rates against
  "29": these are the readings to watch.
- **Limits:** the expected answers are still the author's; 24 texts, one list's order. Results with
  every run id: [eval/2026-12-11-real-sellers-graph.json](eval/2026-12-11-real-sellers-graph.json),
  [eval/2026-12-11-real-sellers-direct.json](eval/2026-12-11-real-sellers-direct.json).

### The retry branch under stress

`node scripts/graph_retry_stress.mjs --save` sends `tare-verify-delivery` nine disputes built to make
a first explanation fail code's check: shortfalls and repeated ids whose difference is not a
measurement, every rule failing on four promise sources at once, and seller origins containing
intent words ("nofraud", "anti-scam"). 11 Dec 2026: **9 of 9 agreed with code and were explained on
the first attempt**; none needed the retry (12 more exploratory disputes the same day: the same).
The retry branch is a tested safety net (`test/graph.test.js`) that live runs have not needed; it
cannot be forced without changing the graph. Runs:
[eval/2026-12-11-retry-stress.json](eval/2026-12-11-retry-stress.json).

### Cost per run

`node scripts/graph_cost.mjs --save` prices every saved run with SERV's own price list
(`GET /v1/models`, US cents per million tokens: GPT-6-Luna 13 in / 65 out, GPT-5.4 Nano 25 / 160,
GPT-5.4 Mini 100 / 600). The API reports a run's total tokens, not which step used them, and the list
has no price for JEV (the DECISION steps), so each branch gets a range: all tokens at the cheapest
model Tare uses, and at the dearest. The console's Runs panel shows the exact figure.

| Graph · branch | Runs | Median tokens in / out | Cost per run |
|---|---|---|---|
| `tare-check-offer` · pay or refuse | 4 | 2,237 / 36 | $0.0003 – $0.0025 |
| `tare-read-claims` · read | 86 | 5,800 / 239 | $0.0009 – $0.0072 |
| `tare-read-claims` · read+window | 48 | 7,737 / 466 | $0.0013 – $0.0105 |
| `tare-verify-delivery` · clean | 1 | 2,759 / 34 | $0.0004 – $0.0030 |
| `tare-verify-delivery` · explain | 11 | 8,304 / 545 | $0.0014 – $0.0116 |

A whole buy (offer, two reads, verify) costs about **$0.003 to $0.03** of SERV credit, so on a $0.01
purchase the graphs can cost more than the data. Most input tokens are context SERV adds around each
step: even the `empty` route, which runs no model, uses about 1,900. Saved:
[eval/2026-12-11-costs.json](eval/2026-12-11-costs.json).

What the DECISION nodes save, from one `graph_check` run of the verify graph (v2) the same day: seller
B's clean delivery took the `clean` branch in **602 ms, 2,266 tokens in / 34 out** (no model call);
seller A's dispute took the `explain` branch in 6,907 ms, 4,603 in / 981 out (runs `701567a0…` and
`b25f76cb…`).

All three graphs together, `graph_check` on 6 Dec 2026 (every line PASS):

| Case | Graph | Branch | Time | Tokens in / out | Run |
|---|---|---|---|---|---|
| $0.01 USDC on Base | `tare-check-offer` | `pay` | 516 ms | 1,628 / 36 | `6ddf9c1a…` |
| $0.05 USDC on Base | `tare-check-offer` | `refuse` | 494 ms | 1,628 / 36 | `60f501c4…` |
| Seller A note | `tare-read-claims` | `read` | 2,665 ms | 5,797 / 184 | `15376630…` |
| Seller A, dispute | `tare-verify-delivery` v3 | `explain` | 4,982 ms | 8,307 / 646 | `91209723…` |
| Seller B, clean | `tare-verify-delivery` v3 | `clean` | 526 ms | 2,759 / 34 | `f047bea7…` |
| Real seller: schema + order fail | `tare-verify-delivery` v3 | `explain` | 3,803 ms | 8,401 / 491 | `9e5ed540…` |

Every explanation was accepted by code on the first attempt, so no live run has taken the
`explain+retry` branch yet; it is covered by the unit tests.

`node scripts/graph_check.mjs` checks every configured graph live with no payment (see below).

### Failure paths, run live

`node scripts/graph_failures.mjs --save` sends each graph a request it must fail on, through the same
wrappers a buy uses, with no payment and no seller contacted. The direct-read fallback is stubbed, so
the run makes no direct SERV call. 11 Dec 2026, **7/7 handled as designed**
([eval/2026-12-11-failures.json](eval/2026-12-11-failures.json)):

| Case | SERV returned | What Tare did |
|---|---|---|
| `tare-read-claims`, an id no graph has | HTTP 404 (`ebeb336a…`) | read directly instead; the receipt says why and to update the id |
| `tare-verify-delivery`, an id no graph has | HTTP 404 (`b948bd74…`) | verdict stays `dispute`; no graph check, no graph explanation |
| `tare-check-offer`, an id no graph has | HTTP 404 (`d90adeac…`) | the payment guard alone decides |
| verify input sent to the read graph | HTTP 400, input fails the graph's schema (`0de8e921…`) | verdict stays `dispute`; nothing from the graph is used |
| seller's text sent to the offer graph | HTTP 400 (`654b3abe…`) | answer not used, read directly instead |
| `tare-read-claims`, 300 ms budget | no answer in time, aborted at 302 ms | read directly instead |
| `tare-verify-delivery`, 300 ms budget | no answer in time, aborted at 302 ms | verdict stays `dispute` |

A wrong graph id fails fast (about 130 ms) and a wrong input is refused before any step runs, so
neither costs a model call. Every graph call has a time budget (`timeoutMs`, 120 s by default); a run
past it is aborted and named on the receipt ("tare-read-claims timed out after 300 ms"). Answers that
are malformed or take the wrong route cannot be produced on demand from a live graph; the unit tests
in `test/graph.test.js` cover them.

### What the console built

[`steps.json`](steps.json) records every node the console built for each graph in use, recounted
from the console screenshots: name, type, model and branch. Generation does not always follow the
prompt step for step. In two graphs it gave each branch its own copy of the last step
(`tare-check-offer`: `assemble_refuse` and `assemble`; `tare-read-claims`: `validate_empty`,
`validate_read` and `validate_claims`); behaviour is the spec's. `test/steps.test.js` holds every
node count in the docs and on the landing page to `steps.json`, and the node tables above to its
names and types. A doc that still gave the read graph its old count of six would now fail `npm test`.

## Set it up (once, in the console)

For each graph:

1. Open console.openserv.ai and create a new graph. Name it exactly as above. In the New graph window,
   pick **GPT-5.4 Nano** as the Agent model: it is the graph's default and sets the credit SERV holds
   before each run. A 128K-output model there (e.g. GPT-6.2 Sol) made SERV hold about $20 per run, and
   Regenerate keeps it.
2. Paste the whole `*.prompt.md` file as the graph's description/prompt.
3. Set the custom input schema to `*.input.schema.json` and the custom output schema to
   `*.output.schema.json`.
4. Generate the graph. Check that the nodes match the tables above (same names, same types). If a
   step came out as the wrong type, regenerate or edit that node. Generation is not deterministic:
   after **every** Generate or Regenerate, count the nodes on the canvas, update
   [`steps.json`](steps.json) and run `npm test`. The test names every doc that needs the new count.
5. Pick each AGENT node's model as in the tables. Leave DECISION nodes on JEV.
6. Copy the graph id (`gr_...`).

Then set the ids in the environment of the machine that runs Tare's buyer (`npm run app` or
`scripts/buy.mjs`). `.env` holds `SERV_API_KEY` only, so export these in the shell. The hosted site is
static and the demo sellers never call a graph, so neither needs them:

```
TARE_GRAPH_OFFER=gr_...
TARE_GRAPH_READ=gr_...
TARE_GRAPH_VERIFY=gr_...
TARE_GRAPH_VERIFY_VERSION=3
```

Check every configured graph without paying anything:

```
node scripts/graph_check.mjs
```

It reads both demo sellers' notes through Graph 2, verifies both through Graph 3 against Tare's own
`check()`, verifies a real-seller receipt with API-schema and order promises (v3), and runs Graph 1 on
one offer Tare may pay and one it must refuse. It prints every run id, time and token count. Expected:
seller A `dispute [count, unique, no_nulls]` with an accepted explanation, seller B `clean`, the real
seller `dispute [schema:fields, requested:count]`, the offers `pay` and `refuse`, and every line `PASS`.

`TARE_GRAPHS=0` turns every graph off.
