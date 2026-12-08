# Launch drafts

## Expansion Round X post (Graph Sharding; tags @openservai)

Rules (openserv.ai/hackathon-2-expansion-round, read 8 Dec 2026): eligible = Hackathon 02 submitters;
"Your post must show the console and your graph submission"; then send the form (not linked on the page).

Attach these 4 images (X allows 4), all from the SERV console, graphs Tare uses only. Do **not** attach
the console's graph list: it still shows the retired graphs.

1. `docs/screenshots/13-graph-check-offer-canvas.jpg`: `tare-check-offer`, `gr_591104f7d6af9324`
2. `docs/screenshots/14-graph-read-claims-canvas.jpg`: `tare-read-claims`, `gr_52b765a72a3180bf`
3. `docs/screenshots/15-graph-verify-delivery-v3-canvas.jpg`: `tare-verify-delivery` v3, `gr_91fd8a79f7accf97`
4. `docs/screenshots/10-graph-check-offer-script-tests.jpg`: the offer check's 8 script tests, all passed

> Tare now runs on @openservai Graph Sharding: 3 graphs, 19 nodes.
>
> Check the offer: code only, 0.5 s.
> Read the promise: a model, grounded by code.
> Verify the delivery: a clean one never reaches a model.
>
> Graphs read and cross-check. Code decides.
>
> https://tare-agent.vercel.app

Reply in the thread (second post):

> Measured: read graph 9/9 accuracy, 6/6 injection safety, no fallback. Every run id, branch, time and
> token count is on the receipt.
>
> First mainnet buy: $0.01 USDC on Base via Kite Passport, checked against the seller's own API schema.
> https://basescan.org/tx/0x54f4f7384ab31b2bd79b62c5c76f203129bb962e0495971454af295729cbd021

About 270 and 258 characters (links count as 23); recount after any edit.

## Expansion Round video (under 2 min)

| Time | Screen | Voice |
|---|---|---|
| 0-10 s | Landing hero, then the Graph Sharding section | "Tare checks what an agent's payment bought. It now runs on three SERV graphs." |
| 10-30 s | console.openserv.ai: graph list, then the `tare-check-offer` canvas | "Before paying, a graph with no model checks the offer against the caps and the seller's own contract. Every node here is code." |
| 30-50 s | `tare-read-claims` canvas, then `serv_eval --graph` output: 9/9, 6/6 | "A model reads the seller's promise. Code drops any claim the text does not state. Nine of nine, and six of six injection attempts stopped." |
| 50-75 s | `tare-verify-delivery` canvas; terminal `graph_check`: seller A explain, seller B clean 526 ms | "After payment, the verify graph checks every promise on numbers only. A clean delivery never reaches a model. A dispute gets a short explanation, and code checks every number in it." |
| 75-100 s | Console receipt for the weather buy: Paid on Base, schema and order checks, graph runs table | "The first mainnet buy: one cent of USDC on Base through Kite Passport, approved with a passkey, checked against the seller's API schema and the order." |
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
