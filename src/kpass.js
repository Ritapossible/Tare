// Kite Passport adapter (kpass 6.13.x). Spawns
//   kpass session execute --method GET --url <url> --idempotency-key <key> [--session-id <id>]
//         --output json --no-interactive --no-browser
// with an argv array, never a shell.
//
// Success output (kpass --output json):
//   { status: "success", payment: { transaction_hash, amount, status_code },
//     x402: { response_body, response_body_base64, parsed_response_body } }
// Other shapes (a JSON object with headers, or an HTTP-style dump) are still accepted.
// paymentHash is null whenever no real 32-byte hash is found: never invented.
//
// Mainnet guard (CLAUDE.md rule 7): before kpass runs, Tare reads the seller's unpaid 402 itself and
// refuses unless it offers USDC on Base for at most the per-call cap, every offer is within that cap,
// and Tare's lifetime Passport ledger stays within the total cap. The session the owner approved
// with a passkey (and its own caps, enforced by Kite) is the second line.

import { spawn } from "node:child_process";
import { TX_HASH } from "./txhash.js";

// PAYMENT-RESPONSE may be the bare tx hash, or base64 JSON (x402 v2 settlement object).
// Returns the hash string or null. Never fabricates.
export function decodePaymentResponse(value) {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (TX_HASH.test(v)) return v;
  let obj;
  try {
    obj = JSON.parse(Buffer.from(v, "base64").toString("utf8"));
  } catch {
    try {
      obj = JSON.parse(v);
    } catch {
      return null;
    }
  }
  for (const key of ["transaction", "txHash", "transactionHash", "tx_hash", "hash"]) {
    if (typeof obj?.[key] === "string" && TX_HASH.test(obj[key])) return obj[key];
  }
  return null;
}

function headerLookup(headers, name) {
  if (!headers || typeof headers !== "object") return null;
  const hit = Object.keys(headers).find((k) => k.toLowerCase() === name);
  return hit ? headers[hit] : null;
}

const PARSED_NOTE = "kpass returned the body already parsed; the body hash is of Tare's re-serialisation, not the seller's raw bytes";

// kpass's own success shape → parsed result, or null when the JSON is not that shape.
function parsePassportSuccess(j) {
  if (!j || typeof j !== "object" || !j.payment || typeof j.payment !== "object") return null;
  const h = j.payment.transaction_hash ?? j.payment.tx_hash ?? null;
  const paymentHash = typeof h === "string" && TX_HASH.test(h) ? h : null;
  const sc = Number(j.payment.status_code ?? j.x402?.status_code);
  const status = Number.isFinite(sc) && sc > 0 ? sc : j.status === "success" ? 200 : null;
  const out = { status, paymentHash, amountUnits: j.payment.amount ?? null };
  const x = j.x402 ?? {};
  if (typeof x.response_body_base64 === "string" && x.response_body_base64) {
    const bytes = Buffer.from(x.response_body_base64, "base64");
    return { ...out, bodyBytes: bytes, bodyText: bytes.toString("utf8") };
  }
  if (typeof x.response_body === "string") return { ...out, bodyText: x.response_body };
  if (x.parsed_response_body !== undefined && x.parsed_response_body !== null) {
    return { ...out, bodyText: JSON.stringify(x.parsed_response_body), bodyNote: PARSED_NOTE };
  }
  return { ...out, bodyText: null };
}

