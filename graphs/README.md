# Tare on SERV Graph Sharding

Tare runs its two main operations, reading the seller's promise and verifying the delivery, as two
SERV graphs built in [console.openserv.ai](https://console.openserv.ai). Code runs every step it can
for $0; a model runs only where text has to be read or written; and a DECISION node only routes, on a
field code computed.

| # | Graph | Env var | Runs | Nodes (SCRIPT / DECISION / AGENT) |
|---|---|---|---|---|
| 1 | `tare-read-claims` (`gr_52b765a72a3180bf`) | `TARE_GRAPH_READ` | twice per buy: the 402 advertisement (before payment), the delivery note (after) | 6 (2 / 2 / 2) |
| 2 | `tare-verify-delivery` (`gr_1ccd8c966328cdd5`) | `TARE_GRAPH_VERIFY` | once per buy, after payment | 5 (3 / 1 / 1) |

Spec files: [`tare-read-claims.prompt.md`](tare-read-claims.prompt.md),
[`tare-read-claims.input.schema.json`](tare-read-claims.input.schema.json),
[`tare-read-claims.output.schema.json`](tare-read-claims.output.schema.json),
[`tare-verify-delivery.prompt.md`](tare-verify-delivery.prompt.md),
[`tare-verify-delivery.input.schema.json`](tare-verify-delivery.input.schema.json),
[`tare-verify-delivery.output.schema.json`](tare-verify-delivery.output.schema.json).
The schema files are written from `src/graph.js` by `node scripts/graph_schemas.mjs`.

## The split

**Graph 1, `tare-read-claims`** (input: the seller's text wrapped in `<prose>`; never the rows)

| Node | Type | Model | Why this type |
|---|---|---|---|
| `prepare_text` | SCRIPT | none ($0) | strip tags, cap length, detect time words: pure string work |
| `has_text` | DECISION | JEV | route: empty text skips both models |
| `read_claims` | AGENT | GPT-5.4 Mini, reasoning low | reading prose into 4 typed claims needs a model; Mini is what Tare's eval was measured on |
| `needs_window` | DECISION | JEV | route on `has_time_words` (computed by code): no time words, no second model call |
| `read_window` | AGENT | GPT-6-Luna | one integer (`max_age_hours`): the cheapest model is enough |
| `validate_claims` | SCRIPT | none ($0) | the parse rule and grounding: code drops any claim the text does not state |

**Graph 2, `tare-verify-delivery`** (input: the claims and the numbers code measured; never the rows, never the seller's text)

| Node | Type | Model | Why this type |
|---|---|---|---|
| `check_promises` | SCRIPT | none ($0) | every promise vs every measurement, and the verdict: arithmetic, so code |
| `route_verdict` | DECISION | JEV | route on the code's verdict: a clean delivery skips the model |
| `explain` | AGENT | GPT-5.4 Nano, reasoning medium | the only free-text writing (60 words, every number checked by code); a 16K-output model keeps the pre-run credit hold small |
| `check_explanation` | SCRIPT | none ($0) | every number must be in the evidence, no guessing at intent, 600 characters max |
| `assemble` | SCRIPT | none ($0) | the output schema |

## What stays in Tare's code (and why)

- **Payment.** It needs the wallet key and the spending caps. Graph 1 runs before it, Graph 2 after.
- **Measuring the rows.** The rows never leave Tare; Graph 2 gets counts only (`rows`, `unique_ids`,
  `rows_missing_field`, ...).
- **The verdict and the hold.** `check()` decides first. Graph 2 runs the same rules on the same
  numbers; its verdict is compared and written on the receipt (`graph_check.agrees`), never applied.
- **A second check of every answer.** Graph 1's claims go through the parse rule and `ground()` again
  (code can only drop a claim). Graph 2's explanation is kept only if `checkExplanation()` accepts it
  against the receipt's own facts.
- **Fallback.** No graph id, or a failed run: Tare reads directly with SERV as before, and says so on
  the receipt.

## Set it up (once, in the console)

For each graph:

1. Open console.openserv.ai and create a new graph. Name it exactly `tare-read-claims` (then
   `tare-verify-delivery`).
2. Paste the whole `*.prompt.md` file as the graph's description/prompt.
3. Set the custom input schema to `*.input.schema.json` and the custom output schema to
   `*.output.schema.json`.
4. Generate the graph. Check that the nodes match the tables above (same names, same types). If a
   step came out as the wrong type, regenerate or edit that node.
5. Pick each AGENT node's model as in the tables. Leave DECISION nodes on JEV. The Agent model chosen in
   the New graph window is the graph's default and sets the credit SERV holds before each run; Regenerate
   keeps it. A 128K-output model there (e.g. GPT-6.2 Sol) made SERV hold about $20 per run.
6. Copy the graph id (`gr_...`).

Then set the ids where Tare runs (`.env` locally, and the Render service's environment):

```
TARE_GRAPH_READ=gr_...
TARE_GRAPH_VERIFY=gr_...
```

Check both graphs without paying anything:

```
node scripts/graph_check.mjs
```

It reads both demo sellers' notes through Graph 1, verifies both through Graph 2 against Tare's own
`check()`, and prints every run id (find them in the graph's Runs panel). Expected: seller A
`dispute [count, unique, no_nulls]` with an accepted explanation, seller B `clean`, and every line `PASS`.

`TARE_GRAPHS=0` turns both graphs off.
