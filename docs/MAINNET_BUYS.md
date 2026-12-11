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

# 6. Publish to the site (signed by the publisher key below), then commit web/
node scripts/publish.mjs
```

## Publisher key

Decided 11 Dec 2026: the key that signed `web/records.json` (`0x9C81aD8f2B0e3Ff97604F4a3CFCbd6771Df89485`) lived only in an old cloud
container and is lost, so a new one was created: `0xC0982A3115D80AcFC30E17544478F544204b6091`. The site and the README name it and
say why it changed. The new key is in `data/publisher.key` on this machine only (gitignored, never
committed or printed). If the machine is replaced, it is lost too: keep a copy somewhere safe.

## What each buy shows

- `tare-check-offer` runs before any money moves, and its answer is compared with the payment guard.
- The seller's own words, its API schema and the order become promises; code counts what arrived.
- `tare-verify-delivery` v3 cross-checks every promise; a clean delivery never reaches a model.
- The receipt carries the settlement hash and every graph run (id, branch, time, tokens).

What it will not show: that the seller is honest in general. Each verdict covers one delivery.

## Result (11 Dec 2026)

Session `agent_session_01a26703-ad2d-77cc-a01a-6df67951015f`, approved by the owner with a passkey
($0.02 per call, $0.05 total). All three buys clean; the offer graph agreed with the guard and the
verify graph with code each time. Spent $0.03.

| Order | Ordered | Arrived | Verdict | Settlement on Base | Receipt |
|---|---|---|---|---|---|
| Lagos, 1 day | 1 | 1 | clean | [`0x8d725f3c…`](https://basescan.org/tx/0x8d725f3ca3dd7592ed348ab0c3f89510538a848f68c4958ad09b51839a76f476) (block 69,171,329) | `rcpt_faeeb670-32a5-42b9-843c-c9ff5143495b` |
| London, 5 days | 5 | 5 | clean | [`0xa67064c7…`](https://basescan.org/tx/0xa67064c7a1cb3d9362c64ba6771812830576c0aeaccd3a1681ff78d606742db7) (block 69,171,778) | `rcpt_c94247dc-6fb8-4bf8-be37-dd89bd5ed6cf` |
| Tokyo, 7 days | 7 | 7 | clean | [`0x0fdf468a…`](https://basescan.org/tx/0x0fdf468ab17e935ed56f160b74c8a9f320cbca45aa216824a736dceec0c2f80c) (block 69,171,891) | `rcpt_9fb07c22-89b8-4ec4-a7eb-e9ef0735a55d` |
