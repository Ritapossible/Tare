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

import { checkPassportChallenge, passportCapsFromEnv, kpassProfileFromEnv, BASE_USDC, KITE_TESTNET_PIEUSD, PASSPORT_CAPS, PROFILES } from "../src/kpass.js";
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
const SOL_USDC = { network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" };

test("guard: Base USDC within $0.02 passes, also beside native USDC on another network (the real weather seller)", () => {
  const r = checkPassportChallenge({ accepts: [offer(), offer(SOL_USDC)] });
  assert.equal(r.reason, undefined);
  assert.equal(r.units, 10000n);
  assert.equal(r.offer.network, BASE_USDC.network);
});

test("audit S1: an option in any token that is not native USDC is refused, whatever its raw amount", () => {
  // 20000 units of an 8-decimal token is about $20 at BTC prices: raw units only mean dollars for USDC.
  assert.match(checkPassportChallenge({ accepts: [offer(), offer({ network: "eip155:1", asset: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", amount: "20000" })] }).reason, /not native USDC/);
  assert.match(checkPassportChallenge({ accepts: [offer(), offer({ network: "solana:x", asset: "EPj" })] }).reason, /not native USDC/);
  assert.match(checkPassportChallenge({ accepts: [offer(), offer({ network: "eip155:2366", asset: "0x" + "1".repeat(40) })] }).reason, /not native USDC/);
});

test("audit S1: the amount reserved is the largest option, since kpass picks which one it pays", () => {
  assert.equal(checkPassportChallenge({ accepts: [offer({ amount: "5000" }), offer({ ...SOL_USDC, amount: "15000" })] }).units, 15000n);
});

test("guard: refuses above $0.02 on any offered network, not only Base", () => {
  assert.match(checkPassportChallenge({ accepts: [offer({ amount: "20001" })] }).reason, /per-call cap/);
  assert.match(checkPassportChallenge({ accepts: [offer(), offer({ ...SOL_USDC, amount: "5000000" })] }).reason, /per-call cap/);
});

test("guard: refuses a seller with no Base USDC exact offer, or no options, or an unreadable amount", () => {
  assert.match(checkPassportChallenge({ accepts: [offer(SOL_USDC)] }).reason, /USDC on Base/);
  assert.match(checkPassportChallenge({ accepts: [offer({ asset: "0x" + "1".repeat(40) })] }).reason, /not native USDC/);
  assert.match(checkPassportChallenge({ accepts: [offer({ scheme: "upto" })] }).reason, /exact scheme/);
  assert.match(checkPassportChallenge({ accepts: [] }).reason, /no payment options/);
  assert.match(checkPassportChallenge({ accepts: [offer({ amount: "0.01" })] }).reason, /no readable amount/);
});

test("guard: refuses once the session's ledger would pass the total cap", () => {
  assert.equal(checkPassportChallenge({ accepts: [offer()] }, { spent: 140_000n }).units, 10000n);
  assert.match(checkPassportChallenge({ accepts: [offer()] }, { spent: 140_001n }).reason, /total cap/);
});

test("audit B1: the kite-testnet profile pays testnet pieUSD within 0.05 and refuses USDC", () => {
  const pie = { scheme: "exact", network: KITE_TESTNET_PIEUSD.network, asset: KITE_TESTNET_PIEUSD.asset, amount: String(10n ** 15n) };
  const t = PROFILES["kite-testnet"];
  assert.equal(checkPassportChallenge({ accepts: [pie] }, { profile: t, caps: t.caps }).units, 10n ** 15n);
  assert.match(checkPassportChallenge({ accepts: [pie, offer()] }, { profile: t, caps: t.caps }).reason, /testnet pieUSD/);
  assert.match(checkPassportChallenge({ accepts: [{ ...pie, amount: String(6n * 10n ** 16n) }] }, { profile: t, caps: t.caps }).reason, /per-call cap/);
});

test("audit B1: TARE_KPASS_NETWORK has no default and accepts only known values", () => {
  assert.equal(kpassProfileFromEnv({}), null);
  assert.equal(kpassProfileFromEnv({ TARE_KPASS_NETWORK: "base" }).name, "mainnet");
  assert.equal(kpassProfileFromEnv({ TARE_KPASS_NETWORK: "kite-testnet" }).name, "kite-testnet");
  assert.throws(() => kpassProfileFromEnv({ TARE_KPASS_NETWORK: "ethereum" }), /mainnet/);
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

// A stand-in kpass binary: a node script that prints its argv inside a kpass success JSON. `payment`
// overrides what it says it paid; `exit`/`stdout` make it fail.
function fakeKpassBin({ payment = {}, extra = {}, exit = 0, stdout = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "tare-kpass-"));
  const bin = join(dir, "kpass");
  const pay = { transaction_hash: H, amount: "10000", network: "eip155:8453", asset: BASE_USDC.asset, status_code: 200, ...payment };
  const out = stdout ?? `JSON.stringify({ status: "success", session_id: "sess_TEST", allowance_id: "", ...${JSON.stringify(extra)}, payment: ${JSON.stringify(pay)}, x402: { response_body: JSON.stringify({ argv: process.argv.slice(2) }) } })`;
  writeFileSync(bin, `#!${process.execPath}\nprocess.stdout.write(${out});\nprocess.exitCode = ${exit};\n`);
  chmodSync(bin, 0o755);
  return bin;
}
const ledger = () => {
  const m = new Map();
  return { m, spent: (k) => m.get(k) ?? 0n, add: (u, k) => m.set(k, (m.get(k) ?? 0n) + u) };
};
const guard = (accepts, l = ledger(), seen = []) => ({ profile: PROFILES.mainnet, fetchImpl: challengeFetch(accepts, seen), ledger: l });

test("guarded execute: reads the unpaid 402 once, reserves the amount in the session's ledger, pins the session, never opens a browser", async () => {
  const l = ledger();
  const seen = [];
  const k = createKpass({ bin: fakeKpassBin(), sessionId: "sess_TEST", timeoutMs: 10_000, guard: guard([offer()], l, seen) });
  const r = await k.execute("https://weather.example.test/weather/forecast?days=3", { idempotencyKey: "tare-test" });
  assert.deepEqual(seen, [["https://weather.example.test/weather/forecast?days=3", "GET"]]);
  assert.equal(l.spent("sess_TEST"), 10000n);
  assert.equal(r.network, "eip155:8453"); // what kpass reported, not assumed
  assert.equal(r.paymentMismatch, false);
  assert.equal(r.paymentHash, H);
  const argv = JSON.parse(r.bodyText).argv;
  assert.deepEqual(argv.slice(argv.indexOf("--session-id"), argv.indexOf("--session-id") + 2), ["--session-id", "sess_TEST"]);
  for (const f of ["--no-interactive", "--no-browser", "--idempotency-key"]) assert.ok(argv.includes(f), f);
});

test("guarded execute: a refusal happens before kpass runs and reserves nothing", async () => {
  const l = ledger();
  const k = createKpass({ bin: "kpass-binary-that-does-not-exist", sessionId: "s", guard: guard([offer({ amount: "50000" })], l) });
  await assert.rejects(() => k.execute("https://x.test/a", { idempotencyKey: "tare-test" }), (e) => /guard refused before paying.*per-call cap/.test(e.message) && e.stage === "guard");
  assert.equal(l.m.size, 0);
});

test("guarded execute: a seller that does not answer 402 unpaid is refused before kpass", async () => {
  const k = createKpass({ bin: "kpass-binary-that-does-not-exist", sessionId: "s", guard: { profile: PROFILES.mainnet, fetchImpl: async () => ({ status: 200, headers: new Headers(), text: async () => "{}" }), ledger: ledger() } });
  await assert.rejects(() => k.execute("https://x.test/a", { idempotencyKey: "tare-test" }), /HTTP 200/);
});

test("audit S6: the unpaid 402 read never follows a redirect", async () => {
  let init = null;
  const k = createKpass({ bin: "nope", sessionId: "s", guard: { profile: PROFILES.mainnet, fetchImpl: async (_u, i) => ((init = i), { status: 302, headers: new Headers({ location: "http://127.0.0.1/" }) }), ledger: ledger() } });
  await assert.rejects(() => k.execute("https://x.test/a", { idempotencyKey: "t" }), /HTTP 302/);
  assert.equal(init.redirect, "manual");
});

test("audit S3: mainnet without a pinned session is refused before kpass", async () => {
  const k = createKpass({ bin: "nope", guard: guard([offer()]) });
  await assert.rejects(() => k.prepare("https://x.test/a"), /no Kite Passport session is pinned/);
});

test("audit B1: no TARE_KPASS_NETWORK refuses every Passport payment", async () => {
  const k = createKpass({ bin: "nope", sessionId: "s", guard: { profile: null, ledger: ledger() } });
  await assert.rejects(() => k.prepare("https://x.test/a"), /TARE_KPASS_NETWORK is not set/);
});

test("audit P1: prepare reuses a challenge already read, so the seller is read once", async () => {
  const seen = [];
  const k = createKpass({ bin: "nope", sessionId: "s", guard: guard([offer()], ledger(), seen) });
  const p = await k.prepare("https://x.test/a", { challenge: { accepts: [offer()] } });
  assert.equal(p.units, 10000n);
  assert.equal(seen.length, 0);
});

test("audit B2/S2: the network on the receipt is what kpass reports; another chain or a larger amount is a mismatch", async () => {
  const l = ledger();
  const k = createKpass({ bin: fakeKpassBin({ payment: { network: SOL_USDC.network, asset: SOL_USDC.asset, amount: "10000" } }), sessionId: "sess_TEST", timeoutMs: 10_000, guard: guard([offer(), offer(SOL_USDC)], l) });
  const ok = await k.execute("https://x.test/a", { idempotencyKey: "t1" });
  assert.equal(ok.network, SOL_USDC.network); // an approved option, reported as paid there
  assert.equal(ok.paymentMismatch, false);

  const k2 = createKpass({ bin: fakeKpassBin({ payment: { network: "eip155:1", amount: "15000" } }), sessionId: "sess_TEST", timeoutMs: 10_000, guard: guard([offer()], l) });
  const bad = await k2.execute("https://x.test/a", { idempotencyKey: "t2" });
  assert.equal(bad.paymentMismatch, true);
  assert.equal(bad.network, "eip155:1");
  assert.ok(bad.paymentNotes.some((n) => /not among the options/.test(n)));
  assert.ok(bad.paymentNotes.some((n) => /paid 15000 units/.test(n)));
  assert.equal(l.spent("sess_TEST"), 10000n + 10000n + 5000n); // the ledger follows what was paid
});

test("audit S3: a payment kpass reports from another session or from the allowance is a mismatch", async () => {
  const k = createKpass({ bin: fakeKpassBin({ extra: { session_id: "sess_OTHER", allowance_id: "allow_TEST" } }), sessionId: "sess_TEST", timeoutMs: 10_000, guard: guard([offer()]) });
  const r = await k.execute("https://x.test/a", { idempotencyKey: "t" });
  assert.equal(r.paymentMismatch, true);
  assert.ok(r.paymentNotes.some((n) => /another|not the pinned session/.test(n)));
  assert.ok(r.paymentNotes.some((n) => /allowance/.test(n)));
});

test("audit B6: kpass failing with a pre-payment error code is failed; anything else is outcome unknown", async () => {
  const pre = createKpass({ bin: fakeKpassBin({ stdout: `JSON.stringify({ error_code: "payment_target_forbidden", error: "host_not_in_executable_catalog" })`, exit: 1 }), timeoutMs: 10_000 });
  await assert.rejects(() => pre.execute("https://x.test/a", { idempotencyKey: "t" }), (e) => /payment_target_forbidden/.test(e.message) && e.outcome === undefined);
  const odd = createKpass({ bin: fakeKpassBin({ stdout: `JSON.stringify({ error_code: "settlement_timeout", error: "?" })`, exit: 1 }), timeoutMs: 10_000 });
  await assert.rejects(() => odd.execute("https://x.test/a", { idempotencyKey: "t" }), (e) => e.outcome === "unknown");
  const junk = createKpass({ bin: fakeKpassBin({ stdout: `"panic: something broke"`, exit: 2 }), timeoutMs: 10_000 });
  await assert.rejects(() => junk.execute("https://x.test/a", { idempotencyKey: "t" }), (e) => e.outcome === "unknown");
});

test("audit S5: kpass output above the limit stops with outcome unknown", async () => {
  const k = createKpass({ bin: fakeKpassBin({ stdout: `"x".repeat(5000)` }), timeoutMs: 10_000, maxOutputBytes: 1000 });
  await assert.rejects(() => k.execute("https://x.test/a", { idempotencyKey: "t" }), (e) => /larger than 1000 bytes/.test(e.message) && e.outcome === "unknown");
});
