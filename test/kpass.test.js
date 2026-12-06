import { test } from "node:test";
import assert from "node:assert/strict";
import { decodePaymentResponse, parseKpassOutput, createKpass } from "../src/kpass.js";
import { TEST_TX } from "./helpers.js";

// A syntactically valid 32-byte hex value used only to test parsing. Not a real transaction.
const H = TEST_TX; // obviously fake ("7e57" = test), valid shape only

test("decodes a bare hash", () => {
  assert.equal(decodePaymentResponse(H), H);
});

test("decodes base64 JSON settlement objects", () => {
  for (const key of ["transaction", "txHash", "transactionHash"]) {
    const v = Buffer.from(JSON.stringify({ success: true, [key]: H })).toString("base64");
    assert.equal(decodePaymentResponse(v), H, key);
  }
});

test("never returns something that is not a 32-byte hex hash", () => {
  for (const bad of [null, undefined, "", "0x123", "pending", Buffer.from('{"transaction":"0xabc"}').toString("base64"), Buffer.from('{"success":true}').toString("base64")]) {
    assert.equal(decodePaymentResponse(bad), null, String(bad));
  }
});

test("parses JSON-shaped kpass output", () => {
  const out = JSON.stringify({ status: 200, headers: { "Payment-Response": H }, body: { prose: "x", rows: [] } });
  const r = parseKpassOutput(out);
  assert.equal(r.status, 200);
  assert.equal(r.paymentHash, H);
  assert.deepEqual(JSON.parse(r.bodyText), { prose: "x", rows: [] });
});

test("parses HTTP-dump-shaped kpass output", () => {
  const out = `HTTP/1.1 200 OK\nContent-Type: text/plain\nPAYMENT-RESPONSE: ${H}\n\n{"prose":"x","rows":[]}\n`;
  const r = parseKpassOutput(out);
  assert.equal(r.status, 200);
  assert.equal(r.paymentHash, H);
  assert.equal(r.bodyText, '{"prose":"x","rows":[]}');
});

test("missing PAYMENT-RESPONSE → null hash", () => {
  const r = parseKpassOutput('HTTP/1.1 200 OK\n\n{"prose":"x","rows":[]}');
  assert.equal(r.paymentHash, null);
});

test("a missing kpass binary rejects instead of hanging", async () => {
  const k = createKpass({ bin: "kpass-binary-that-does-not-exist", timeoutMs: 5000 });
  await assert.rejects(() => k.execute("https://seller-b.test/v1/b.json", { idempotencyKey: "tare-test" }), /ENOENT/);
});

test("url with shell metacharacters is passed as one argv item, not interpreted", async () => {
  // node prints its argv; if a shell were involved, `;` and $(...) would be interpreted.
  const k = createKpass({ bin: process.execPath, timeoutMs: 5000 });
  const evil = "https://x.test/a;echo PWNED $(whoami)";
  // node treats the first argv ("agent") as a script path and fails: we only assert no shell ran.
  await assert.rejects(() => k.execute(evil, { idempotencyKey: "tare-test" }), (err) => !/PWNED/.test(err.message));
});

test("kpass 6.13.1 execute requires an idempotency key, so a retry can never pay twice", async () => {
  const k = createKpass({ bin: "kpass-binary-that-does-not-exist", timeoutMs: 5000 });
  await assert.rejects(() => k.execute("https://seller-b.test/v1/b.json"), /idempotency key/);
});

// ---- Kite Passport success output and the mainnet guard --------------------------------------

import { checkPassportChallenge, passportCapsFromEnv, BASE_USDC, PASSPORT_CAPS } from "../src/kpass.js";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

test("parses kpass's success JSON: payment.transaction_hash, status_code and the seller's raw bytes", () => {
  const body = '{"city":"Tokyo","days":[{"date":"2026-12-06"}]}';
  const out = JSON.stringify({
    status: "success",
    payment: { transaction_hash: H, amount: "10000", status_code: 200 },
    x402: { response_body_base64: Buffer.from(body).toString("base64"), parsed_response_body: JSON.parse(body) },
  });
  const r = parseKpassOutput(out);
  assert.equal(r.status, 200);
  assert.equal(r.paymentHash, H);
  assert.equal(r.bodyText, body);
  assert.equal(r.bodyNote, undefined);
});

test("kpass success with only a parsed body says the body hash is a re-serialisation", () => {
  const out = JSON.stringify({ status: "success", payment: { transaction_hash: H, status_code: 200 }, x402: { parsed_response_body: { a: 1 } } });
  const r = parseKpassOutput(out);
  assert.equal(r.bodyText, '{"a":1}');
  assert.match(r.bodyNote, /re-serialisation/);
});

test("kpass success without a real hash → null, never invented", () => {
  for (const h of [undefined, null, "", "pending", "0x1234"]) {
    const r = parseKpassOutput(JSON.stringify({ status: "success", payment: { transaction_hash: h, status_code: 200 }, x402: { response_body: "{}" } }));
    assert.equal(r.paymentHash, null, String(h));
  }
});

const offer = (o = {}) => ({ scheme: "exact", network: BASE_USDC.network, asset: BASE_USDC.asset, amount: "10000", payTo: "0x" + "0".repeat(40), ...o });

test("guard: Base USDC within $0.02 passes; the units are what will be reserved", () => {
  const r = checkPassportChallenge({ accepts: [offer(), offer({ network: "solana:x", asset: "EPj", amount: "10000" })] });
  assert.equal(r.reason, undefined);
  assert.equal(r.units, 10000n);
});

