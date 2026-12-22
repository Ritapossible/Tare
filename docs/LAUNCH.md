# Launch drafts

## Builder Rewards X post (Kite × SERV, 22 Dec 2026; tags @GoKiteAI and @openservai)

Live: https://x.com/RitaCryptoTips/status/2135269206153150682

Attach `docs/screenshots/x-post-receipt.png` first, then `docs/screenshots/x-post-graph.png` (the SERV Graph screenshot the rules require).

> Tare update for the Kite × SERV Builder Rewards
>
> Tare used to need you to name the seller. Now it finds the best one in Kite's catalog, pays it, and still verifies every delivery.
>
> I asked for a 3-day London forecast. Tare searched @GoKiteAI's paid-service catalog, read 14 sellers' x402 prices without paying, and its code skipped 13: they needed a city or place name, didn't take coordinates or days, or were untested.
>
> One passed every check. Tare paid it $0.01 USDC on Base through a Kite Passport session I approved with my passkey. The delivery was verified clean: 3 days, every promised field.
>
> Payment: basescan.org/tx/0x8314363045dc47798efcaf863c0c956ee7d8b0250f55193c2f7b9162f0b21323
>
> .@openservai SERV graphs checked the offer, read the seller's claims and verified the delivery. All three agreed with Tare's code.
>
> They never choose; code ranks, cheapest first, then the best record.
>
> Stack: Node 22, Kite Passport + catalog, SERV Graph Sharding (3 graphs), x402 on Base.
>
> Repo: github.com/Ritapossible/Tare

## Expansion Round X thread (Graph Sharding; tags @openservai)

Rules (openserv.ai/hackathon-2-expansion-round, read 8 Dec 2026): eligible = Hackathon 02 submitters;
"Your post must show the console and your graph submission"; then send the form (not linked on the page).

Never attach the console's graph list: it still shows the retired graphs.

**Long post (use this; X Premium long post, 11 Dec).** Attach the video `video/graphs/tare-graph-sharding.mp4`.

> Tare now runs on @openservai Graph Sharding.
>
> AI agents can pay for data on their own over x402. Nobody checks what they actually got. Tare does: it reads what the seller promised, counts what arrived, and stops paying sellers who come up short.
>
> Every step of that purchase now runs as a SERV graph. 3 graphs, 21 nodes: code where the answer is fixed, a decision node to route, and a model only where language has to be read or written.
>
> The rule: graphs read and cross-check. Tare's code decides.
>
> 1/ tare-check-offer · 5 nodes · no model at all
> Before any money moves, code checks every payment option in the seller's 402: native USDC, exact scheme, at most $0.02 a call, within the session budget. It also checks the seller's own contract: does its published example carry the fields its schema requires, does the order match the request. SERV ran 8 script tests on the node; all 8 passed. About 0.5 s a run.
>
> 2/ tare-read-claims · 8 nodes
> GPT-5.4 Mini reads the seller's own words into typed claims: how many records, unique or not, which fields, no nulls. The text is treated as untrusted and cleaned in code first. A cheaper model, GPT-6-Luna, runs only when code finds time words ("last 24 hours"). Empty text skips the model. Code then drops any claim the text does not state.
>
> 3/ tare-verify-delivery · 8 nodes · numbers only
> The delivered rows never leave Tare. Code checks every promise against what arrived: the seller's delivery note, its 402 ad, its API schema and the buyer's order. A clean delivery never reaches a model: about 0.5 s. A dispute gets a plain-English explanation from GPT-5.4 Nano; code checks every number in it, with one retry if it is rejected.
>
> Proof
> • 4 real buys on Base via @GoKiteAI Passport, each in a session approved with a passkey. The last 3 ran all 3 graphs: offer checked, promise read, delivery verified. All clean, every graph run on the receipt.
> • Live check of all 3 graphs, no payment: 9/9 agree with Tare's code.
> • Read graph, three runs, no fallback: 9/9 on honest seller texts and 6/6 on prompt-injection attempts every time.
> • 24 real sellers' own descriptions, answers committed before the run: 24/24 each run (21/24 on the strictest reading), 0 invented promises.
> • Failure paths run live, 7/7 handled as designed: a missing graph, the wrong input, a timeout. Tare falls back safely and its own code still decides.
>
> Latest settlement: https://basescan.org/tx/0x0fdf468ab17e935ed56f160b74c8a9f320cbca45aa216824a736dceec0c2f80c
>
> Try it: https://tare-agent.vercel.app
> Code, graph specs and every run id: https://github.com/Ritapossible/Tare
>
> @openservai @GoKiteAI

