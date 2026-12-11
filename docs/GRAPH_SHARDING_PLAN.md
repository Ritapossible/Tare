# Tare on SERV Graph Sharding (Hackathon 02 Expansion Round)

> **Status: done, and changed from this plan.** This is the first plan (1 Dec), written before the
> console was available. What was built is in [`graphs/README.md`](../graphs/README.md): three graphs
> (`tare-check-offer`, `tare-read-claims`, `tare-verify-delivery` v3), 21 nodes. Differences from the
> plan: payment, measuring the rows and every decision stay in Tare's code (rows never go to a graph);
> DECISION nodes only route on values code computed; the third graph checks the 402 offer before
> payment instead of recording. The owner lifted rule 8 for `src/graph.js` on 5 Dec.

Source: https://www.openserv.ai/hackathon-2-expansion-round (published 1 Dec 2026).

## What the round asks

- Same Hackathon 02 project, now run through **Graph Sharding** (beta, in https://console.openserv.ai).
- Split the workflow into **SCRIPT** (code), **DECISION** (JEV) and **AGENT** (LLM) nodes, and pick a
  model for every step.
- Post on X showing **the console and the graph submission**, explaining how Graph Sharding was used,
  then send the form.
- Judged on: Graph Sharding running the build's **main operations** (bonus for **more than one graph**);
  how well the workflow is split (code where possible, the right model per step); how clearly the X
  post explains it.
- Prizes: $1,000 in $SERV, top 10 builds, $100 each. Eligibility: Hackathon 02 submitters.
- Not on the page: deadline, form link. Not in the public docs: graph schema, node runtime, API.
  The docs still list Graph Sharding as "coming next"; `GET /v1/models` (1 Dec check: 39 models)
  lists no graph models. Everything below the line "Needs from the console" depends on the beta.

## Tare as graphs

Tare already splits work the way the round wants: code counts and decides, the model only reads.
Proposed: three graphs, so "more than one graph" is natural, not forced.

### Graph 1: Read the promise (before payment)
| Node | Type | Model | Does |
|---|---|---|---|
| fetch_ad | SCRIPT | – | unpaid GET, decode PAYMENT-REQUIRED, take `resource.description` |
| read_ad | AGENT | small/fast (e.g. `serv-nano`) | the advertisement → typed claims (strict schema) |
| ground_ad | SCRIPT | – | drop claims the text does not state (existing `ground()`) |
| checkable | DECISION | – | does the ad promise anything countable? (route: pay / warn first) |

### Graph 2: Verify the delivery (after payment)
| Node | Type | Model | Does |
|---|---|---|---|
| read_note | AGENT | small/fast | the delivery note → typed claims |
| read_window | AGENT | small/fast, only if time words | → `max_age_hours` |
| ground_note | SCRIPT | – | drop ungrounded claims |
| measure | SCRIPT | – | count rows, unique ids, fields, empty values, ages (`details()`) |
| check | SCRIPT | – | every claim vs the measurements (`check()`) |
| verdict | DECISION | – | dispute / unverifiable / clean, from the failed checks |

### Graph 3: Record and explain
| Node | Type | Model | Does |
|---|---|---|---|
| hold | DECISION | – | verdict dispute or unverifiable → hold the seller |
| explain | AGENT | a stronger writer (e.g. `serv-standard`) | plain-English explanation from measured facts |
| verify_explanation | SCRIPT | – | every number in it must be in the evidence (`checkExplanation()`) |
| record | SCRIPT | – | receipt + signed seller record |

Payment stays in Tare's own code (it needs the wallet key and the caps): Graph 1 runs before it,
Graphs 2 and 3 after it.

## Rules to keep (Tare's design) and what to check in the beta

1. **DECISION nodes must be deterministic.** If JEV evaluates expressions, the verdict and hold can be
   DECISION nodes. If JEV is a model (the catalog once listed a `jev-latest` chat model), the verdict
   stays a SCRIPT node and DECISION nodes only route; a model never decides.
2. **The rows never reach a model.** If SCRIPT nodes run on OpenServ's servers, the rows travel to
   OpenServ (not to a model). That needs the owner's decision; otherwise `measure`/`check` stay local and
   their results enter the graph as facts.
3. Seller text stays wrapped as untrusted data in every AGENT node.

## Needs from the console (owner)

- Screenshots or docs of the Graph Sharding builder: how a graph is defined, node types and settings,
  what JEV is, how SCRIPT nodes run (language, where), how a graph is called (API or console only),
  how graphs connect.
- The submission form link and deadline.
- Owner's OK to lift project rule 8 ("no `gr_` / graph-sharding API calls"), which the round requires.
