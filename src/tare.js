// Production wiring: real SERV, real kpass, file store.

import { createBuyer, paymentKey } from "./buy.js";
import { withLock } from "./lock.js";
import { randomUUID } from "node:crypto";
import { createKpass, passportCapsFromEnv, checkPassportChallenge, readChallenge, kpassProfileFromEnv, PROFILES } from "./kpass.js";
import { createCatalog } from "./catalog.js";
import { shopAround } from "./shop.js";
import { createX402Direct } from "./x402direct.js";
import { readFileSync, appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { extractClaims, createServComplete } from "./serv.js";
import { fileStore } from "./store.js";
import { PROMPT_SHA256 } from "./prompt.js";
import { createFeedChecker, parseFeedList } from "./feeds.js";
import { createKiteDirectory } from "./identity.js";
import { explainReceipt } from "./explain.js";
import { graphIdsFromEnv, createGraphExtract, createGraphVerify, createGraphOffer } from "./graph.js";
import { readApiSchema } from "./delivery.js";

export const STORE_PATH = "data/store.json";

export function loadEnv() {
  try {
    process.loadEnvFile(".env");
  } catch {
    // no .env; use the real environment
  }
}

export const X402_KEY_PATH = "data/x402-testnet.key";

// Unpaid GET of the seller's 402 (header or body, no redirects, size-limited): the seller's own
// description, and the decoded challenge, which the offer graph and the payment guard then reuse, so
// the seller is read once before payment.
export async function readAdvertisement(url, { fetchImpl = globalThis.fetch, timeoutMs = 20_000 } = {}) {
  let challenge;
  try {
    challenge = await readChallenge(url, { fetchImpl, timeoutMs });
  } catch (err) {
    const m = String(err?.message ?? err);
    return { description: null, challenge: null, note: /HTTP \d+/.test(m) ? `no 402 advertisement (${m.match(/HTTP \d+/)[0]})` : m };
  }
  const d = challenge?.resource?.description ?? challenge?.accepts?.[0]?.description ?? null;
  const description = typeof d === "string" && d.trim() ? d.trim().slice(0, 500) : null;
  return { description, challenge, note: description ? null : "the 402 carries no description" };
}

// TARE_PAYMENT_RAIL: "kpass" (default, Kite Passport) or "x402-direct" (testnet key, Pieverse facilitator).
export function createRail({ rail = process.env.TARE_PAYMENT_RAIL || "kpass", store, kpassBin, keyPath = X402_KEY_PATH } = {}) {
  if (rail === "x402-direct") {
    const privateKey = readFileSync(keyPath, "utf8").trim();
    return createX402Direct({ privateKey, ledger: { spent: () => store.directSpent(), add: (u) => store.addDirectSpent(u) } });
  }
  if (rail !== "kpass") throw new Error(`unknown TARE_PAYMENT_RAIL "${rail}" (kpass or x402-direct)`);
  // TARE_KPASS_NETWORK: "mainnet" (live kpass, USDC; alias "base") or "kite-testnet" (kpass sandbox, testnet
  // pieUSD). Unset: every Passport payment is refused. The guard checks every seller's 402 first
  // (CLAUDE.md rule 7). TARE_KPASS_SESSION pins the capped session the owner approved with a passkey;
  // on Base it is required. The ledger is kept per network and session.
  const profile = kpassProfileFromEnv();
  return createKpass({
    bin: kpassBin,
    sessionId: process.env.TARE_KPASS_SESSION || null,
    guard: {
      profile,
      caps: profile?.name === "mainnet" ? passportCapsFromEnv() : profile?.caps,
      ledger: { spent: (k) => store.passportSpent(`${profile?.name}|${k}`), add: (u, k) => store.addPassportSpent(u, `${profile?.name}|${k}`) },
    },
  });
}

export function createTare({
  storePath = STORE_PATH,
  kpassBin,
  onKpassRaw,
  rail = process.env.TARE_PAYMENT_RAIL || "kpass",
  feeds = parseFeedList(process.env.TARE_FEEDS),
  payFeeds = process.env.TARE_PAY_FEEDS === "1",
  identity = process.env.TARE_KITE_DIRECTORY !== "0", // look sellers up in Kite's agent directory
  graphs = graphIdsFromEnv(), // SERV Graph Sharding: { read, verify } gr_ ids, or null to keep direct SERV calls
} = {}) {
  const store = fileStore(storePath);
  let complete; // created lazily so refused buys work without a key
  const direct = (prose) => {
    complete ??= createServComplete({ apiKey: process.env.SERV_API_KEY });
    return extractClaims(prose, { complete });
  };
  const extract = graphs?.read ? createGraphExtract({ graphId: graphs.read, apiKey: process.env.SERV_API_KEY, fallback: direct }) : direct;
  const verifyGraph = graphs?.verify ? createGraphVerify({ graphId: graphs.verify, apiKey: process.env.SERV_API_KEY, version: graphs.verifyVersion }) : null;
  // The offer graph cross-checks the Passport guard before payment (the guard alone decides), so it
  // only runs on the Passport rail.
  // It is built for USDC (its caps are in USDC units), so it runs only on the mainnet profile.
  const profile = rail === "kpass" ? kpassProfileFromEnv() : null;
  const caps = profile?.name === "mainnet" ? passportCapsFromEnv() : null;
  const sessionKey = `mainnet|${process.env.TARE_KPASS_SESSION || "(no session)"}`;
  const checkOffer =
    graphs?.offer && caps
      ? createGraphOffer({ graphId: graphs.offer, apiKey: process.env.SERV_API_KEY, caps, spent: () => store.passportSpent(sessionKey), own: (ch, { spent }) => checkPassportChallenge(ch, { spent, caps, profile }) })
      : null;
  // One rail instance pays for everything, so feed lookups and buys share the same spending caps.
  const payer = withRawLog(createRail({ rail, store, kpassBin }), onKpassRaw);
  // Paid feeds (opt-in): each lookup is a fresh payment with its own idempotency key.
  const payFetch = payFeeds ? (u) => payer.execute(u, { idempotencyKey: paymentKey(`feed|${u}|${randomUUID()}`) }) : null;
  const buyer = createBuyer({
    store,
    kpass: payer,
    extract,
    promptSha256: PROMPT_SHA256,
    paymentRail: rail,
    // TARE_FEEDS: comma-separated records.json URLs the operator chooses to trust (opt-in).
    feedCheck: feeds.length ? createFeedChecker({ feeds, payFetch }) : null,
    readAdvertisement: (u) => readAdvertisement(u),
    // TARE_API_SCHEMA=0 skips the unpaid read of the seller's /openapi.json.
    readApiSchema: process.env.TARE_API_SCHEMA === "0" ? null : (u) => readApiSchema(u),
    findIdentity: identity ? createKiteDirectory() : null,
    verifyGraph,
    checkOffer,
    explain: (receipt) => {
      complete ??= createServComplete({ apiKey: process.env.SERV_API_KEY });
      return explainReceipt(receipt, { complete });
    },
  });
  // One buy at a time, across processes too (audit B5): the lock sits beside the store.
  return { store, buy: withLock(`${storePath}.lock`, buyer.buy) };
}

// Hand every raw payment output to a logger (the CLI writes it to data/kpass_raw.log).
// Logging is best effort: a logger failure must never change the payment outcome, because a
// settled payment recorded as "failed" would lose its hash and could be paid again.
// The CLI and the live console both append raw payment output here, with the seller URL.
export const RAW_LOG_PATH = "data/kpass_raw.log";
export function appendRawLog(raw, url, path = RAW_LOG_PATH) {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `\n===== ${new Date().toISOString()} ${url ?? ""}\n${raw}\n`);
}

