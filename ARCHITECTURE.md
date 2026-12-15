# Tare — Architecture

## One picture

```
            your laptop (buyer)                                    public internet
 ┌────────────────────────────────────────────┐
 │  ui (127.0.0.1:4020)   scripts/buy.mjs     │
 │          │                  │              │
 │          └──────► buy() ◄───┘              │
 │                   │                        │
 │   1 idempotency ──┤ seen → stored receipt  │
 │   2 held? feeds? ─┤ yes → refused (stop)   │
 │   3 unpaid GET ───┼── 402 offer + ad ──────┼──► seller
 │     API schema ───┼── OpenAPI doc ─────────┼──► seller
 │     offer graph ──┼── offer, caps, fields ─┼──► SERV graph tare-check-offer   (compared only)
 │   4 guard → pay ──┼────────────────────────┼──► Kite Passport (USDC on Base) or x402-direct
 │                   │   body + hash          │      (pieUSD, Kite testnet) ──► seller ─► JSON
 │   5 read claims ──┼── seller text only ────┼──► SERV graph tare-read-claims  (or SERV direct)
 │   6 check()       │   claims JSON          │
 │     verify graph ─┼── counts only ─────────┼──► SERV graph tare-verify-delivery (compared only)
 │   7 store, hold   │                        │
 └───────────────────┴────────────────────────┘
```

Tare (the buyer agent) runs on the human's machine: `kpass` needs a passkey approval that is never
automated. Only the two demo sellers (Render) and the static site (Vercel) are hosted; neither calls
a graph.

## Trust boundaries

| Input | Trusted? | Handling |
|---|---|---|
| Seller prose | No | Sent to SERV inside `<prose>` tags; tags in the text are stripped |
| Seller rows | No | Never sent to SERV or a graph; only counted by `check.js` |
| Seller 402 offer | No | Checked by the Passport guard before paying; the offer graph gets the decoded offer only |
| Seller API schema | No | Only the required field names are read, by code; fetched with a timeout |
| SERV output | No | Whitelisted to four typed fields; anything else dropped; grounded in the seller's text |
| Graph output | No | Claims re-parsed and re-grounded; verdicts and pay/refuse only compared; explanation number-checked; branch checked |
| `kpass` output | Yes, for payment facts | Hash taken only from kpass's `payment.transaction_hash` or `PAYMENT-RESPONSE`, 32-byte hex only; absent ⇒ no hash |
| Kite catalog (`ksearch` output) | No | Ids and hosts validated; call URLs must be https on the card's host; only hosts, ids, prices and states are kept; never sent to SERV or a graph |
| Seller URL from user | Yes | `new URL()` parsed; origin is the blocklist key |

The decision path (`check.js` → `buy.js`) never reads a string a model or a graph wrote except the
typed claim values, after grounding.

## Modules