The short single post and the thread below are kept for reference.

**Short single post (11 Dec).** Attach the video `video/graphs/tare-graph-sharding.mp4` (it shows the console canvases, so it meets the "show the console and your graph submission" rule; X allows a video or images, not both).

> Tare now runs on @openservai Graph Sharding.
>
> An agent pays for data over x402. Tare checks what it actually got.
>
> 3 graphs, 21 nodes. Code decides; a model only reads the seller's words.
>
> 4 real buys on Base via @GoKiteAI Passport, all verified.
>
> https://tare-agent.vercel.app

Six posts, each under 280 characters (links count as 23). Post 1 first, then reply to it with 2-6.

**Post 1.** Attach: the video `video/graphs/tare-graph-sharding.mp4` (2:11, voice-over and burned-in subtitles).

> Tare now runs on @openservai Graph Sharding.
>
> An agent pays for data over x402. Tare checks what it actually got.
>
> 3 graphs, 21 nodes: code where the answer is fixed, a decision to route, a model only where language must be read.
>
> Graphs read and cross-check. Code decides. 🧵

**Post 2.** Attach: `docs/screenshots/13-graph-check-offer-canvas.jpg` and `docs/screenshots/10-graph-check-offer-script-tests.jpg`.

> 1/ tare-check-offer: 5 nodes, no model at all.
>
> Before any money moves, code checks every payment option in the seller's 402: native USDC, exact scheme, max $0.02 a call, within the session budget.
>
> SERV ran 8 script tests on the node. All 8 passed. About 0.5 s a run.

**Post 3.** Attach: `docs/screenshots/14-graph-read-claims-canvas.jpg` and `docs/screenshots/11-graph-read-claims-node.jpg`.

> 2/ tare-read-claims: 8 nodes.
>
> GPT-5.4 Mini reads the seller's own words into typed claims. The text is treated as untrusted and cleaned in code first.
>
> A cheaper model, GPT-6-Luna, runs only when code finds time words. Code then drops any claim the text does not state.

**Post 4.** Attach: `docs/screenshots/15-graph-verify-delivery-v3-canvas.jpg` and `docs/screenshots/12-graph-verify-delivery-v3-runs.jpg`.

> 3/ tare-verify-delivery: 8 nodes, on numbers only. The rows never leave Tare.
>
> Code checks every promise: the seller's note, its 402 ad, its API schema, the buyer's order.
>
> Clean delivery: no model call, 0.5 s. Dispute: GPT-5.4 Nano explains, code checks every number, one retry.

**Post 5.** No image: the basescan link shows a preview.

> 4/ Proof.
>
> Live check of all 3 graphs, no payment: every answer agrees with Tare's code.
>
> 4 real buys on Base via @GoKiteAI Passport, each approved with a passkey. The last 3 ran all 3 graphs: offer checked, promise read, delivery verified. All clean.
>
> https://basescan.org/tx/0x0fdf468ab17e935ed56f160b74c8a9f320cbca45aa216824a736dceec0c2f80c

**Post 6.** No image.

> 5/ Measured, no fallback, three runs: the read graph scored 9/9 on honest seller texts and 6/6 on prompt-injection attempts every time.
>
> Try it: https://tare-agent.vercel.app
> Code, graph specs and run ids: https://github.com/Ritapossible/Tare
>
> @openservai

