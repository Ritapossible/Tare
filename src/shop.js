// Shop around before paying: find sellers of a kind of data in Kite's catalog, read each one's free
// 402 offer, and rank the ones Tare would pay. Nothing is paid here.
//
// Code decides every step: Tare's hold list, Kite's own record of the endpoint, the Passport guard on
// the seller's 402, and a price check against the catalog listing. The SERV graphs read and
// cross-check: tare-check-offer runs on every offer that was read (its answer is compared with the
// guard's, never applied) and tare-read-claims reads each ranked seller's own 402 description into
// claims (shown, and kept for the buy; never used to rank). No catalog text goes to SERV.

import { originOf } from "./buy.js";

const NAME = /^[A-Za-z0-9_.-]{1,64}$/;
const SLOT = /[:{]([A-Za-z0-9_]+)\}?/g;
const usdUnits = (usd) => (typeof usd === "number" && Number.isFinite(usd) ? BigInt(Math.round(usd * 1e6)) : null);
const usd = (units) => (units === null || units === undefined ? null : Number(units) / 1e6);

// The URL Tare would buy, from the card's verified example with the buyer's values put in where this
// seller takes them. → { url, used, unused } or { reason }.
export function callUrl(detail, values = {}) {
  const method = String(detail.example?.method ?? detail.method ?? "").toUpperCase();
  if (method !== "GET") return { reason: `a ${method || "non-GET"} endpoint; Tare buys with GET only` };
  if (detail.example?.has_body) return { reason: "the call needs a request body; Tare buys with GET only" };
  const base = detail.example?.url ?? detail.url;
  if (!base) return { reason: "the catalog card has no https URL on its own host" };
  const u = new URL(base);
  for (const [k, v] of Object.entries(values)) if (!NAME.test(k) || typeof v !== "string" || v.length > 200) return { reason: `bad value ${k}` };
  const used = [];
  // Path slots (:id or {id}) only from the buyer's values: never guessed.
  let path = decodeURIComponent(u.pathname);
  let missing = null;
  path = path.replace(SLOT, (m, name) => {
    if (values[name] === undefined) {
      missing ??= name;
      return m;
    }
    used.push(name);
    return encodeURIComponent(values[name]);
  });
  if (missing) return { reason: `the path needs "${missing}", which you did not give` };
  u.pathname = path;
  const example = { ...(detail.example?.query ?? {}) };
  for (const [k, v] of [...u.searchParams]) example[k] ??= v;
  const given = Object.keys(values).filter((k) => !used.includes(k));
  // No values given: the card's own verified example, said so. Values given: only those, never mixed
  // with the example's (city=Tokyo next to your lat/lon would leave the seller to pick one).
  if (!given.length && !used.length) {
    u.search = new URLSearchParams(example).toString();
    return { url: u.href, used, unused: [], example: true };
  }
  const takes = new Set([...Object.keys(example), ...(detail.inputs ?? []).filter((i) => i.in === "query").map((i) => i.name)]);
  const query = {};
  for (const k of given) {
    if (takes.has(k)) {
      query[k] = values[k];
      used.push(k);
    }
  }
  for (const i of detail.inputs ?? []) if (i.required && i.in === "query" && query[i.name] === undefined) return { reason: `the seller needs "${i.name}", which you did not give` };
  u.search = new URLSearchParams(query).toString();
  return { url: u.href, used, unused: Object.keys(values).filter((k) => !used.includes(k)), example: false };
}

// Ranked first: cheapest offer; then more clean buys on Tare's own record; then the catalog's order.
export function rankOrder(a, b) {
  return (a.units < b.units ? -1 : a.units > b.units ? 1 : 0) || b.record.clean - a.record.clean || a.catalog.rank - b.catalog.rank;
}

// Tare's own receipts for this origin.
export function recordOf(store, origin) {
  const mine = store.receipts().filter((r) => r.origin === origin);
  const hold = store.blockEntry(origin);
  return {
    buys: mine.filter((r) => r.status !== "refused").length,
    clean: mine.filter((r) => r.status === "clean").length,
    disputes: mine.filter((r) => r.status === "dispute" || r.status === "unverifiable").length,
    held: hold ? String(hold.reason ?? "held") : null,
  };
}

async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