```
src/
  prompt.js      SYSTEM_PROMPT (verbatim) + PROMPT_SHA256
  serv.js        extractClaims(prose, { client }) → claims | throws ServInvalidError
                 parseClaims(text) → claims | null  (pure; the parse rule)
  check.js       check(body) → { count, unique_count, failed: [rule…], verdict }  (pure)
  delivery.js    findRecords / parseDelivery (records in any JSON), readApiSchema, requiredFields,
                 exampleFields (the 402's bazaar example)
  graph.js       the only caller of SERV graphs: runGraph (run id, ms, tokens), createGraphExtract,
                 createGraphVerify (v2/v3), createGraphOffer, graph schemas, graphIdsFromEnv
  catalog.js     Kite's catalog through `ksearch` (argv, no shell): search(words), detail(id), parsers
  shop.js        shopAround: read each catalog seller's 402 unpaid, guard, rank in code; callUrl, shopSummary
  explain.js     dispute explanation prompt + checkExplanation (every number must be in the facts)
  kpass.js       execute(url) → { status, bodyText, paymentHash|null, network?, raw }
                 the Passport guard (checkPassportChallenge, caps, ledger); spawns `kpass` with an
                 argv array (no shell)
  x402direct.js  the testnet rail: signs x402 exact payments, Kite testnet pieUSD only, capped
  txhash.js      TX_HASH: the only accepted hash shape
  identity.js    signed feeds, Kite DID pins, Kite agent directory lookup
  publisher.js   the publisher key that signs records.json
  resolve.js     human resolution of a pending payment
  store.js       JSON file at data/store.json: receipts, blocklist, idempotency index, spending
                 ledgers (x402-direct, Passport); atomic write (tmp file + rename)
  buy.js         buy(url, { requestId, deps }) — the payment order from SPEC.md
  config.js      loads sellers.json, asserts distinct origins
  tare.js        production wiring (real SERV, graphs from env, real kpass + guard, file store,
                 raw kpass log)
  state.js       the state shape the web app reads (live or published)
  records.js     seller records (held / in good standing + evidence) and "Verified by Tare" badges
  feeds.js       opt-in trusted feeds (TARE_FEEDS): validate, check an origin before payment
  server.js      local console server: static web/ + guarded /api/state, /api/buy (127.0.0.1 only)
web/             static site + app, deployable as-is (Vercel root = web/)
  index.html     landing · app/{index,receipt,sellers}.html · docs/index.html · 404.html
  assets/        styles.css, layout.js (nav/footer), render.js (pure, escaped), console.js, icons.js
  data/state.json  published run (read-only mode); written by scripts/publish.mjs
  records.json   published seller-records feed (opt-in for other agents)
  badges/        "Verified by Tare" SVG badges, verified sellers only
  check.html     "Check a seller" page (assets/records-view.js, pure + escaped)
  vercel.json    clean URLs + security headers
  server.js      local UI: GET / (receipts page), POST /buy?seller=a|b
scripts/
  serv_check.mjs Step 0 SERV smoke test
  kite_check.md  Step 0 Kite commands for the human
  buy.mjs        CLI: node scripts/buy.mjs <a|b|url> [--request-id X] [--expect-count N];
                 raw kpass → data/kpass_raw.log
  unblock.mjs    human override for one origin
  serve.mjs      npm run app → live console on 127.0.0.1:4020
  publish.mjs    store → web/data/state.json (refuses malformed hashes / pending receipts)
  serv_eval.mjs  live SERV accuracy + injection-safety eval (--graph: through the read graph,
                 no fallback; --save → graphs/eval/)
  graph_check.mjs   every configured graph live vs Tare's code, no payment; run ids, ms, tokens
  graph_schemas.mjs writes graphs/*.schema.json from src/graph.js
  explain.mjs    re-run the dispute explanation for a receipt
  resolve.mjs    list / resolve pending payments
  identity.mjs   publisher key, optional Kite DID link
  real_probe.mjs what real x402 sellers promise (no payment)
  x402_wallet.mjs   the testnet-only key for the direct rail (never printed)
  reset.mjs      wipes data/store.json for a clean demo take
  seller_probe.mjs  no-payment 402 check: testnet pieUSD 0.001, distinct origins
graphs/          the three graph specs (*.prompt.md), input/output schemas, README (ids, nodes,
                 measurements), eval/ (saved eval runs)
sellers/
  generate.mjs   deterministic payload generator → sellers/data/a.json, b.json
  data/          committed payloads (the upstream for each seller)
  wrapper/       unchanged Kite x402 Express template (Apache-2.0, commit 893a275)
  README.md      how to deploy each origin from the Kite template
test/
  *.test.js      node:test, SERV and kpass injected as fakes
sellers.json     { "a": "https://…/v1/a.json", "b": "https://…/v1/b.json" }
```

Dependencies are kept tiny: `openai` (SDK, pointed at SERV) and Node 22 built-ins
(`node:test`, `node:http`, `node:crypto`, `node:child_process`). No framework for the UI.

## Dependency injection

`createBuyer(deps)` takes `deps = { store, kpass, extract, promptSha256, now, newId }` plus optional
`paymentRail, feedCheck, readAdvertisement, readApiSchema, checkOffer, findIdentity, explain,
verifyGraph` (each absent in a test that does not need it) and returns
`buy(url, { requestId })`. Buys are chained on one promise queue, so they run strictly one at a time. Production wires the real modules; tests
pass fakes that record calls. This is how tests prove "kpass not called" without network.

## Data model (`data/store.json`)