## Expansion Round video (built: `video/graphs/`, 2:11)

The built video follows this outline; its script is `video/graphs/script.json`.

### First outline

| Time | Screen | Voice |
|---|---|---|
| 0-10 s | Landing hero, then the Graph Sharding section | "Tare checks what an agent's payment bought. It now runs on three SERV graphs." |
| 10-30 s | console.openserv.ai: graph list, then the `tare-check-offer` canvas | "Before paying, a graph with no model checks the offer against the caps and the seller's own contract. Every node here is code." |
| 30-50 s | `tare-read-claims` canvas, then `serv_eval --graph` output: 9/9, 6/6 | "A model reads the seller's promise. Code drops any claim the text does not state. Nine of nine, and six of six injection attempts stopped." |
| 50-75 s | `tare-verify-delivery` canvas; terminal `graph_check`: seller A explain, seller B clean 526 ms | "After payment, the verify graph checks every promise on numbers only. A clean delivery never reaches a model. A dispute gets a short explanation, and code checks every number in it." |
| 75-100 s | Console receipt for the 11 Dec Tokyo buy: Paid on Base, schema and order checks, all three graph runs | "Real purchases: one cent of USDC on Base through Kite Passport, approved with a passkey, checked against the seller's API schema and the order." |
| 100-115 s | Graph runs table on a receipt: run ids, time, tokens | "Every run is on the receipt. Graphs read and cross-check. Tare's code decides." |

Only real run ids and real hashes on screen.

## Kite track (15 Nov)

### X post (tags @openservai)

> Agents pay first. Nobody checks the goods.
>
> Tare pays x402 data sellers on Kite testnet. @openservai SERV reads what the seller promised; code
> counts what arrived.
>
> Promised 1,240 unique records. Delivered 860. Disputed, and never paid again.
>
> https://tare-agent.vercel.app

(267 characters counting the link as 23. Attach a screenshot of the
seller A receipt. Add the video link once uploaded.)

Short variant:

> Pay per record? Then someone has to count the records.
> Tare: an independent check of what an x402 seller delivered. @openservai SERV reads the promise;
> code counts the rows. Kite testnet.
> https://tare-agent.vercel.app

### Video script (under 90 s)

Record from a fresh `node scripts/reset.mjs`, console at http://127.0.0.1:4020, sellers awake
(open both seller URLs a minute before recording; Render's free tier sleeps).

| Time | Screen | Voice |
|---|---|---|
| 0-8 s | Landing hero | "Agents pay for data with x402. Spending limits decide whether they may pay. Nothing checks what they got. That's Tare." |
| 8-25 s | Console: Buy seller A. Receipt opens: promise card (ad vs delivery note), 1,240 claimed, 860 unique, failed count/unique/no_nulls + advertised:fields, hash | "Seller A promises 1,240 unique records, no nulls. SERV Reasoning reads that sentence. Code counts the rows: 860 unique, 40 empty. Its ad, made before payment, promised a score field: never delivered. Dispute. Here is the real Kite testnet hash." |
| 25-35 s | Buy seller A again: Stopped, payment counter unchanged | "Buy A again: stopped before any payment. The counter does not move." |
| 35-48 s | Buy seller B: Verified, 200 of 200, hash | "Seller B promises 200 and delivers 200. Verified, paid, in good standing." |
| 48-62 s | Terminal: publish, then a second agent with `TARE_FEEDS=…/records.json` buying A: refused, 0 payment attempts | "Tare publishes the record. Another agent that trusts this feed is warned and never pays seller A." |
| 62-75 s | `/check` page: paste seller A (held, evidence), seller B (good standing, badge) | "Anyone can check a seller before paying. Honest sellers get a badge." |
| 75-88 s | Landing "Three systems. Strict lanes." | "SERV reads the promise. Code counts and decides. The model never sees the rows and never gives a verdict. The label is not the delivery." |

Never show a made-up hash; if a buy returns no hash, show "paid, no hash" as it is.
