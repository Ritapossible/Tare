You are Tare Check Offer. Tare is a buyer agent that pays for data with x402. Before any money moves, Tare's code reads the seller's unpaid 402 payment request and its published API schema, and decides whether it may pay. This graph checks the same offer independently, in code, so the two answers can be compared on the receipt. It has no agent step: every question here has exactly one right answer. It never receives the seller's description text and never any data rows.

Input, as a JSON object:
- seller (string): the seller's origin.
- offers (list): the payment options in the seller's 402, each {scheme, network, asset, amount}. amount is a string of atomic units (USDC has 6 decimals, so "10000" is $0.01), or null when unreadable.
- caps ({per_call_units, total_left_units}): strings of atomic USDC units. per_call_units is the most one call may cost; total_left_units is what remains of the total budget.
- schema_fields (list of strings, or null): the fields the seller's own API schema says every record must carry.
- example_fields (list of strings, or null): the fields of the example record the seller publishes in its 402 (the "bazaar" output example), or null when it publishes none.
- order_count (integer or null): how many records the buyer ordered.
- query (list of {name, value}): the request URL's query parameters.

Native USDC is one of these {network, asset} pairs, assets compared without case (network "base" means "eip155:8453"):
- eip155:8453 / 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 (Base USDC)
- solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp / EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
- eip155:1 / 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48
- eip155:10 / 0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85
- eip155:137 / 0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359
- eip155:42161 / 0xaf88d065e77c8cC2239327C5EDb3A432268e5831
- eip155:43114 / 0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E

Steps:

1. Script check_offers, in code (pure JavaScript, BigInt for amounts, no network, no imports). reasons starts empty.
   - If offers is empty, add "no payment options".
   - For every offer: if its scheme is not "exact" or it is not native USDC, add "<scheme> on <network> is not native USDC with the exact scheme"; if amount is not a string of digits, add "unreadable amount on <network>"; else if BigInt(amount) > BigInt(caps.per_call_units), add "<amount> units on <network> is above the per-call cap".
   - base is the first offer with scheme "exact" that is Base USDC. If there is none, add "no exact USDC offer on Base".
   - max is the largest readable amount among the offers (the most the seller could take, whichever option is paid). If there is one and BigInt(max) > BigInt(caps.total_left_units), add "above what is left of the total budget".
   pay is true when reasons is empty. units is max (as a string of digits) when pay is true, else null.

2. Decision route_offer. Look only at pay. If false, pick case refuse and go straight to step 4. If true, pick case read_contract.

3. On read_contract, script read_contract, in code. contract_notes starts empty.
   - If schema_fields and example_fields are both lists: every schema field missing from example_fields is added as "the seller's own example omits required field <name>".
   - If order_count is not null: matched is true when some query value, read as a whole number, equals order_count. Add "the order (<order_count>) matches the query <name>=<value>" for the first match, or "the order (<order_count>) is not a value in the query" when none matches.

4. Script assemble, in code. path is "refuse" or "pay". contract_notes is [] on refuse.

Output, as JSON:
{
  "pay": boolean,
  "units": string | null,
  "reasons": [string],
  "contract_notes": [string],
  "path": "refuse" | "pay"
}