```json
{
  "receipts": [{
    "id": "rcpt_…",
    "request_id": "…",
    "idempotency_key": "https://seller-a.example|…",
    "url": "https://seller-a.example/v1/a.json",
    "origin": "https://seller-a.example",
    "status": "dispute",
    "tx_hash": "0x… (from PAYMENT-RESPONSE only) | null",
    "body_sha256": "…",
    "prompt_sha256": "…",
    "claims": { "claimed_count": 1240, "unique": true, "fields": ["id","ts"], "no_nulls": true },
    "count": 1240,
    "unique_count": 860,
    "failed": ["count", "unique", "no_nulls"],
    "payment_rail": "x402-direct",
    "payment_network": "eip155:2368 | eip155:8453 | null",
    "advertised": "…", "advertised_claims": { … },
    "schema_claims": { "fields": ["…"] }, "requested_claims": { "claimed_count": 3 },
    "graph_runs": [{ "graph": "tare-verify-delivery", "graph_id": "gr_…", "run_id": "…",
                     "path": "explain", "ms": 4982, "tokens": { "input": 8307, "output": 646 } }],
    "graph_check": { "agrees": true, "…": "…" }, "offer_check": { "pay": true, "agrees": true },
    "explanation": "…",
    "error": null,
    "created_at": "2026-11-…"
  }],
  "blocklist": { "https://seller-a.example": { "receipt_id": "rcpt_…", "reason": "dispute", "at": "…" } },
  "idempotency": { "https://seller-a.example|…": "rcpt_…" },
  "kpass_calls": 1,
  "passport_sessions": { "mainnet|agent_session_…": "10000" },
  "passport_spent_units": "10000"
}
```

`passport_sessions` is the spending ledger per Passport session (the guard's total cap applies to
it); `passport_spent_units` is the lifetime mainnet total, kept for the record. Both survive
`reset.mjs`. A buy holds `data/store.json.lock` (`src/lock.js`, exclusive create with the owner's pid;
a lock whose process is gone is taken over), so two processes never read the same totals and both
pay. The whole store is rewritten (temp file + rename) on each update: a few KB per receipt, fine for
the hundreds of buys an operator makes; past ~10,000 receipts it should move to an append-only log.

`data/` is gitignored.

## Sellers (hosting)

The Kite template (`templates/typescript-express`, Express 5 + `@x402/express`) proxies every paid
`/v1/<path>` to `UPSTREAM_URL/<path>` and settles only when the upstream returns < 400. `/healthz`
is free. So each seller is:

- one deploy of the unchanged template (vendored in `sellers/wrapper/`) on its own host (two Render services ⇒ two origins),
- `UPSTREAM_URL=https://raw.githubusercontent.com` (bare host — the template drops any path in it),
- the payload file path in the buyer URL, pinned to commit `2303e9e8a14d7801369977668f6067fb5b49ef17`.

Buyer URLs: `https://<seller-a-host>/v1/Ritapossible/tare/2303e9e8a14d7801369977668f6067fb5b49ef17/sellers/data/a.json` (and `b.json` on the B host).
`scripts/seller_probe.mjs` checks each seller's 402 is testnet pieUSD 0.001 before any payment.
`config.js` refuses to start if the two origins are equal.

## Failure modes

| Failure | Result | Paid? | Blocked? |
|---|---|---|---|
| Repeat idempotency key (checked first) | stored receipt, `replayed` | no (again) | unchanged |
| Origin blocklisted | `refused` | no | already |
| Unresolved `pending` for origin | `refused` | no | no |
| Passport guard refuses the offer | `failed` | no | no |
| kpass error / non-200 | `failed` | no | no |
| 200, no PAYMENT-RESPONSE | `paid_unverified` | unknown, no hash shown | no |
| SERV invalid twice / API error | `paid_unchecked` | yes (real hash) | no |
| A graph fails or disagrees | unchanged (direct SERV fallback, or a note) | – | – |
| Body not JSON / rows not array | `dispute` (`shape`) | yes | yes |
| Any claim fails | `dispute` | yes | yes |
| No count claim, nothing failed | `unverifiable` | yes | yes (human may unblock) |
| All claims pass | `clean` | yes | no |

## Step 0 questions (resolved 10 Nov; details in MEMORY.md)

1. ~~kpass output format~~ Seen live on 6 Dec (kpass 6.13.13, `--output json`): `{status: "success",
   payment: {transaction_hash, amount, status_code}, x402: {response_body | response_body_base64 |
   parsed_response_body}}`. A body kpass already parsed is re-serialised, and the receipt says so.
2. ~~PAYMENT-RESPONSE encoding~~ Base64 JSON with `transaction` (seen on the x402-direct rail).
   A bare hash is also accepted.
3. ~~SERV output cap~~ `max_completion_tokens`; 120 gave `finish_reason: "length"`, so the cap is 400
   with a strict JSON schema.
