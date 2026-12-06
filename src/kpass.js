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
// The guard (CLAUDE.md rule 7): before kpass runs, Tare reads the seller's unpaid 402 itself and
// refuses unless EVERY payment option is the one asset Tare allows on the chosen network (USDC on
// Base when live, testnet pieUSD on Kite testnet in sandbox), each within the per-call cap, and the
// session's ledger stays within the total cap. Live payments need the session the owner approved with
// a passkey (TARE_KPASS_SESSION); Kite enforces that session's own caps as a second line. After
// paying, what kpass reports it paid (network, asset, amount, session) is checked against the offer
// the guard approved; any difference is written on the receipt and the seller is held.

import { spawn } from "node:child_process";
import { TX_HASH } from "./txhash.js";
import { sellerFetch, readText, LIMITS } from "./http.js";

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
  const str = (v) => (typeof v === "string" && v ? v : null);
  const out = {
    status,
    paymentHash,
    amountUnits: str(j.payment.amount) ?? (Number.isSafeInteger(j.payment.amount) ? String(j.payment.amount) : null),
    paidNetwork: str(j.payment.network) ?? str(j.x402?.network),
    paidAsset: str(j.payment.asset),
    sessionId: str(j.session_id),
    allowanceId: str(j.allowance_id),
  };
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

// ---------- the guard ----------

export const BASE_USDC = { network: "eip155:8453", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 };
export const KITE_TESTNET_PIEUSD = { network: "eip155:2368", asset: "0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A", decimals: 18 };
// Owner's decision (6 Dec 2026): at most $0.02 per call; the session the owner approves holds $0.15.
export const PASSPORT_CAPS = { perCall: 20_000n, total: 150_000n }; // atomic USDC units, per session
const HARD_TOTAL = 300_000n; // CLAUDE.md rule 7: never above $0.30 per session, whatever the environment says
const PIE = 10n ** 18n;