export function withRawLog(rail, onRaw) {
  if (!onRaw) return rail;
  const log = (text, url) => {
    try {
      onRaw(text, url);
    } catch (err) {
      console.error(`warning: could not write the raw payment log: ${err?.message ?? err}`);
    }
  };
  return {
    ...rail,
    async execute(url, opts) {
      let res;
      try {
        res = await rail.execute(url, opts);
      } catch (err) {
        log(`ERROR: ${err?.message ?? err}`, url);
        throw err;
      }
      log(res.raw, url);
      return res;
    },
  };
}

// Shop around in Kite's catalog before buying (src/shop.js). Reads only: nothing is paid. Sellers are
// judged as Tare would pay them on mainnet: the Passport guard with the mainnet profile and caps, and
// the session's spend so far when a session is pinned. Graphs run when their ids are set.
export function createShopper({ storePath = STORE_PATH, graphs = graphIdsFromEnv(), catalog = createCatalog(), fetchImpl } = {}) {
  const store = fileStore(storePath);
  const profile = PROFILES.mainnet;
  const caps = passportCapsFromEnv();
  const session = process.env.TARE_KPASS_SESSION || "(no session)";
  const spent = () => store.passportSpent(`mainnet|${session}`);
  const guard = (ch) => checkPassportChallenge(ch, { spent: spent(), caps, profile });
  let complete;
  const direct = (prose) => {
    complete ??= createServComplete({ apiKey: process.env.SERV_API_KEY });
    return extractClaims(prose, { complete });
  };
  const apiKey = process.env.SERV_API_KEY;
  const extract = graphs?.read && apiKey ? createGraphExtract({ graphId: graphs.read, apiKey, fallback: direct, source: "advertisement" }) : null;
  const checkOffer = graphs?.offer && apiKey ? createGraphOffer({ graphId: graphs.offer, apiKey, caps, spent, own: (ch, { spent: s }) => checkPassportChallenge(ch, { spent: s, caps, profile }) }) : null;
  return {
    store,
    shop: (args) => shopAround(args, { catalog, store, readAdvertisement: (u) => readAdvertisement(u, fetchImpl ? { fetchImpl } : {}), guard, checkOffer, extract }),
  };
}
