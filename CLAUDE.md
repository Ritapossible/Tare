# Tare — instructions for coding agents

Read `SPEC.md` (behaviour), `ARCHITECTURE.md` (structure), `PLAN.md` (what's next) and
`MEMORY.md` (decisions + status) before changing anything. When you make a decision or learn a
fact by running something, add it to `MEMORY.md`. When you finish a plan item, tick it in `PLAN.md`.

## Non-negotiable rules

1. **SERV never decides.** It only returns claims: the four from the main prompt (`claimed_count`,
   `unique`, `fields`, `no_nulls`) and, from a separate time-gated prompt, `max_age_hours`. Never ask
   the model for allow/dispute, never read any other field. Code may drop an ungrounded claim, never add one.
   After a verdict is final, a third prompt may write a **display-only** explanation of a dispute from
   code-measured facts (no seller text, no rows); code rejects it unless every number in it is in the
   evidence. It never changes a verdict, a hold or a record's status.
2. **The rows never go to SERV.** Only the seller's own text (delivery prose or 402 description), wrapped in `<prose>` tags.
3. **Never invent a transaction hash.** Not in code, tests fixtures shown in the UI, README, docs or
   video. Test fixtures use obviously fake values like `0xTEST…` and never reach the live store.
   If `PAYMENT-RESPONSE` is missing, the hash is `null`.
4. **Blocklist key = seller origin** (`new URL(url).origin`), never a model-returned name.
5. **A blocklisted origin never reaches `kpass`.**
6. **Never automate the passkey approval.**
7. **Testnet by default.** Mainnet only through Kite Passport sessions the owner approves with a passkey,
   only to hosts in Kite's catalog, at most $0.02 per call and $0.30 per session (owner's decision,
   6 Dec 2026). Never a private key holding mainnet funds in this repo or container, never a live card.
8. No graph drawing, no chart. SERV Graph Sharding (`gr_` ids) is called only through `src/graph.js`
   (Expansion Round, owner's decision, 5 Dec 2026): graphs read and cross-check, Tare's code decides, and
   the rows never go to a graph. Graph specs live in `graphs/`.
9. Shared seller records are in scope **only after the live-run gate in `PLAN.md` passes**, and only
   as opt-in feeds the operator chooses to trust. Never a global blacklist. Scope guard is in `PLAN.md`.
10. Do not include any AI model identifier in commits, code comments or docs other than SERV models:
    the model id `gpt-5.4-mini-serv-multipath` and the SERV catalog models chosen for graph nodes
    (listed in `graphs/README.md`).

## Conventions

- Node 22, ESM (`"type": "module"`), no TypeScript in the buyer.
- Tests: `npm test` (`node --test`). SERV and kpass are injected fakes; tests never hit the network.
- `kpass` is spawned with an argv array, never through a shell.
- `.env` holds `SERV_API_KEY` only and is gitignored. `/data/` (the root store dir only) is gitignored; `sellers/data/` is committed.
- Keep dependencies minimal (`openai` only, unless MEMORY.md records why another is needed).
- `web/` is static vanilla HTML/CSS/ES modules: no framework, no build, no npm deps. Everything a seller
  or the model wrote goes through `esc()` in `web/assets/render.js`. No charts.
- Only `scripts/publish.mjs` writes `web/data/state.json`, never by hand.