test("guard: refuses above $0.02 on any offered network, not only Base", () => {
  assert.match(checkPassportChallenge({ accepts: [offer({ amount: "20001" })] }).reason, /per-call cap/);
  assert.match(checkPassportChallenge({ accepts: [offer(), offer({ network: "solana:x", amount: "5000000" })] }).reason, /per-call cap/);
});

test("guard: refuses a seller with no Base USDC exact offer, or no options, or an unreadable amount", () => {
  assert.match(checkPassportChallenge({ accepts: [offer({ network: "eip155:1" })] }).reason, /USDC on Base/);
  assert.match(checkPassportChallenge({ accepts: [offer({ asset: "0x" + "1".repeat(40) })] }).reason, /USDC on Base/);
  assert.match(checkPassportChallenge({ accepts: [offer({ scheme: "upto" })] }).reason, /USDC on Base/);
  assert.match(checkPassportChallenge({ accepts: [] }).reason, /no payment options/);
  assert.match(checkPassportChallenge({ accepts: [offer({ amount: "0.01" })] }).reason, /no readable amount/);
});

test("guard: refuses once the lifetime ledger would pass the total cap", () => {
  assert.equal(checkPassportChallenge({ accepts: [offer()] }, { spent: 140_000n }).units, 10000n);
  assert.match(checkPassportChallenge({ accepts: [offer()] }, { spent: 140_001n }).reason, /total cap/);
});

test("caps from env can only go down: never above $0.02 per call or $0.30 total", () => {
  assert.deepEqual(passportCapsFromEnv({}), PASSPORT_CAPS);
  assert.deepEqual(passportCapsFromEnv({ TARE_PASSPORT_MAX_PER_CALL: "0.01", TARE_PASSPORT_MAX_TOTAL: "0.05" }), { perCall: 10_000n, total: 50_000n });
  assert.throws(() => passportCapsFromEnv({ TARE_PASSPORT_MAX_PER_CALL: "0.03" }), /rule 7/);
  assert.throws(() => passportCapsFromEnv({ TARE_PASSPORT_MAX_TOTAL: "0.31" }), /rule 7/);
  assert.throws(() => passportCapsFromEnv({ TARE_PASSPORT_MAX_TOTAL: "1e9" }), /dollar amount/);
});

function challengeFetch(accepts, seen = []) {
  const header = Buffer.from(JSON.stringify({ x402Version: 2, accepts })).toString("base64");
  return async (u, init) => (seen.push([u, init?.method]), { status: 402, headers: new Headers({ "payment-required": header }), text: async () => "" });
}

// A stand-in kpass binary: a node script that prints its argv as a kpass success JSON.
function fakeKpassBin() {
  const dir = mkdtempSync(join(tmpdir(), "tare-kpass-"));
  const bin = join(dir, "kpass");
  writeFileSync(bin, `#!${process.execPath}\nconst body = JSON.stringify({ argv: process.argv.slice(2) });\nprocess.stdout.write(JSON.stringify({ status: "success", payment: { transaction_hash: "${H}", amount: "10000", status_code: 200 }, x402: { response_body: body } }));\n`);
  chmodSync(bin, 0o755);
  return bin;
}

test("guarded execute: reads the unpaid 402, reserves the amount, pins the session, never opens a browser", async () => {
  let spent = 0n;
  const seen = [];
  const k = createKpass({ bin: fakeKpassBin(), sessionId: "sess_TEST", timeoutMs: 10_000, guard: { fetchImpl: challengeFetch([offer()], seen), ledger: { spent: () => spent, add: (u) => (spent += u) } } });
  const r = await k.execute("https://weather.example.test/weather/forecast?days=3", { idempotencyKey: "tare-test" });
  assert.deepEqual(seen, [["https://weather.example.test/weather/forecast?days=3", "GET"]]);
  assert.equal(spent, 10000n);
  assert.equal(r.network, "eip155:8453");
  assert.equal(r.paymentHash, H);
  const argv = JSON.parse(r.bodyText).argv;
  assert.deepEqual(argv.slice(argv.indexOf("--session-id"), argv.indexOf("--session-id") + 2), ["--session-id", "sess_TEST"]);
  for (const f of ["--no-interactive", "--no-browser", "--idempotency-key"]) assert.ok(argv.includes(f), f);
});

test("guarded execute: a refusal happens before kpass runs and reserves nothing", async () => {
  let spent = 0n;
  const k = createKpass({ bin: "kpass-binary-that-does-not-exist", guard: { fetchImpl: challengeFetch([offer({ amount: "50000" })]), ledger: { spent: () => spent, add: (u) => (spent += u) } } });
  await assert.rejects(() => k.execute("https://x.test/a", { idempotencyKey: "tare-test" }), /guard refused before paying.*per-call cap/);
  assert.equal(spent, 0n);
});

test("guarded execute: a seller that does not answer 402 unpaid is refused before kpass", async () => {
  const k = createKpass({ bin: "kpass-binary-that-does-not-exist", guard: { fetchImpl: async () => ({ status: 200, headers: new Headers(), text: async () => "{}" }), ledger: { spent: () => 0n, add() {} } } });
  await assert.rejects(() => k.execute("https://x.test/a", { idempotencyKey: "tare-test" }), /HTTP 200/);
});