// deps = { catalog, store, readAdvertisement(url), guard(challenge) → { units } | { reason },
//          checkOffer?(…) (createGraphOffer), extract?(prose, { source }) (createGraphExtract), now? }
// → { words, values, expect_count, matched, candidates: [...], best, ranked, notes }
export async function shopAround({ words, values = {}, expectCount = null, top = 8, concurrency = 4 }, deps) {
  const { catalog, store, readAdvertisement, guard, checkOffer = null, extract = null, now = () => new Date().toISOString() } = deps;
  const found = await catalog.search(words, { top });

  const candidates = await inBatches(found.lines, concurrency, async (line) => {
    const c = {
      id: line.id,
      host: line.host,
      origin: `https://${line.host}`,
      catalog: { rank: line.rank, job: line.job, summary: line.summary, price_usd: line.price_usd, state: line.state, state_date: line.state_date, example: line.example },
      url: null,
      status: "skipped",
      why: null,
      units: null,
      offer: null,
      offer_check: null,
      advertised: null,
      claims: null,
      read_notes: [],
      graph_runs: [],
      notes: [],
      record: recordOf(store, `https://${line.host}`),
    };
    const skip = (why) => Object.assign(c, { status: "skipped", why });
    // 1. Tare's own record: a held seller is never offered (and never reaches kpass).
    if (c.record.held) return skip(`held by Tare (${c.record.held})`);
    // 2. Kite's record of the endpoint: only ones whose last real call worked.
    if (line.state !== "works") return skip(`Kite's catalog lists it as ${line.state}`);
    let detail;
    try {
      detail = await catalog.detail(line.id);
    } catch (err) {
      return skip(`catalog card unreadable: ${String(err?.message ?? err).slice(0, 120)}`);
    }
    if (detail.host !== line.host) return skip("the catalog card names another host");
    if (!detail.payable_base) return skip("does not take USDC on Base");
    if (detail.promised_not_seen.length) c.notes.push(`the catalog lists fields not seen in a real reply: ${detail.promised_not_seen.slice(0, 5).join(", ")}`);
    const call = callUrl(detail, values);
    if (!call.url) return skip(call.reason);
    c.url = call.url;
    if (call.example) c.notes.push("no values given: this is the catalog's own example call");
    if (originOf(call.url) !== c.origin) return skip("the call URL is not on the catalog host");
    // A seller that cannot take every value the buyer gave would answer a different question (the
    // card's example values instead): not this order.
    if (call.unused.length) return skip(`does not take ${call.unused.join(", ")}, so it would not answer your order`);
    // 3. The seller's own 402, read without paying.
    const ad = await readAdvertisement(call.url);
    if (!ad.challenge) return skip(`no 402 offer: ${ad.note ?? "unreadable"}`);
    const mine = guard(ad.challenge);
    c.offer = mine.reason ? { pay: false, reason: mine.reason } : { pay: true, units: String(mine.units), usd: usd(mine.units) };
    // 4. The offer graph cross-checks the guard on every offer read (compared, never applied).
    if (checkOffer) {
      const g = await checkOffer({ url: call.url, challenge: ad.challenge, orderCount: expectCount });
      if (g.graph_run) c.graph_runs.push(g.graph_run);
      c.offer_check = g.offer_check;
      c.notes.push(...(g.notes ?? []));
    }
    if (mine.reason) return skip(`the payment guard refuses: ${mine.reason}`);
    // 5. Price: asking more than Kite's catalog lists is a reason not to pay this one.
    const listed = usdUnits(line.price_usd);
    if (listed !== null && mine.units > listed) return skip(`asks $${usd(mine.units)} in its 402, Kite's catalog lists $${line.price_usd}`);
    c.units = mine.units;
    c.status = "ranked";
    c.advertised = ad.description;
    // 6. The seller's own words, read into claims by the read graph (shown and kept; not ranked on).
    if (extract && ad.description) {
      try {
        const r = await extract(ad.description, { source: "advertisement" });
        c.claims = r.claims ?? null;
        c.read_notes = r.notes ?? [];
        if (r.graph_run) c.graph_runs.push(r.graph_run);
      } catch (err) {
        c.read_notes = [`could not read the description: ${String(err?.message ?? err).slice(0, 160)}`];
      }
    }
    if (expectCount !== null && Number.isInteger(c.claims?.claimed_count) && c.claims.claimed_count !== expectCount) {
      c.notes.push(`its description says ${c.claims.claimed_count} records; you ordered ${expectCount}`);
    }
    return c;
  });

  const ranked = candidates.filter((c) => c.status === "ranked").sort(rankOrder);
  ranked.forEach((c, i) => (c.place = i + 1));
  const best = ranked[0] ?? null;
  return {
    at: now(),
    words: Array.isArray(words) ? words : [words],
    values,
    expect_count: expectCount,
    matched: found.matched,
    candidates: candidates.map((c) => ({ ...c, units: c.units === null ? null : String(c.units) })),
    ranked: ranked.length,
    best: best ? { id: best.id, host: best.host, url: best.url, usd: best.offer.usd } : null,
    graph_runs: candidates.reduce((n, c) => n + c.graph_runs.length, 0),
  };
}

// What a receipt keeps about how its seller was chosen (no catalog prose).
export function shopSummary(result) {
  if (!result?.best) return null;
  const chosen = result.candidates.find((c) => c.id === result.best.id);
  return {
    words: result.words.join(" "),
    at: result.at,
    looked_at: result.candidates.length,
    ranked: result.ranked,
    place: chosen?.place ?? 1,
    catalog_id: result.best.id,
    catalog_state: chosen?.catalog.state ?? null,
    listed_usd: chosen?.catalog.price_usd ?? null,
    skipped: result.candidates.filter((c) => c.status === "skipped").map((c) => ({ host: c.host, why: c.why })).slice(0, 20),
    others: result.candidates
      .filter((c) => c.status === "ranked" && c.id !== result.best.id)
      .map((c) => ({ host: c.host, usd: c.offer?.usd ?? null, place: c.place }))
      .sort((a, b) => a.place - b.place)
      .slice(0, 10),
  };
}