export function parseKpassOutput(stdout) {
  const text = String(stdout ?? "");

  // Shape 1: JSON.
  try {
    const j = JSON.parse(text);
    const passport = parsePassportSuccess(j);
    if (passport) return passport;
    const status = Number(j.status ?? j.statusCode ?? j.http_status);
    const header = headerLookup(j.headers, "payment-response") ?? j.paymentResponse ?? j.payment_response ?? null;
    const out = { status: Number.isFinite(status) ? status : null, paymentHash: decodePaymentResponse(header) };
    // Prefer the seller's exact bytes; a body kpass already parsed can only be re-serialised, and
    // then the evidence hash is of Tare's serialisation, which the receipt must say.
    const b64 = j.body_base64 ?? j.bodyBase64 ?? null;
    if (typeof b64 === "string") {
      const bytes = Buffer.from(b64, "base64");
      return { ...out, bodyBytes: bytes, bodyText: bytes.toString("utf8") };
    }
    const body = j.body ?? j.data ?? null;
    if (body === null || typeof body === "string") return { ...out, bodyText: body };
    return { ...out, bodyText: JSON.stringify(body), bodyNote: PARSED_NOTE };
  } catch {
    // not JSON
  }

  // Shape 2: HTTP-style dump.
  const m = text.match(/HTTP\/[\d.]+\s+(\d{3})/i) ?? text.match(/\bstatus\W+(\d{3})\b/i);
  const status = m ? Number(m[1]) : null;
  const hm = text.match(/^\s*payment-response\s*:\s*(\S+)\s*$/im);
  const paymentHash = hm ? decodePaymentResponse(hm[1]) : null;
  const split = text.search(/\r?\n\r?\n/);
  const bodyText = split >= 0 ? text.slice(split).trim() : null;
  return { status, bodyText, paymentHash };
}

// ---------- mainnet guard ----------

export const BASE_USDC = { network: "eip155:8453", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 };
// Owner's decision (6 Dec 2026): at most $0.02 per call; the session the owner approves holds $0.15.
export const PASSPORT_CAPS = { perCall: 20_000n, total: 150_000n }; // atomic USDC units
const HARD_TOTAL = 300_000n; // CLAUDE.md rule 7: never above $0.30, whatever the environment says

// TARE_PASSPORT_MAX_PER_CALL / TARE_PASSPORT_MAX_TOTAL in dollars; they can only lower the caps.
export function passportCapsFromEnv(env = process.env) {
  const usd = (v, d) => {
    if (v === undefined || v === "") return d;
    if (!/^\d+(\.\d{1,6})?$/.test(v)) throw new Error(`not a dollar amount: ${v}`);
    const [i, f = ""] = v.split(".");
    return BigInt(i) * 1_000_000n + BigInt((f + "000000").slice(0, 6));
  };
  const perCall = usd(env.TARE_PASSPORT_MAX_PER_CALL, PASSPORT_CAPS.perCall);
  const total = usd(env.TARE_PASSPORT_MAX_TOTAL, PASSPORT_CAPS.total);
  if (perCall > PASSPORT_CAPS.perCall) throw new Error("TARE_PASSPORT_MAX_PER_CALL is above $0.02 (CLAUDE.md rule 7)");
  if (total > HARD_TOTAL) throw new Error("TARE_PASSPORT_MAX_TOTAL is above $0.30 (CLAUDE.md rule 7)");
  return { perCall, total };
}

function amountOf(a) {
  const v = a?.amount ?? a?.maxAmountRequired;
  if (typeof v === "string" && /^\d{1,30}$/.test(v)) return BigInt(v);
  if (typeof v === "number" && Number.isSafeInteger(v) && v >= 0) return BigInt(v);
  return null;
}

const isBaseUsdc = (a) =>
  (a?.network === BASE_USDC.network || a?.network === "base") &&
  typeof a?.asset === "string" &&
  a.asset.toLowerCase() === BASE_USDC.asset.toLowerCase();

// The decoded 402 challenge → { offer, units } or { reason }. Pure: tested without a network.
// Every offer must be within the per-call cap (kpass picks the option it pays, not Tare), and one
// of them must be USDC on Base with the exact scheme.
export function checkPassportChallenge(challenge, { spent = 0n, caps = PASSPORT_CAPS } = {}) {
  const accepts = Array.isArray(challenge?.accepts) ? challenge.accepts : [];
  if (!accepts.length) return { reason: "the seller's 402 lists no payment options" };
  for (const a of accepts) {
    const n = amountOf(a);
    if (n === null) return { reason: `a payment option on ${a?.network ?? "?"} has no readable amount` };
    if (n > caps.perCall) return { reason: `a payment option asks ${n} units on ${a?.network ?? "?"}, above the per-call cap of ${caps.perCall}` };
  }
  const offer = accepts.find((a) => a?.scheme === "exact" && isBaseUsdc(a));
  if (!offer) return { reason: "the seller does not offer USDC on Base (eip155:8453) with the exact scheme" };
  const units = amountOf(offer);
  if (spent + units > caps.total) {
    return { reason: `this payment (${units} units) would take Tare's Passport spend to ${spent + units}, above the total cap of ${caps.total}` };
  }
  return { offer, units };
}

