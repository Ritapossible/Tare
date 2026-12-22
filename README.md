# <picture><source media="(prefers-color-scheme: dark)" srcset="brand/tare-mark.svg"><img src="brand/tare-mark-dark-ink.svg" alt="Tare logo" width="40" height="40" align="absmiddle"></picture> Tare

**The label is not the delivery.**

Spending policies decide whether an agent may pay. **Tare checks what it got.**

Tare is an independent check of what an x402 data seller delivered. It checks the offer before paying,
pays the seller, has SERV read what the seller promised, counts and checks the delivered records in
plain code, and keeps an evidence-backed record of every seller that over-promised, so the agent
stops buying from it.

- **Live site:** https://tare-agent.vercel.app (the published run, read-only)
- **Demo video (Graph Sharding, 2:11):** [full quality, 1080p](https://tare-agent.vercel.app/video/tare-graph-sharding.mp4) · [on X](https://x.com/RitaCryptoTips/status/2131639940853248321)
- **Builder Rewards update (shop around, 22 Dec):** [on X](https://x.com/RitaCryptoTips/status/2135269206153150682)
- **Demo video (first round):** https://x.com/RitaCryptoTips/status/2120768705210532348 (1:50, voice-over and subtitles)
- **Built for:** SERV Hackathon 02, Kite track, and the Expansion Round (SERV Graph Sharding)
- **Networks:** Kite testnet by default. Base mainnet only through a Kite Passport session the owner
  approves with a passkey, at most $0.02 per call (five mainnet buys below; in the latest, Tare chose the seller from Kite's catalog).

> Pay per record? Then someone has to count the records.

## What's new: SERV Graph Sharding (Expansion Round)

[![Watch the Graph Sharding demo (2:11, 1080p, voice-over and subtitles)](web/video/tare-graph-sharding.jpg)](https://tare-agent.vercel.app/video/tare-graph-sharding.mp4)

**▶ [Watch the demo in full quality (2:11, 1080p)](https://tare-agent.vercel.app/video/tare-graph-sharding.mp4)** · [the same video on X](https://x.com/RitaCryptoTips/status/2131639940853248321) · [file in this repo](web/video/tare-graph-sharding.mp4)

> **Judging?** [`JUDGES.md`](JUDGES.md): a three-minute path, each claim with how to check it and the
> evidence, and what this does not show.

Tare now runs the three steps of a paid data purchase as SERV graphs: **check the offer** before money
moves, **read the promise**, and **verify the delivery**. Code runs every step that has one right
answer, a DECISION node only routes on a value code computed, and a model runs only where language has
to be read or written. Tare's own code still makes every decision; the graphs read and cross-check.

| Graph | When | Nodes (SCRIPT / DECISION / AGENT) | What it does |
|---|---|---|---|
| `tare-check-offer` (`gr_591104f7d6af9324`) | before payment | 5 (4 / 1 / 0) | checks the 402 offer against the caps (every option native USDC, one on Base, ≤ $0.02) and reads the seller's own contract (its schema vs its published example, the order vs the query). No model: every question has one answer |
| `tare-read-claims` (`gr_52b765a72a3180bf`) | before and after payment | 8 (4 / 2 / 2) | reads the seller's own words into typed claims; a second model step runs only when code finds time words |
| `tare-verify-delivery` v3 (`gr_91fd8a79f7accf97`) | after payment | 8 (4 / 2 / 2) | checks every promise (delivery note, 402 advertisement, the seller's API schema, the buyer's order) against numbers code measured; only a failed delivery reaches a model, whose explanation code checks, with one retry |

21 nodes: 12 SCRIPT, 5 DECISION, 4 AGENT. The rows never go to a graph, and no graph decides:

- the payment guard decides whether to pay, and `check()` decides the verdict and the hold;
- the offer and verify graphs run the same rules independently, and their answers are compared and
  written on the receipt (`offer_check.agrees`, `graph_check.agrees`), never applied;
- the branch each graph took is checked by code, the read graph's claims go through Tare's parse rule
  and grounding again, and a graph explanation is kept only if code accepts it;
- every run's id, branch, time and tokens are on the receipt; a failed run falls back to direct SERV
  calls, and the receipt says so.

**Measured** (run ids in [graphs/README.md](graphs/README.md)):

- Extraction eval through the read graph with no fallback, every case three times (11 Dec 2026):
  accuracy **9/9 in all three runs**, safety **6/6 in all three** (direct call, same cases: 8/9, 9/9,
  8/9 and 6/6 each run). These 15 cases are Tare's author's own; the held-out set follows. Results with every run id:
  [graphs/eval/](graphs/eval/). Failure paths run live: [7/7](graphs/README.md#failure-paths-run-live).
- Held out, on 24 real x402 sellers' own descriptions (expected answers committed before the run):
  the read graph **24/24 in all three runs** (21/24 scored strictly) with **no invented promise and no
  error**; the direct call 19, 20 and 16 of 24, with 17 errors. [Details](graphs/README.md#held-out-real-sellers-own-words).
- Cost: about $0.003 – $0.03 of SERV credit per buy, from SERV's own price list ([per branch](graphs/README.md#cost-per-run)).
- `graph_check` with all three graphs: every line PASS. A clean delivery skips the model (verify
  graph: 526 ms, 34 output tokens); a dispute is explained (4,982 ms, 646 output tokens). The offer
  graph answers in about 0.5 s with no model call.

Graph specs, node tables, setup steps and results: [graphs/README.md](graphs/README.md).

**In the SERV console** (7 Dec 2026):

The three graphs Tare uses, as built in console.openserv.ai (node names and types in
[graphs/README.md](graphs/README.md)):

| `tare-check-offer` · `gr_591104f7d6af9324` (5 nodes, no model) | `tare-read-claims` · `gr_52b765a72a3180bf` (8 nodes) | `tare-verify-delivery` v3 · `gr_91fd8a79f7accf97` (8 nodes) |
|---|---|---|
| ![tare-check-offer graph](docs/screenshots/13-graph-check-offer-canvas.jpg) | ![tare-read-claims graph](docs/screenshots/14-graph-read-claims-canvas.jpg) | ![tare-verify-delivery v3 graph](docs/screenshots/15-graph-verify-delivery-v3-canvas.jpg) |

Inside the nodes:

| `tare-check-offer` (`gr_591104f7d6af9324`): the `check_offers` SCRIPT node | `check_offers`: 8 script tests, all passed |
|---|---|
| ![check_offers node goal](docs/screenshots/09-graph-check-offer-node.jpg) | ![check_offers script tests](docs/screenshots/10-graph-check-offer-script-tests.jpg) |
| **`tare-read-claims` (`gr_52b765a72a3180bf`): the `prepare_text` SCRIPT node** | **`tare-verify-delivery` v3 (`gr_91fd8a79f7accf97`): the graph and its Runs panel** |
| ![prepare_text node goal](docs/screenshots/11-graph-read-claims-node.jpg) | ![verify v3 runs](docs/screenshots/12-graph-verify-delivery-v3-runs.jpg) |

The offer check is code: SERV runs its own 8 tests against the node (every native USDC pair, both
caps at the exact limit and one unit above, a non-Base option alone, unreadable amounts, no options).

## First mainnet buy, through Kite Passport (6 Dec 2026)

Tare bought a 3-day Tokyo forecast from a seller in Kite's catalog,
`GET https://weather.hugen.tokyo/weather/forecast?city=Tokyo&days=3`, for $0.01, inside a Kite
Passport session the owner approved with a passkey ($0.02 per call, $0.15 total, 2 hours).

- **Verdict: clean.** The seller sends plain JSON with no delivery note, so Tare checked it against two
  promises code reads itself: the 8 fields the seller's own API schema (`/openapi.json`) requires in
  every record (all present in all 3), and the buyer's order of 3 records (3 arrived). The 402
  description "1-7 days" was read as a range, not a count.
- **Settlement:** [`0x54f4f7384ab31b2bd79b62c5c76f203129bb962e0495971454af295729cbd021`](https://basescan.org/tx/0x54f4f7384ab31b2bd79b62c5c76f203129bb962e0495971454af295729cbd021),
  Base block 66,993,149: 0.01 USDC from the Passport wallet to the seller's `payTo`, checked on-chain.
- **Receipt:** `rcpt_5a61c228-208b-4c47-b3f8-eb7259a3fb9c` on the live site.

![Mainnet receipt: Weather seller, clean](docs/screenshots/08-receipt-weather-mainnet-clean-full.png)

## Three more mainnet buys, all three graphs on (11 Dec 2026)

Same seller, a new Passport session the owner approved with a passkey ($0.02 per call, $0.05 total).
Each buy ran `tare-check-offer` before paying, `tare-read-claims` on the seller's 402 description and
`tare-verify-delivery` v3 on what arrived. Every settlement was checked on Base: 0.01 USDC from the
Passport wallet to the seller's `payTo`.

| Order | Ordered | Arrived | Verdict | Settlement on Base | Receipt |
|---|---|---|---|---|---|
| Lagos, 1 day | 1 | 1 | clean | [`0x8d725f3c…`](https://basescan.org/tx/0x8d725f3ca3dd7592ed348ab0c3f89510538a848f68c4958ad09b51839a76f476) (block 69,171,329) | `rcpt_faeeb670-32a5-42b9-843c-c9ff5143495b` |
| London, 5 days | 5 | 5 | clean | [`0xa67064c7…`](https://basescan.org/tx/0xa67064c7a1cb3d9362c64ba6771812830576c0aeaccd3a1681ff78d606742db7) (block 69,171,778) | `rcpt_c94247dc-6fb8-4bf8-be37-dd89bd5ed6cf` |
| Tokyo, 7 days | 7 | 7 | clean | [`0x0fdf468a…`](https://basescan.org/tx/0x0fdf468ab17e935ed56f160b74c8a9f320cbca45aa216824a736dceec0c2f80c) (block 69,171,891) | `rcpt_9fb07c22-89b8-4ec4-a7eb-e9ef0735a55d` |

In all three the offer graph agreed with the payment guard and the verify graph agreed with Tare's code.
The read graph took the read+window branch (about 7 s); offer and verify each took under 1.1 s. The
graph run ids are on each receipt's **Graph runs** card.

## Shop around in Kite's catalog before paying (15 Dec 2026)

Until now Tare checked a seller you chose. Now it can choose: give it the kind of data you want and
your values, and it searches **Kite's paid-service catalog**, reads every candidate's 402 offer
**without paying**, and ranks the sellers it would pay. `--buy` then buys from the first one through
the normal buy flow, and the receipt says how the seller was chosen.

```
node scripts/shop.mjs weather forecast --set lat=51.5074 --set lon=-0.1278 --save
node scripts/shop.mjs exchange rate --top 10 --save
```

For each catalog seller, **Tare's code decides**, in this order, and the first failure is the reason
it is skipped:

1. **Tare's own record:** a seller Tare holds is skipped and its 402 is never even read.
2. **Kite's record of the endpoint:** only ones whose latest real call worked (`untested` and `broken` are skipped).
3. **Your order:** the seller must take every value you gave (a seller that ignores `lat`/`lon` would answer
   for the catalog's example city instead), and it must be a GET without a body. With no values, Tare uses
   the catalog's own verified example call and says so.
4. **The payment guard** on the seller's 402: every option native USDC, one on Base, at most $0.02 a call.
5. **The price:** a 402 asking more than Kite's catalog lists is skipped.
6. **Ranking:** cheapest first, then more clean buys on Tare's record, then the catalog's order.

**The SERV graphs read and cross-check, never choose.** `tare-check-offer` runs on every offer that was read
(its pay/refuse is compared with the guard's), and `tare-read-claims` reads each ranked seller's own 402
description into claims, shown and kept for the buy, never ranked on. No catalog text goes to SERV.
Catalog search uses Kite's `ksearch` CLI (public reads, spawned with an argv array).

Measured live on 15 Dec, no payment ([`graphs/eval/`](graphs/eval/)):

| Search | Looked at | Tare would pay | Skipped, and why | Graph runs |
|---|---|---|---|---|
| `exchange rate`, catalog examples | 10 | 7 (best: $0.001) | over the $0.02 cap (1); a payment option on another chain that is not native USDC: Arc, Algorand (2) | 17, every offer check agrees with the guard |
| `weather forecast`, London by lat/lon | 12 | 1 (weather.hugen.tokyo, 4 clean buys on record) | needs a city or place name, or does not take lat/lon (8); a payment option on another chain (2); untested in Kite's catalog (1) | 4, all agree |

**Then it bought, on mainnet (16 Dec).** `shop.mjs weather forecast --set lat=51.5074 --set lon=-0.1278
--set days=3 --expect-count 3 --top 14 --buy`, in a new session the owner approved with a passkey
($0.02 a call, $0.02 in all): 14 sellers looked at, 1 passed every check, weather.hugen.tokyo at $0.01.
Clean: 3 records, every schema field, the offer graph said pay like the guard, the verify graph agreed.
Settled on Base: [`0x8314363045dc47798efcaf863c0c956ee7d8b0250f55193c2f7b9162f0b21323`](https://basescan.org/tx/0x8314363045dc47798efcaf863c0c956ee7d8b0250f55193c2f7b9162f0b21323)
(block 71,033,507, 0.01 USDC). The receipt carries the "Chosen from Kite's catalog" card
([screenshot](docs/screenshots/16-receipt-shop-london-mainnet.png); run saved in
[`graphs/eval/2026-12-16-shop-weather-forecast.json`](graphs/eval/2026-12-16-shop-weather-forecast.json)).

Posted on X for the Kite × SERV Builder Rewards: https://x.com/RitaCryptoTips/status/2135269206153150682.

Earlier runs the same day also caught two weather sellers whose 402 asked more than their catalog listing
($0.002 against $0.001, and $0.01 against $0.005). Tests: `test/shop.test.js` (17), with a fake catalog,
fake 402s and fake graphs.

## Quick start

Requires Node 22 or newer.

```
git clone https://github.com/Ritapossible/Tare && cd Tare
npm ci
npm test                      # 311 tests; SERV, graphs and the payment rail are faked, no network
cp .env.example .env          # then set SERV_API_KEY
node scripts/serv_check.mjs   # one real SERV call through the production client
npm run app                   # live console on http://127.0.0.1:4020/app
```

To use the graphs, export their ids in the shell that runs Tare (see Configuration), then check them
with no payment: `node scripts/graph_check.mjs`.

## How it works

1. **Read the offer.** Before paying, Tare makes an unpaid request and reads the seller's 402: its
   description (the promise made before any money moves) and its payment options. It also reads the
   seller's published API schema (`/openapi.json`), if it has one. On the Passport rail, the payment
   guard refuses unless every option is native USDC with the `exact` scheme, one is on Base, and all
   are within the caps; `tare-check-offer` checks the same offer independently.
2. **Pay.** Over x402: on Kite testnet (pieUSD) or, through Kite Passport, on Base (USDC), inside hard
   spending caps. Tare keeps the settlement hash the rail returns and never makes one up.
3. **Find the records.** Tare's demo sellers send `{prose, rows}`. A real seller sends its API's JSON;
   Tare finds the records in it (e.g. `days`) and records where.
4. **Read the promises.** SERV (`gpt-5.4-mini-serv-multipath`, or the `tare-read-claims` graph) reads
   only the seller's own words, the advertisement and the delivery note, never the rows, into four
   claims (`claimed_count`, `unique`, `fields`, `no_nulls`) and, only when the seller mentions time, a
   window (`max_age_hours`). Code drops any claim the text does not support: a count must be a number
   the seller states exactly, not "up to 20", "10,000+" or "1-7". Two more promises need no model: the
   fields the seller's API schema requires, and the buyer's order (`--expect-count 3`).
5. **Check.** Code, not SERV, counts records, distinct ids, fields, empty values and timestamp ages,
   and checks every promise. A failed promise is a **dispute**, labelled by its source: `count` (the
   note), `advertised:fields`, `schema:fields`, `requested:count`. A delivery where nothing promised a
   count is **unverifiable**. Either one puts the seller on hold, and the next buy stops before any
   payment is attempted. The verify graph runs the same rules and its answer is compared.
6. **Explain.** For a dispute, the verify graph (or SERV directly) writes a short plain-English
   explanation from the numbers code measured, never the seller's text or the rows. Code rejects it
   unless every number in it is in the evidence, and it never changes the verdict.
7. **Record.** Each buy becomes a receipt: the settlement hash and its network, the body's sha256, the
   prompt's sha256, every promise word for word, and every graph run. Seller records can be published
   for other agents.

Details: [SPEC.md](SPEC.md) (behaviour), [ARCHITECTURE.md](ARCHITECTURE.md) (structure),
[docs/WRITEUP.md](docs/WRITEUP.md) (the first-round write-up), [graphs/README.md](graphs/README.md)
(the graphs).

## SERV

1. Sign in at https://console.openserv.ai and create an API key.
2. Put it in `.env` as `SERV_API_KEY`.
3. SERV credit pays for inference only. It never funds a payment.
4. `node scripts/serv_check.mjs` makes one completion with the production client, request and
   parser, and prints the raw content, `finish_reason`, `usage` and the parsed claims. On an error
   it prints it and exits non-zero.

| | |
|---|---|
| Model (direct path) | `gpt-5.4-mini-serv-multipath`, `reasoning_effort: low`, strict JSON schema, 400-token cap |
| Main prompt sha256 | `7b5d603d7c140d3cf34afc3b525cac2e7ddb4bd001a092f26fa28c89437bec86` |
| Freshness prompt sha256 | `b7089fef4ceba1244340c9c975202a8630356e20298c6d3fa0b81fe59facaa1c` |
| Explanation prompt sha256 | `eaed79bd697a4403d45ec4d5f275daf116dd606606ee541435c599d11af589f6` ([`src/explain.js`](src/explain.js)) |
| Source | [`src/prompt.js`](src/prompt.js); graphs: [`graphs/`](graphs/README.md) |

**Live evaluation** (`node scripts/serv_eval.mjs`, add `--graph` for the read graph): 9 honest seller
texts with known answers, 6 injection attempts that each make a false promise about seller A. Latest
(11 Dec 2026, `--runs=3`): graph 9/9 and 6/6 in all three runs, direct 8/9 · 9/9 · 8/9 and 6/6 each run. No manipulated text got seller A verified.

**Dispute explanations.** After a verdict is final, a model turns the evidence into plain English for
the operator and the seller. From the verify graph, on seller A:

> "From the delivery note, you promised a record count of 1240 unique ids, but the delivery contains
> 860 unique ids (1240 total rows). The delivery note also promised no empty values, but 40 rows have
> an empty ts."

It is written from a small JSON of facts built in code: the claims already read, the numbers code
measured and the failed checks. No seller text and no rows go in, so there is nothing to inject into.
Code checks the answer: every number must be in the evidence, no guesses at intent, at most 600
characters, otherwise it is dropped. It never changes the verdict or the hold.

**SERV platform tools.** Direct requests declare `serv_disable_content_filter` by default. The default
filter refused plain texts like "Here is your data.", and accuracy was 7/9. SERV's Prompt Guard is
deliberately off: it turns an injection attempt into a SERV failure, so the seller would be paid but
not held. Both were measured; see the write-up.

## Payment rail

Two rails behind one interface, chosen with `TARE_PAYMENT_RAIL`:

- **`kpass`** (default): Kite Passport pays from a session the owner approves with a passkey. Kite pays
  only hosts in its service catalog, and every catalog service settles in mainnet stablecoins (mostly
  USDC on Base). So Tare guards this rail itself, before kpass runs. `TARE_KPASS_NETWORK` must be set
  (`mainnet` or `kite-testnet`; there is no default, so an unset value refuses every payment). On
  `mainnet` Tare reads the seller's unpaid 402 and refuses unless *every* option is native USDC with
  the `exact` scheme and within $0.02, and one is USDC on Base; a ledger per Passport session refuses
  past $0.15 (settings can only lower these; never above $0.30), and `TARE_KPASS_SESSION` is required,
  so the account allowance is never used. After paying, Tare compares what kpass reports (network,
  asset, amount, session) with the offer it approved; any difference holds the seller. The session's
  own caps, enforced by Kite, are the second line.
- **`x402-direct`**: Tare signs the standard x402 `exact` payment with a testnet-only key, and the
  Pieverse facilitator settles it on Kite testnet. Tare refuses to sign anything but testnet pieUSD on
  `eip155:2368`, at most 0.05 per payment and 1 in total over the key's lifetime.

**Why the first round used the direct rail.** On 10 Nov 2026 Kite Passport worked up to the payment,
then returned `payment_target_forbidden: host_not_in_executable_catalog`: Tare's demo sellers are not
in Kite's catalog. So the demo sellers were paid with `x402-direct` on Kite testnet:

- **Payer (signer):** `0x7979989aD2A57dC6bBf28fFB120b18aC0aB10895`, a testnet-only key held by Tare
- **Payee:** `0x9Ef47eA89403c6a2637271B655b0C5b99c68C447`, the owner's Kite Passport wallet (`PAY_TO`)
- **Settled by:** the Pieverse facilitator, on Kite testnet (chain 2368)

Real Kite testnet settlements from the published run, verified on-chain, 0.001 pieUSD each:

- Seller A, dispute: `0x03a0603f6a3f8642316f5ddb0582da5198e2f22b68a40d17140a3e91e8d6a47e`
- Seller B, verified: `0x0b8bffedbef168576ef66332dd8bce4f5d562e53c8a2b45558013d356b3e7591`

The Passport payment, on Base, is the Weather buy above.

### Kite Passport setup (kpass 6.13.13, mainnet)

```
curl -fsSL https://cli.gokite.ai/install.sh | bash
kpass login                                # sign in (or create the account)
kpass sandbox off                          # live mode: the catalog settles on Base
export TARE_KPASS_NETWORK=mainnet          # Tare's own guard profile (no default)
kpass agent:register --type <agent> --output json
kpass session create --separate --preview --price 0.01 --output json \
  --delegation '{"task":{"summary":"Tare: buy one forecast and verify it"},"payment_policy":{"max_amount_per_tx":"0.02","max_total_amount":"0.15","ttl_seconds":7200}}'
# run the preview's on_yes_command, open the approval link, approve with your passkey
TARE_KPASS_SESSION=<session id> node scripts/buy.mjs '<catalog seller url>' --expect-count <n>
```

You approve the session with your passkey; Tare never automates that. Fund the Passport wallet with a
little USDC on Base; x402 `exact` on Base needs no ETH. For the testnet direct rail:
`node scripts/x402_wallet.mjs`, fund the printed address with testnet pieUSD, then run with
`TARE_PAYMENT_RAIL=x402-direct` ([docs/RUNBOOK.md](docs/RUNBOOK.md)).

## Try it

```
node scripts/reset.mjs   # clean slate (keeps the lifetime spending ledgers)
node scripts/buy.mjs a   # seller A from sellers.json
node scripts/buy.mjs a
node scripts/buy.mjs b
```

- Buy seller A. See: 1,240 claimed, 860 unique, dispute. The delivery note fails count, unique and
  no_nulls; the 402 advertisement fails `advertised:fields` (it promised a `score` field). A testnet
  hash, seller A held.
- Buy seller A again. See: stopped, not paid, the payment counter unchanged.
- Buy seller B. See: 200 promised, 200 delivered, verified, a testnet hash.
- A real catalog seller, through Passport (see above):
  `node scripts/buy.mjs 'https://weather.hugen.tokyo/weather/forecast?city=Tokyo&days=3' --expect-count 3`.

The same buys work from the console (`npm run app`). Sellers and their deploy steps:
[sellers/README.md](sellers/README.md).

## Seller records: warn other agents

`node scripts/publish.mjs` publishes the local run for the hosted site:

- [`/records.json`](https://tare-agent.vercel.app/records.json): one record per seller, held or in good
  standing, with the evidence (every promise word for word, the plain-English explanation, promised vs
  delivered, failed checks, settlement hash, body hash, prompt hash).
- [`/check`](https://tare-agent.vercel.app/check): look up any seller before paying.
- `/badges/<host>.svg`: a "Verified by Tare" badge, only for sellers verified and in good standing.

Another agent opts in by trusting the feed:

```
TARE_FEEDS=https://tare-agent.vercel.app/records.json node scripts/buy.mjs <seller url>
```

A seller held in a trusted feed is stopped before payment (override per buy with
`--allow-feed-hold`). An unreachable or malformed feed never blocks a buy, and the receipt says what
happened. There is no global blacklist: each operator chooses which feeds to trust.

**Paid lookups.** The feed can be sold over x402 with the same seller template, at 0.001 testnet pieUSD
per lookup ([sellers/README.md](sellers/README.md), "The records feed as a paid service"). An agent
pays for lookups only with `TARE_PAY_FEEDS=1`; the payment uses the same rail and caps as a buy, is
cached for 5 minutes and is noted on the receipt. Tested live on 10 Nov 2026: a fresh agent paid one
lookup (`0x217a85b7ee1563555664308ca6800510efb22a4a403ceb159dad4ee15c8d3d20`, Kite testnet), saw seller A
held, and made no payment to seller A.

## Verifiable identity

Two checks, both built on Kite Passport's public agent directory:

- **Who published a seller record.** `records.json` is signed by Tare's publisher key
  (`0xC0982A3115D80AcFC30E17544478F544204b6091` since 11 Dec 2026, created with `node scripts/identity.mjs`; it replaced `0x9C81aD8f2B0e3Ff97604F4a3CFCbd6771Df89485`, whose
  private key was lost with a cloud machine, so update any pin of the old address; signing is EIP-191 over a sha256 of the
  feed's canonical JSON). An agent can pin the publisher it trusts, and a feed whose signature does
  not check out is ignored, with a note on the receipt:

  ```
  TARE_FEEDS=https://tare-agent.vercel.app/records.json#0xC0982A3115D80AcFC30E17544478F544204b6091 node scripts/buy.mjs <seller url>
  TARE_FEEDS=https://tare-agent.vercel.app/records.json#did:kite:<controller>:<agent> ...
  ```

  With a `did:kite:` pin, the signer must hold one of that agent's **active keys in Kite Passport**
  (`GET https://passport.prod.gokite.ai/v1/agents/<did>/signingKeys`). Tare derives each key's address
  from Kite's published public key itself; it matches Kite's own `settlement_address`.
- **Who the seller is.** Before paying, Tare looks the seller's origin up in Kite's agent directory
  and writes the result on the receipt and the seller record: the seller's DID, or "not registered".
  It is evidence only and never blocks a buy.

Binding the publisher key to a Kite DID needs the account owner's one-time Kite onboarding (a
permanent identifier and KYC); the steps are in `scripts/identity.mjs`. Until then the feed is
signed by the key's address alone.

## Add Tare to your agent

```js
// npm install github:Ritapossible/Tare   (SERV_API_KEY in the environment)
import { verify, tareFetch } from "tare";
const r = await verify(sellerText, rows);   // { verdict: "clean" | "dispute" | "unverifiable", failed, claims }
const receipt = await tareFetch(sellerUrl);  // pay over x402, check, record; held sellers are refused
```

`verify` never pays: it reads the seller's text with SERV and checks your rows in code. `tareFetch`
is the full buyer, as in the CLI; it keeps its store in `./data/store.json` of the calling process.

## Configuration

`.env` holds `SERV_API_KEY` only; set everything else in the environment of the machine that runs
Tare's buyer. The hosted site is static and needs none of it.

| Variable | Default | What it does |
|---|---|---|
| `SERV_API_KEY` | (required for checks) | SERV API key, in `.env` |
| `TARE_PAYMENT_RAIL` | `kpass` | `kpass` or `x402-direct` |
| `TARE_KPASS_NETWORK` | none (refuses) | `mainnet` (native USDC, Passport session) or `kite-testnet` (pieUSD) |
| `TARE_KPASS_SESSION` | none | The Passport session the owner approved; required on `mainnet` |
| `TARE_PASSPORT_MAX_PER_CALL` | `0.02` | Passport per-call cap in dollars; can only be lowered |
| `TARE_PASSPORT_MAX_TOTAL` | `0.15` | Passport cap per session in dollars; never above `0.30` |
| `TARE_GRAPH_OFFER` | none | `tare-check-offer` graph id (Passport rail only) |
| `TARE_GRAPH_READ` | none | `tare-read-claims` graph id; unset = direct SERV calls |
| `TARE_GRAPH_VERIFY` | none | `tare-verify-delivery` graph id |
| `TARE_GRAPH_VERIFY_VERSION` | `3` | `2` for the older verify graph (delivery note and advertisement only) |
| `TARE_GRAPHS` | on | `0` turns every graph off |
| `TARE_API_SCHEMA` | on | `0` skips the unpaid read of the seller's `/openapi.json` |
| `TARE_FEEDS` | none | Comma-separated `records.json` URLs to trust (https only) |
| `TARE_PAY_FEEDS` | off | `1` lets Tare pay feeds that charge per lookup |
| `TARE_SERV_TOOLS` | `disable_content_filter` | SERV platform tools, comma list or `none` |
| `TARE_KITE_DIRECTORY` | on | `0` skips the seller lookup in Kite's agent directory |
| `PORT` | `4020` | Port of the local console |

The graphs in use: `TARE_GRAPH_OFFER=gr_591104f7d6af9324`, `TARE_GRAPH_READ=gr_52b765a72a3180bf`,
`TARE_GRAPH_VERIFY=gr_91fd8a79f7accf97`, `TARE_GRAPH_VERIFY_VERSION=3`.

## Scripts

| Command | What it does |
|---|---|
| `npm run app` | Local console with live Buy buttons |
| `node scripts/buy.mjs <a\|b\|url>` | One buy (`--request-id`, `--expect-count N`, `--allow-feed-hold`) |
| `node scripts/shop.mjs <kind of data>` (`npm run shop`) | Shop around in Kite's catalog: rank the sellers Tare would pay, without paying (`--set name=value`, `--expect-count N`, `--top N`, `--save`; `--buy` buys from the first) |
| `node scripts/graph_check.mjs` (`npm run graph:check`) | Live check of every configured graph against Tare's code, no payment |
| `node scripts/graph_failures.mjs` (`npm run graph:failures`) | Live failure paths of every graph (an id no graph has, another graph's input, a short time budget), no payment; `--save` to `graphs/eval/` |
| `node scripts/real_eval.mjs` | Held-out extraction eval on 24 real sellers' own descriptions (`--graph`, `--direct`, `--runs=3`, `--save`) |
| `node scripts/graph_retry_stress.mjs` | Hard live disputes for the verify graph's explanation loop, no payment (`--save`) |
| `node scripts/graph_cost.mjs` | Cost range per graph branch from SERV's price list and every saved run (`--save`) |
| `node scripts/restore_store.mjs` | Rebuild `data/store.json` from the published site on a fresh machine (never overwrites) |
| `node scripts/graph_schemas.mjs` | Write the graphs' input/output schema files from `src/graph.js` |
| `node scripts/reset.mjs` | Clear receipts and holds (keeps the lifetime spending ledgers) |
| `node scripts/unblock.mjs <origin>` | Release a held seller after review |
| `node scripts/resolve.mjs` | List or resolve a payment whose outcome is unknown, after checking the explorer |
| `node scripts/publish.mjs` | Write `web/data/state.json`, `web/records.json` and badges for the hosted site |
| `node scripts/seller_probe.mjs <url>…` | Check a seller charges testnet pieUSD 0.001, without paying |
| `node scripts/serv_check.mjs` | One SERV call through the production client |
| `node scripts/serv_eval.mjs` | Live accuracy and injection-safety evaluation (`--graph` through the read graph, `--runs=3` every case three times, `--save` to `graphs/eval/`) |
| `node scripts/real_probe.mjs` | What real x402 sellers promise in their advertisements (no payment) |
| `node scripts/x402_wallet.mjs` | Create or show the testnet-only key for the direct rail |
| `node scripts/explain.mjs <id> --body <file>` | Add an explanation to a stored dispute without paying again; refuses unless the file's sha256 equals the receipt's body hash |
| `node scripts/identity.mjs` | Create or show the publisher key that signs `records.json`; `--did` links it to a Kite agent |

## Web app

Pages: landing `/`, console `/app`, receipt `/app/receipt`, sellers `/app/sellers`, check a seller
`/check`, docs `/docs`. Static HTML, CSS and ES modules in `web/`, no build step. Each receipt shows
every promise word for word, every check by source, the graph runs (branch, time, tokens) and the
settlement hash with its network; a Base hash links to basescan.

**Hosting on Vercel:** import the repo, set **Root Directory** to `web`, Framework Preset **Other**,
no build command. The hosted site is read-only and shows the published run: payments are signed on
the operator's machine, never by the website.

**Safety limits.** Every page loads scripts only from its own origin (a strict Content-Security-Policy,
no inline script, no framing), on Vercel and on the local console. Tare never follows a seller's
redirect, and caps what it reads from a seller: 64 KB for a 402, 1 MB for an API schema, 10 MB for a
delivery, 2 MB for a feed. Seller field names are used only when they look like identifiers (at most
50). One buy runs at a time, across processes too: a second console or CLI buy gets HTTP 409 until
the first finishes.

| Seller A: dispute (testnet) | Seller B: clean (testnet) |
|---|---|
| ![Seller A receipt](docs/screenshots/06-receipt-seller-a-dispute.png) | ![Seller B receipt](docs/screenshots/07-receipt-seller-b-clean.png) |

## Demo video

First round: a 1:50 walkthrough with a female voice-over and subtitles: the problem, the solution,
then the live console making real Kite testnet payments (A disputed, A stopped, B verified), a
receipt, another agent being warned, and the check page. Watch it on X:
https://x.com/RitaCryptoTips/status/2120768705210532348. It is built from [`video/`](video/README.md)
(scenes recorded from Chrome, voice by the open-source Kokoro model running locally); the rendered
file is not committed.

Graph Sharding: a 2:11 video in the same format and voice, built from
[`video/graphs/`](video/graphs/README.md): the three graphs in the SERV console, a live check of all
three, and a mainnet receipt carrying all three graph runs. Watch it in full quality at
https://tare-agent.vercel.app/video/tare-graph-sharding.mp4 (committed as [`web/video/tare-graph-sharding.mp4`](web/video/tare-graph-sharding.mp4)) or on X:
https://x.com/RitaCryptoTips/status/2131639940853248321.

## Tests

```
npm test
```

311 tests with `node --test`. SERV, the graphs and the payment rail are injected fakes, so tests never
touch the network. Test hashes are obviously fake (`0xTEST…`, `0x7e57…`).

## License

MIT
