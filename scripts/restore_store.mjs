// Rebuild the local store (data/store.json) from the published site state (web/data/state.json),
// for a fresh machine whose data/ is empty. Published receipts are the store's receipts verbatim, so
// receipts, holds, the idempotency index and the payment-call counter come back exactly. Not restored:
// the direct rail's lifetime spend (kept at 0: that rail is testnet-only) and anything never published.
// Refuses to overwrite an existing store.
//
//   node scripts/restore_store.mjs
import { existsSync, readFileSync } from "node:fs";
import { fileStore } from "../src/store.js";
import { STORE_PATH } from "../src/tare.js";

if (existsSync(STORE_PATH)) {
  console.error(`${STORE_PATH} already exists; not overwriting it.`);
  process.exit(1);
}
const state = JSON.parse(readFileSync("web/data/state.json", "utf8"));
if (state.mode !== "published" || !Array.isArray(state.receipts)) throw new Error("web/data/state.json is not a published state");
const idempotency = {};
for (const r of state.receipts) if (r.idempotency_key) idempotency[r.idempotency_key] = r.id;
const store = fileStore(STORE_PATH);
store.backend.write({ receipts: state.receipts, blocklist: state.blocklist ?? {}, idempotency, kpass_calls: state.kpass_calls ?? 0, direct_spent_units: "0" });
const snap = store.snapshot();
console.log(`restored ${snap.receipts.length} receipt(s), ${Object.keys(snap.blocklist).length} hold(s), ${snap.kpass_calls} payment call(s) → ${STORE_PATH}`);