// Unpaid GET of the seller URL → the decoded payment challenge, or throws.
export async function readChallenge(url, { fetchImpl = globalThis.fetch, timeoutMs = 20_000 } = {}) {
  const res = await fetchImpl(url, { method: "GET", signal: AbortSignal.timeout(timeoutMs) });
  if (res.status !== 402) throw new Error(`the seller answered HTTP ${res.status} to an unpaid request, not 402`);
  const header = res.headers.get("payment-required");
  if (header) {
    try {
      return JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    } catch {
      throw new Error("PAYMENT-REQUIRED header is not base64 JSON");
    }
  }
  // x402 v1 sends the challenge in the body.
  try {
    return JSON.parse(await res.text());
  } catch {
    throw new Error("402 without a readable payment challenge");
  }
}

// guard: { ledger: { spent(), add(units) }, caps?, fetchImpl? }. When set, every payment is checked
// first, and a refusal happens before kpass runs (no money can move).
export function createKpass({ bin = "kpass", timeoutMs = 180_000, sessionId = null, guard = null } = {}) {
  return {
    async execute(url, { idempotencyKey } = {}) {
      if (!idempotencyKey) throw new Error("kpass session execute needs an idempotency key");
      let network = null;
      if (guard) {
        const challenge = await readChallenge(url, { fetchImpl: guard.fetchImpl });
        const ok = checkPassportChallenge(challenge, { spent: guard.ledger.spent(), caps: guard.caps ?? PASSPORT_CAPS });
        if (ok.reason) throw new Error(`Passport guard refused before paying: ${ok.reason}`);
        guard.ledger.add(ok.units); // reserved before paying: can over-count, never under-count
        network = BASE_USDC.network;
      }
      const res = await spawnExecute({ bin, url, idempotencyKey, sessionId, timeoutMs });
      return network ? { ...res, network } : res;
    },
  };
}

function spawnExecute({ bin, url, idempotencyKey, sessionId, timeoutMs }) {
  return new Promise((resolve, reject) => {
    // --no-interactive: kpass never prompts here (the session was approved beforehand with a
    // passkey). --no-browser: it never opens a page either. --session-id pins the capped session the
    // owner approved. The idempotency key is required, so a retry can never pay twice. stderr is
    // inherited so kpass's messages stay visible.
    const args = ["session", "execute", "--method", "GET", "--url", url, "--idempotency-key", idempotencyKey];
    if (sessionId) args.push("--session-id", sessionId);
    args.push("--output", "json", "--no-interactive", "--no-browser");
    const child = spawn(bin, args, { stdio: ["inherit", "pipe", "inherit"], shell: false });
    const chunks = []; // raw bytes: decoding chunk by chunk would split multi-byte characters
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      // The payment may still settle after we stop waiting: the outcome is unknown, not failed.
      reject(Object.assign(new Error(`kpass timed out after ${timeoutMs} ms`), { outcome: "unknown" }));
    }, timeoutMs);
    child.stdout.on("data", (d) => chunks.push(d));
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(chunks).toString("utf8");
      if (code !== 0) {
        let detail = out.slice(0, 500);
        try {
          const j = JSON.parse(out);
          detail = `${j.error_code ?? "error"}: ${j.error ?? j.hint ?? ""}`.slice(0, 500);
        } catch {
          // not JSON
        }
        return reject(new Error(`kpass exited with code ${code}: ${detail}`));
      }
      resolve({ ...parseKpassOutput(out), raw: out });
    });
  });
}
