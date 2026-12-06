# Runbook

Two runbooks: the Expansion Round one (graphs and Kite Passport on Base, 6 Dec) first, then the
original Kite-track live day (10 Nov), kept as it was run.

## Expansion Round — graphs and Passport (6 Dec)

Run on your own laptop. Nothing here invents a hash or a run id.

```
git pull && npm ci && npm test                     # expect: fail 0
export TARE_GRAPH_OFFER=gr_d2da5f149112a66d
export TARE_GRAPH_READ=gr_52b765a72a3180bf
export TARE_GRAPH_VERIFY=gr_91fd8a79f7accf97
export TARE_GRAPH_VERIFY_VERSION=3
node scripts/graph_check.mjs                       # GATE: every line PASS, no payment
node scripts/serv_eval.mjs --graph --save          # optional: 15 runs, saved to graphs/eval/
```

A graph saved minutes ago can answer 404 "Graph not found" for a few minutes; wait and rerun.

Kite Passport on Base (real USDC; you approve with your passkey, Tare never does):

```
kpass sandbox off
export TARE_KPASS_NETWORK=mainnet                  # required; unset refuses every Passport payment
kpass agent:register --type claude                 # once
kpass session create --separate --preview --price 0.01 --delegation \
  '{"task":{"summary":"tare paid data check"},"payment_policy":{"max_amount_per_tx":"0.02","max_total_amount":"0.15","ttl_seconds":7200}}'
# run it again without --preview, open the approval link, approve with your passkey
kpass session status --request-id <id> --wait
export TARE_PAYMENT_RAIL=kpass TARE_KPASS_SESSION=<agent_session_id>
node scripts/buy.mjs "https://weather.hugen.tokyo/weather/forecast?city=Tokyo&days=3" --expect-count 3
node scripts/publish.mjs
```

Tare's guard refuses before kpass runs if the seller's offer is not USDC on Base, is above $0.02, or
would take Tare's lifetime Passport spend above $0.15. Check the hash on basescan before publishing.

---

# Runbook — Tue 10 Nov (live day)

Run on your own laptop, top to bottom. Each step says what to paste back. **Stop at any step marked
GATE if it fails** and paste the output instead of continuing.

Nothing here invents a hash. If a command does not print a transaction hash, write "no hash returned".

## 0. Get the code (2 min)

```
git clone https://github.com/Ritapossible/tare && cd tare
# or, if already cloned:  git pull
npm ci
cp .env.example .env        # paste your SERV_API_KEY into .env
npm test                    # expect: fail 0
```

## 1. SERV smoke test — GATE (2 min)

```
node scripts/serv_check.mjs
```

- If it fails with a 400 that mentions `max_completion_tokens`, run
  `SERV_CAP_PARAM=max_tokens node scripts/serv_check.mjs --cap-param=max_tokens`
  and use `SERV_CAP_PARAM=max_tokens` in front of every later command.
- If `finish_reason` is `length` and content is empty, stop and paste.

**Paste back:** the whole output.

## 2. SERV eval (3 min, ~12 calls, cents of credit)

```
node scripts/serv_eval.mjs
```

**Paste back:** the whole output. This becomes a real number in the write-up.

## 3. Kite Passport setup (10 min)

Install (macOS/Linux; needs `jq`):

```
curl -fsSL https://cli.gokite.ai/install.sh | bash
# Windows PowerShell: irm https://cli.gokite.ai/install.ps1 | iex
```

Log in first (Kite emails you a link to create your passkey and a code):

```
kpass login init --email <your email>
kpass login verify --login-id <id from init> --code <code from the email>
```

Then:

```
kpass --version
kpass sandbox on
export TARE_KPASS_NETWORK=kite-testnet
kpass wallet address
kpass faucet drop --recipient <address from above> --token pieUSD
# kpass 6.13.1: the production faucet is disabled. What worked on 10 Nov: a separate account on the
# dev backend, then: kpass faucet drop --recipient <prod wallet> --token pieUSD --base-url https://passport.dev.gokite.ai
# (run with a separate HOME so the prod login is not overwritten). Check with balanceOf on rpc-testnet.gokite.ai.
kpass agent register --type service-tester
kpass session create --separate --task-summary "tare receipt check" \
  --max-amount-per-tx 0.05 --max-total-amount 1 --assets pieUSD --ttl 1h --no-browser
# open the printed approval URL and approve with your passkey (a phone works)
kpass session execute --help
```

You approve the passkey yourself. **Paste back:** every output, especially `execute --help`
(we need to know if it has a `--json` or "show headers" flag).

## 4. Deploy the two sellers (20–30 min)

Follow `sellers/README.md` exactly: two Render web services, root directory `sellers/wrapper`,
`KITE_NETWORK=testnet`. Then put both buyer URLs in `sellers.json`:

```json
{
  "a": "https://<seller-a-host>/v1/Ritapossible/tare/2303e9e8a14d7801369977668f6067fb5b49ef17/sellers/data/a.json",
  "b": "https://<seller-b-host>/v1/Ritapossible/tare/2303e9e8a14d7801369977668f6067fb5b49ef17/sellers/data/b.json"
}
```

## 5. Probe the sellers — GATE (1 min, no money moves)

```
node scripts/seller_probe.mjs "$(node -p 'require("./sellers.json").a')" "$(node -p 'require("./sellers.json").b')"
npm test   # the sellers.json test now runs instead of skipping
```

Both sellers must print `RESULT : ok — testnet pieUSD, 0.001 per call`.
**Paste back:** the output and the two URLs.

## 6. First real payment, by hand — GATE (2 min)

```
kpass session execute --method GET --url "$(node -p 'require("./sellers.json").b')" --idempotency-key tare-manual-1 --output json > kpass_b_stdout.txt
# 10 Nov: Kite answered payment_target_forbidden / host_not_in_executable_catalog (sellers not in its
# catalog). The run then used TARE_PAYMENT_RAIL=x402-direct (README, "Payment rail").
cat kpass_b_stdout.txt
```

(stdout goes to the file; any prompt still shows on screen.) If `execute --help` showed a `--json`
or headers flag, run it a second time with that flag and save that output too.

**Paste back:** the full contents of `kpass_b_stdout.txt` (trim the rows if long, keep every header
line). Put the settlement hash in `README.md` under "Testnet settlement hash from seller B".

## 7. Stop here and send everything

`src/kpass.js` currently has a **provisional** parser. After step 6 it gets rewritten against the
real output, and only then do we run Tare end to end:

```
node scripts/reset.mjs
node scripts/buy.mjs a     # expect: dispute, real hash, blocked
node scripts/buy.mjs a     # expect: refused, not paid, kpass calls unchanged
node scripts/buy.mjs b     # expect: clean, real hash
```

If you want to try it before the parser update anyway: it cannot fake a hash. The worst case is
`paid_unverified` (it paid 0.001 testnet pieUSD but could not read the hash), and the raw output is
saved to `data/kpass_raw.log`. Paste that file too.

## Before any demo or recording

```
curl https://<seller-a-host>/healthz ; curl https://<seller-b-host>/healthz   # wake Render
node scripts/reset.mjs
```
