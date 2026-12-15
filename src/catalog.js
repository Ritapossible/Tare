// Kite's paid-service catalog, read through Kite's `ksearch` CLI (public reads, no credentials, no
// payment). Spawned with an argv array, never through a shell, like kpass.
//
// Everything ksearch returns is data from a public catalog: it is validated and trimmed here, and no
// catalog text ever goes to SERV (only a seller's own 402 description does, in <prose> tags).

import { spawn } from "node:child_process";

const ID = /^[0-9a-f]{24}$/;
const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const WORD = /^[\p{L}\p{N}][\p{L}\p{N} .'&/-]{0,59}$/u;
const NAME = /^[A-Za-z0-9_.-]{1,64}$/;
const STATES = new Set(["works", "untested", "broken"]);

const str = (v, max = 200) => (typeof v === "string" ? v.slice(0, max) : null);
const num = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const host = (v) => (typeof v === "string" && HOST.test(v.toLowerCase()) ? v.toLowerCase() : null);

// Search words: plain catalog nouns only ("weather forecast"). Anything else is refused before ksearch runs.
export function searchWords(words) {
  const list = (Array.isArray(words) ? words : [words]).map((w) => String(w ?? "").trim()).filter(Boolean);
  if (!list.length) throw new Error("give the kind of data to shop for, e.g. \"weather forecast\"");
  for (const w of list) if (!WORD.test(w)) throw new Error(`not a plain search word: ${JSON.stringify(w.slice(0, 40))}`);
  return list.slice(0, 6);
}

// `ksearch --output json service search …` → [{ rank, id, host, method, path, job, summary, price_usd, route, state, state_date, example }].
// A line with a malformed id or host is dropped.
export function parseSearch(json) {
  const lines = Array.isArray(json?.lines) ? json.lines : [];
  const out = [];
  for (const l of lines) {
    const id = typeof l?.id === "string" && ID.test(l.id) ? l.id : null;
    const h = host(l?.host);
    if (!id || !h) continue;
    out.push({
      rank: Number.isSafeInteger(l.rank) ? l.rank : out.length + 1,
      id,
      host: h,
      method: str(l.method, 10),
      path: str(l.path, 300),
      job: [str(l.job?.action, 40), str(l.job?.object, 160)].filter(Boolean).join(" "),
      summary: str(l.summary, 300),
      price_usd: num(l.price_usd),
      route: str(l.route, 60),
      state: STATES.has(l.state) ? l.state : "unknown",
      state_date: str(l.state_date, 10),
      example: l.example === true,
    });
  }
  return { matched: Number.isSafeInteger(json?.matched) ? json.matched : out.length, lines: out };
}

// `ksearch --output json service search --example <id>` → the card's call, inputs and record.
// The call URL must be https on the card's own host (Tare buys only from hosts in Kite's catalog).
export function parseDetail(json) {
  const id = typeof json?.id === "string" && ID.test(json.id) ? json.id : null;
  const h = host(json?.host);
  if (!id || !h) throw new Error("the catalog card has no valid id or host");
  const ex = json.example_input && typeof json.example_input === "object" ? json.example_input : {};
  const urlOk = (u) => {
    try {
      const x = new URL(u);
      return x.protocol === "https:" && x.hostname.toLowerCase() === h ? x.href : null;
    } catch {
      return null;
    }
  };
  const query = {};
  if (ex.query && typeof ex.query === "object") {
    for (const [k, v] of Object.entries(ex.query)) if (NAME.test(k) && (typeof v === "string" || typeof v === "number")) query[k] = String(v).slice(0, 200);
  }
  const facts = json.facts && typeof json.facts === "object" ? json.facts : {};
  const seen = Array.isArray(json.reply_facts?.seen) ? json.reply_facts.seen.filter((s) => typeof s === "string").map((s) => s.slice(0, 80)).slice(0, 100) : [];
  const promisedNotSeen = Array.isArray(json.reply_facts?.promised_not_seen) ? json.reply_facts.promised_not_seen.filter((s) => typeof s === "string").map((s) => s.slice(0, 80)).slice(0, 50) : [];
  return {
    id,
    host: h,
    method: str(json.method, 10),
    url: urlOk(json.url),
    example: { method: str(ex.method, 10), url: urlOk(ex.url), query, has_body: ex.body !== null && ex.body !== undefined },
    inputs: (Array.isArray(json.inputs) ? json.inputs : [])
      .filter((i) => NAME.test(String(i?.name ?? "")))
      .map((i) => ({ name: i.name, in: str(i.in, 10), required: i.required === true }))
      .slice(0, 30),
    price_usd: num(facts.price_usd),
    state: STATES.has(facts.state) ? facts.state : "unknown",
    state_date: str(facts.state_date, 10),
    state_src: str(facts.state_src, 80),
    payable_base: facts.payable_base === true,
    example_seen: facts.example === true,
    promise: str(json.promise, 80),
    seen,
    promised_not_seen: promisedNotSeen,
  };
}

// Run ksearch once → parsed JSON. Rejects on a non-zero exit, a timeout or output that is too large.
export function runKsearch(args, { bin = "ksearch", timeoutMs = 30_000, maxOutputBytes = 2 * 1024 * 1024, spawnImpl = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(bin, ["--output", "json", "--no-interactive", ...args], { stdio: ["ignore", "pipe", "ignore"], shell: false });
    const chunks = [];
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
      done(reject, new Error(`ksearch timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on("data", (d) => {
      size += d.length;
      if (size > maxOutputBytes) {
        child.kill("SIGTERM");
        return done(reject, new Error(`ksearch output is larger than ${maxOutputBytes} bytes`));
      }
      chunks.push(d);
    });
    child.on("error", (err) => done(reject, new Error(`ksearch did not start: ${err.message} (install it with the kite-discovery skill's setup script)`)));
    child.on("close", (code) => {
      const out = Buffer.concat(chunks).toString("utf8");
      let json = null;
      try {
        json = JSON.parse(out);
      } catch {
        // not JSON
      }
      if (code !== 0 || !json) return done(reject, new Error(`ksearch failed (exit ${code}): ${String(json?.error ?? out).slice(0, 200)}`));
      done(resolve, json);
    });
  });
}

// run: (args) → parsed JSON (runKsearch, or a fake in tests).
export function createCatalog({ run = (args) => runKsearch(args) } = {}) {
  return {
    async search(words, { top = 8 } = {}) {
      const n = Math.min(Math.max(Number.isSafeInteger(top) ? top : 8, 1), 20);
      return parseSearch(await run(["service", "search", ...searchWords(words), "--top", String(n)]));
    },
    async detail(id) {
      if (!ID.test(String(id))) throw new Error(`not a catalog id: ${String(id).slice(0, 40)}`);
      return parseDetail(await run(["service", "search", "--example", id]));
    },
  };
}
