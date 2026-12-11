# More mainnet buys through Kite Passport (prepared 11 Dec 2026)

Goal: a few more real purchases, each checked by all three graphs (offer before payment, read, verify
v3 after), so Tare's proof is not one buy. Every payment needs the owner's passkey; nothing here
automates it (CLAUDE.md rule 6). Limits stay inside rule 7: Kite catalog hosts only, at most $0.02 per
call and $0.30 per session.

**Plan: three buys from the catalog seller already checked on 6 Dec, with different orders, $0.03 in
all.** Each order states how many days it asks for, so Tare checks the delivery against the seller's
API schema (8 required fields per record) and the order (N records).

| # | Request | Expect |
|---|---|---|
| 1 | `https://weather.hugen.tokyo/weather/forecast?city=Lagos&days=1` | 1 record |
| 2 | `https://weather.hugen.tokyo/weather/forecast?city=London&days=5` | 5 records |
| 3 | `https://weather.hugen.tokyo/weather/forecast?city=Tokyo&days=7` | 7 records |

A second catalog seller can be added after a catalog search once `kpass` is installed (step 1). It is
paid only if its offer passes the guard: native USDC, at most $0.02 a call.

## Steps

Claude can run every command here in the cloud session. Only the owner approves: the `kpass` sign-in
and the spending session, each with a link opened on the owner's own device.

```
# 0. Once per fresh machine: bring back the receipts and holds from the published site
node scripts/restore_store.mjs

# 1. Kite Passport CLI, live mode
curl -fsSL https://cli.gokite.ai/install.sh | bash
kpass login                                  # owner signs in (link)
kpass sandbox off                            # the catalog settles on Base
kpass agent:register --type claude --output json

# 2. A separate session for these three buys: $0.02 a call, $0.05 in all, 2 hours
kpass session create --separate --preview --price 0.01 --output json \
  --delegation '{"task":{"summary":"Tare: buy three forecasts and verify each"},"payment_policy":{"max_amount_per_tx":"0.02","max_total_amount":"0.05","ttl_seconds":7200}}'
# run the preview's on_yes_command; the owner opens the approval link and approves with a passkey

# 3. Graphs on, verify v3, mainnet guard profile
export TARE_KPASS_NETWORK=mainnet TARE_KPASS_SESSION=<session id from step 2>
export TARE_GRAPH_READ=gr_52b765a72a3180bf TARE_GRAPH_VERIFY=gr_91fd8a79f7accf97 \
       TARE_GRAPH_VERIFY_VERSION=3 TARE_GRAPH_OFFER=gr_591104f7d6af9324

# 4. The buys
node scripts/buy.mjs 'https://weather.hugen.tokyo/weather/forecast?city=Lagos&days=1'  --expect-count 1
node scripts/buy.mjs 'https://weather.hugen.tokyo/weather/forecast?city=London&days=5' --expect-count 5
node scripts/buy.mjs 'https://weather.hugen.tokyo/weather/forecast?city=Tokyo&days=7'  --expect-count 7

# 5. Check each settlement hash on Base before publishing (basescan or mainnet.base.org)

# 6. Publish to the site (see "Publisher key" first), then commit web/
node scripts/publish.mjs
```

## Publisher key: a decision for the owner

`web/records.json` is signed by the publisher key `0x9C81aD8f2B0e3Ff97604F4a3CFCbd6771Df89485`. That
private key lived only in the old cloud container (`data/publisher.key`, never committed), so it is
gone. Before step 6, either:

- **New key.** `node scripts/identity.mjs` creates one, and `records.json` is signed by a new address.
  An agent that pinned the old signer would reject the new feed until it updates its pin. The README
  and the site name the new signer and say why it changed. Recommended: nobody is known to pin it yet.
- **Old key, if the owner kept a copy.** Put it back at `data/publisher.key` (never commit it).

## What each buy shows

- `tare-check-offer` runs before any money moves, and its answer is compared with the payment guard.
- The seller's own words, its API schema and the order become promises; code counts what arrived.
- `tare-verify-delivery` v3 cross-checks every promise; a clean delivery never reaches a model.
- The receipt carries the settlement hash and every graph run (id, branch, time, tokens).

What it will not show: that the seller is honest in general. Each verdict covers one delivery.