// Native USDC deployments (6 decimals each, so raw units are the same dollars on every one). A seller
// may offer several of them; kpass picks which one it pays.
export const MAINNET_USDC = [
  BASE_USDC,
  { network: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", asset: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
  { network: "eip155:1", asset: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6 },
  { network: "eip155:10", asset: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", decimals: 6 },
  { network: "eip155:137", asset: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", decimals: 6 },
  { network: "eip155:42161", asset: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", decimals: 6 },
  { network: "eip155:43114", asset: "0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E", decimals: 6 },
];

// TARE_KPASS_NETWORK picks one profile. There is no default: an unset network refuses every
// Passport payment, so nothing reaches mainnet by accident (testnet by default, rule 7).
//   mainnet: every option must be native USDC (above) within $0.02, and one must be exact USDC on
//            Base; a pinned session is required.
//   kite-testnet: every option must be testnet pieUSD on Kite testnet within 0.05.
export const PROFILES = {
  mainnet: { name: "mainnet", assets: MAINNET_USDC, required: BASE_USDC, label: "native USDC on a known network", caps: PASSPORT_CAPS, requireSession: true },
  "kite-testnet": { name: "kite-testnet", assets: [KITE_TESTNET_PIEUSD], required: KITE_TESTNET_PIEUSD, label: "testnet pieUSD on Kite testnet (eip155:2368)", caps: { perCall: (5n * PIE) / 100n, total: PIE }, requireSession: false },
};
const PROFILE_ALIASES = { base: "mainnet" };

export function kpassProfileFromEnv(env = process.env) {
  const raw = String(env.TARE_KPASS_NETWORK ?? "").trim();
  if (!raw) return null;
  const v = PROFILE_ALIASES[raw] ?? raw;
  if (!Object.hasOwn(PROFILES, v)) throw new Error(`TARE_KPASS_NETWORK must be "mainnet" (alias "base") or "kite-testnet", not "${raw}"`);
  return PROFILES[v];
}

// Network names kpass or a seller may use → CAIP-2.
const NETWORK_ALIASES = { base: "eip155:8453", "base-mainnet": "eip155:8453", "kite-testnet": "eip155:2368", kite_testnet: "eip155:2368" };
export function normNetwork(n) {
  if (typeof n !== "string" || !n) return null;
  const v = n.trim().toLowerCase();
  if (NETWORK_ALIASES[v]) return NETWORK_ALIASES[v];
  return /^[a-z0-9-]{3,16}:[a-z0-9-]{1,64}$/i.test(n.trim()) ? n.trim() : null;
}

// TARE_PASSPORT_MAX_PER_CALL / TARE_PASSPORT_MAX_TOTAL in dollars; they can only lower the Base caps.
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

// The allowed asset an offer is for, or null.
const assetOf = (a, profile) => {
  const net = normNetwork(a?.network);
  const asset = typeof a?.asset === "string" ? a.asset.toLowerCase() : null;
  return profile.assets.find((x) => x.network === net && x.asset.toLowerCase() === asset) ?? null;
};

// The decoded 402 challenge → { offer, units } or { reason }. Pure: tested without a network.
// kpass picks the option it pays, not Tare, so EVERY option must be an allowed asset (only then do raw
// units mean the same money) with the exact scheme, within the per-call cap; one must be the
// profile's required asset (USDC on Base). The amount reserved is the largest option.
export function checkPassportChallenge(challenge, { spent = 0n, caps = PASSPORT_CAPS, profile = PROFILES.mainnet } = {}) {
  const accepts = Array.isArray(challenge?.accepts) ? challenge.accepts : [];
  if (!accepts.length) return { reason: "the seller's 402 lists no payment options" };
  let offer = null;
  let units = -1n;
  for (const a of accepts) {
    const where = String(a?.network ?? "?").slice(0, 40);
    if (a?.scheme !== "exact" || !assetOf(a, profile)) return { reason: `the seller offers a payment option that is not ${profile.label} with the exact scheme (${String(a?.scheme ?? "?").slice(0, 20)} on ${where}); Tare pays only when every option is` };
    const n = amountOf(a);
    if (n === null) return { reason: `a payment option on ${where} has no readable amount` };
    if (n > caps.perCall) return { reason: `a payment option asks ${n} units on ${where}, above the per-call cap of ${caps.perCall}` };
    if (n > units) units = n;
    if (!offer && assetOf(a, profile) === profile.required) offer = a;
  }
  if (!offer) return { reason: `the seller does not offer exact ${profile.required === BASE_USDC ? "USDC on Base (eip155:8453)" : profile.label}` };
  if (spent + units > caps.total) {
    return { reason: `this payment (${units} units) would take this session's spend to ${spent + units}, above the total cap of ${caps.total}` };
  }
  return { offer, units };
}

// Unpaid GET of the seller URL → the decoded payment challenge, or throws. Reads the PAYMENT-REQUIRED
// header (x402 v2) or the body (v1). No redirects; at most LIMITS.challenge bytes.
export async function readChallenge(url, { fetchImpl = globalThis.fetch, timeoutMs = 20_000 } = {}) {
  const res = await sellerFetch(url, { fetchImpl, timeoutMs });
  if (res.status !== 402) throw new Error(`the seller answered HTTP ${res.status} to an unpaid request, not 402`);
  const header = res.headers.get("payment-required");
  if (header) {
    if (header.length > LIMITS.challenge) throw new Error("PAYMENT-REQUIRED header is too large");
    try {
      return JSON.parse(Buffer.from(header, "base64").toString("utf8"));
    } catch {
      throw new Error("PAYMENT-REQUIRED header is not base64 JSON");
    }
  }
  try {
    return JSON.parse(await readText(res, LIMITS.challenge, "the 402 body"));
  } catch (err) {
    if (err?.code === "TOO_LARGE") throw err;
    throw new Error("402 without a readable payment challenge");
  }
}

export class GuardRefusal extends Error {
  constructor(reason) {
    super(`Passport guard refused before paying: ${reason}`);
    this.stage = "guard"; // nothing was paid and kpass never ran
  }
}

// guard: { profile, caps?, ledger: { spent(sessionKey), add(units, sessionKey) }, fetchImpl? }.
// With a guard, prepare() runs before any money moves (and before Tare writes a pending receipt), and
// execute() pays only a prepared offer, then checks what kpass says it paid against it.
export function createKpass({ bin = "kpass", timeoutMs = 180_000, sessionId = null, guard = null, maxOutputBytes = 32 * 1024 * 1024 } = {}) {
  const sessionKey = sessionId ?? "(no session)";

  async function prepare(url, { challenge = null } = {}) {
    if (!guard) return null;
    const profile = guard.profile;
    if (!profile) throw new GuardRefusal('TARE_KPASS_NETWORK is not set ("mainnet" for USDC through a live Passport session, "kite-testnet" for testnet pieUSD)');
    if (profile.requireSession && !sessionId) throw new GuardRefusal("no Kite Passport session is pinned (TARE_KPASS_SESSION); mainnet payments need a session the owner approved with a passkey");
    let ch = challenge;
    if (!ch) {
      try {
        ch = await readChallenge(url, { fetchImpl: guard.fetchImpl });
      } catch (err) {
        throw new GuardRefusal(err?.message ?? String(err));
      }
    }
    const caps = guard.caps ?? profile.caps;
    const ok = checkPassportChallenge(ch, { spent: guard.ledger.spent(sessionKey), caps, profile });
    if (ok.reason) throw new GuardRefusal(ok.reason);
    return { offer: ok.offer, units: ok.units, offers: ch.accepts, profile };
  }

  // What kpass reports it paid vs what the guard approved. → { network, notes, mismatch }.
  function reconcile(res, prepared) {
    const notes = [];
    let mismatch = false;
    const network = normNetwork(res.paidNetwork);
    if (!res.paymentHash) return { network, notes, mismatch };
    if (!network) notes.push("kpass did not report the network it paid on");
    if (!prepared) return { network, notes, mismatch };
    const { profile, units, offers = [] } = prepared;
    const approved = network ? offers.find((a) => normNetwork(a?.network) === network) : null;
    if (network && !approved) {
      mismatch = true;
      notes.push(`kpass paid on ${network}, which was not among the options the guard approved`);
    }
    const want = network ? profile.assets.find((x) => x.network === network) : null;
    if (res.paidAsset && want && !/^[A-Z]{2,10}$/.test(res.paidAsset) && res.paidAsset.toLowerCase() !== want.asset.toLowerCase()) {
      mismatch = true;
      notes.push(`kpass paid in asset ${res.paidAsset.slice(0, 66)}, not ${want.asset}`);
    }
    const paid = typeof res.amountUnits === "string" && /^\d{1,30}$/.test(res.amountUnits) ? BigInt(res.amountUnits) : null;
    if (paid === null) notes.push("kpass did not report the amount it paid");
    else if (paid > (approved ? amountOf(approved) ?? units : units)) {
      mismatch = true;
      notes.push(`kpass paid ${paid} units; the guard approved at most ${approved ? amountOf(approved) ?? units : units}`);
      if (paid > units) guard.ledger.add(paid - units, sessionKey); // the ledger follows what was paid
    }
    if (sessionId && res.sessionId && res.sessionId !== sessionId) {
      mismatch = true;
      notes.push(`kpass paid from session ${res.sessionId.slice(0, 80)}, not the pinned session`);
    }
    if (res.allowanceId) {
      mismatch = true;
      notes.push("kpass paid from the account allowance, not from the pinned session");
    }
    return { network, notes, mismatch };
  }

  return {
    prepare,
    async execute(url, { idempotencyKey, prepared = null } = {}) {
      if (!idempotencyKey) throw new Error("kpass session execute needs an idempotency key");
      let p = prepared;
      if (guard && !p) p = await prepare(url);
      if (p) guard.ledger.add(p.units, sessionKey); // reserved before paying: can over-count, never under-count
      const res = await spawnExecute({ bin, url, idempotencyKey, sessionId, timeoutMs, maxOutputBytes });
      const r = reconcile(res, p);
      return { ...res, network: r.network, paymentNotes: r.notes, paymentMismatch: r.mismatch };
    },
  };
}

// kpass error codes that mean it refused before submitting any payment. Anything else after kpass
// started (an unknown code, output that is not JSON) may have paid: the outcome is unknown, so the
// receipt stays pending and the seller is refused until a person checks (audit B6).
const PRE_PAYMENT = /forbidden|not_registered|not_found|expired|invalid|validation|unauthori[sz]ed|unauthenticated|mismatch|insufficient|denied|rejected|policy|exceed|not_in_|missing|required|unsupported|sandbox|no_session|inactive|revoked/i;

function spawnExecute({ bin, url, idempotencyKey, sessionId, timeoutMs, maxOutputBytes }) {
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
    let size = 0;
    let settled = false;
    const done = (fn, v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(v);
    };
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      // The payment may still settle after we stop waiting: the outcome is unknown, not failed.
      done(reject, Object.assign(new Error(`kpass timed out after ${timeoutMs} ms`), { outcome: "unknown" }));
    }, timeoutMs);
    child.stdout.on("data", (d) => {
      size += d.length;
      if (size > maxOutputBytes) {
        child.kill("SIGTERM");
        return done(reject, Object.assign(new Error(`kpass output is larger than ${maxOutputBytes} bytes`), { outcome: "unknown" }));
      }
      chunks.push(d);
    });
    child.on("error", (err) => done(reject, err)); // kpass never started: nothing was paid
    child.on("close", (code) => {
      const out = Buffer.concat(chunks).toString("utf8");
      if (code !== 0) {
        let detail = out.slice(0, 500);
        let errorCode = null;
        try {
          const j = JSON.parse(out);
          errorCode = typeof j.error_code === "string" ? j.error_code : null;
          detail = `${j.error_code ?? "error"}: ${j.error ?? j.hint ?? ""}`.slice(0, 500);
        } catch {
          // not JSON
        }
        const err = new Error(`kpass exited with code ${code}: ${detail}`);
        if (!(errorCode && PRE_PAYMENT.test(errorCode))) err.outcome = "unknown";
        return done(reject, err);
      }
      done(resolve, { ...parseKpassOutput(out), raw: out });
    });
  });
}
