// Pure rendering helpers (no DOM). Everything that came from a seller or from SERV is escaped.
// Imported by the browser and by node tests.

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export const STATUS = {
  clean: { label: "Verified", tone: "ok", note: "Every claim matched the delivery. The seller stays in good standing." },
  dispute: { label: "Dispute", tone: "bad", note: "A claim failed against the delivery. The seller is now held." },
  unverifiable: { label: "Unverifiable", tone: "warn", note: "The promise made no count claim to check. The seller is now held." },
  refused: { label: "Stopped", tone: "muted", note: "Stopped before any payment was attempted. Nothing was paid." },
  failed: { label: "Failed", tone: "muted", note: "The payment did not complete. No settlement hash came back." },
  paid_unverified: { label: "Paid, no hash", tone: "warn", note: "The payment rail returned no PAYMENT-RESPONSE hash, so the delivery was not judged." },
  paid_unchecked: { label: "Paid, unchecked", tone: "warn", note: "Paid, but SERV could not read the promise. Not checked; the seller record is unchanged." },
  pending: { label: "Outcome unknown", tone: "warn", note: "The payment was signed but its outcome was not seen. The seller is refused until a person resolves it." },
};

export function statusChip(status) {
  const s = STATUS[status] ?? { label: status, tone: "muted" };
  return `<span class="chip tone-${s.tone}">${esc(s.label)}</span>`;
}

const TX = /^0x[0-9a-fA-F]{64}$/;

export function isTxHash(hash) {
  return typeof hash === "string" && TX.test(hash);
}

// What to say when a receipt has no valid settlement hash, consistent with its status.
export function noHashLabel(status) {
  if (status === "paid_unverified") return "paid, no hash";
  if (status === "pending") return "outcome unknown";
  if (status === "refused" || status === "failed" || status === undefined || status === null) return "not paid";
  return "no valid hash";
}

// Only a 0x + 64 hex value is ever shown as a hash.
export function txCell(hash, status) {
  if (!isTxHash(hash)) return `<span class="faint">${esc(noHashLabel(status))}</span>`;
  return `<span class="hash" title="${esc(hash)}">${esc(shortHash(hash))}</span>`;
}

// Where a payment settled, from the network the rail recorded (never guessed from the hash).
export const NETWORKS = {
  "eip155:8453": { label: "Base mainnet · USDC", explorer: "https://basescan.org/tx/" },
  "eip155:2368": { label: "Kite testnet · pieUSD", explorer: null },
};
export function networkLabel(r) {
  const n = NETWORKS[r?.payment_network];
  if (n) return n.label;
  if (r?.payment_rail === "x402-direct") return NETWORKS["eip155:2368"].label;
  return r?.payment_network ? String(r.payment_network) : "-";
}

// Full hash for the receipt detail page (same validation as txCell). A link to the explorer only
// when the network is known and has a public explorer.
export function settlementCell(r) {
  if (!isTxHash(r?.tx_hash)) return txCell(null, r?.status);
  const by = r.tx_hash_source === "operator" ? ` <span class="faint">(entered by the operator from the explorer)</span>` : "";
  const ex = NETWORKS[r.payment_network]?.explorer;
  const link = ex ? ` <a class="faint" href="${esc(ex + r.tx_hash)}" target="_blank" rel="noopener">view on explorer</a>` : "";
  return `<span class="hash">${esc(r.tx_hash)}</span><button class="copy" data-copy="${esc(r.tx_hash)}">copy</button>${link}${by}`;
}

export function shortHash(h) {
  if (!h) return "";
  return h.length > 20 ? `${h.slice(0, 10)}…${h.slice(-6)}` : h;
}

export function sellerName(origin, sellers = {}) {
  for (const [key, url] of Object.entries(sellers)) {
    try {
      if (url && new URL(url).origin === origin) return `Seller ${key.toUpperCase()}`;
    } catch {
      /* ignore bad URLs */
    }
  }
  try {
    return new URL(origin).host;
  } catch {
    return String(origin ?? "");
  }
}

export function claimedCount(r) {
  return r?.claims?.claimed_count ?? null;
}

// One row per rule for the receipt detail page.
export function ruleRows(r) {
  const failed = new Set(r?.failed ?? []);
  const c = r?.claims ?? null;
  const judged = r?.status === "clean" || r?.status === "dispute" || r?.status === "unverifiable";
  const result = (rule, claimed) => {
    if (failed.has(rule)) return "fail";
    if (!judged) return "none";
    return claimed ? "pass" : "none";
  };

  if (failed.has("shape")) {
    return [{ rule: "shape", claimed: "a JSON body with prose and rows", measured: "unreadable body", result: "fail" }];
  }

  const rows = [];
  const cc = c?.claimed_count ?? null;
  const measuredCount = c?.unique === true ? r?.unique_count : r?.count;
  rows.push({
    rule: "count",
    claimed: cc === null ? "not claimed" : `${cc}${c?.unique === true ? " unique" : ""} records`,
    measured: measuredCount == null ? "-" : `${measuredCount}${c?.unique === true ? " unique" : ""} records`,
    result: result("count", cc !== null),
  });
  rows.push({
    rule: "unique",
    claimed: c?.unique === true ? "all ids unique" : "not claimed",
    measured: r?.count == null ? "-" : `${r.unique_count} unique of ${r.count}`,
    result: result("unique", c?.unique === true),
  });
  rows.push({
    rule: "fields",
    claimed: c?.fields ? c.fields.join(", ") : "not claimed",
    measured: !c?.fields || !judged ? "-" : failed.has("fields") ? "missing in some rows" : "present in every row",
    result: result("fields", Boolean(c?.fields)),
  });
  if (c?.max_age_hours != null || failed.has("fresh")) {
    rows.push({
      rule: "fresh",
      claimed: c?.max_age_hours != null ? `within ${c.max_age_hours} h` : "not claimed",
      measured: r?.oldest_age_hours != null ? `oldest record ${r.oldest_age_hours} h old` : "no usable timestamps",
      result: result("fresh", c?.max_age_hours != null),
    });
  }
  rows.push({
    rule: "no_nulls",
    claimed: c?.no_nulls === true ? "no nulls" : "not claimed",
    measured: c?.no_nulls !== true || !judged ? "-" : failed.has("no_nulls") ? "null or empty values found" : "none found",
    result: result("no_nulls", c?.no_nulls === true),
  });
  return rows;
}

// Checks of one promise source (prefix "advertised", "schema" or "requested"), as separate rows.
// A row is only shown when it was checked: no "pass" before a verdict.
function sourceRows(r, prefix, c) {
  if (!c) return [];
  const judged = r?.status === "clean" || r?.status === "dispute" || r?.status === "unverifiable";
  const failed = new Set((r.failed ?? []).filter((f) => f.startsWith(`${prefix}:`)).map((f) => f.slice(prefix.length + 1)));
  const res = (rule) => (failed.has(rule) ? "fail" : judged ? "pass" : "none");
  const rows = [];
  if (c.claimed_count != null) rows.push({ rule: `${prefix}:count`, claimed: `${c.claimed_count}${c.unique === true ? " unique" : ""} records`, result: res("count") });
  if (c.unique === true) rows.push({ rule: `${prefix}:unique`, claimed: "all ids unique", result: res("unique") });
  if (c.fields) rows.push({ rule: `${prefix}:fields`, claimed: c.fields.join(", "), result: res("fields") });
  if (c.no_nulls === true) rows.push({ rule: `${prefix}:no_nulls`, claimed: "no nulls", result: res("no_nulls") });
  if (c.max_age_hours != null) rows.push({ rule: `${prefix}:fresh`, claimed: `within ${c.max_age_hours} h`, result: res("fresh") });
  return rows;
}

// Checks of the seller's 402 advertisement (made before payment), as separate rows.
export function advertisedRows(r) {
  return sourceRows(r, "advertised", r?.advertised_claims);
}

// Checks of the seller's own API schema (required fields, read by code before payment).
export function schemaRows(r) {
  return sourceRows(r, "schema", r?.schema_claims);
}

// Checks of the buyer's order (stated by the operator, e.g. days=3 → 3 records).
export function requestedRows(r) {
  return sourceRows(r, "requested", r?.requested_claims);
}

// The seller's own words, verbatim and escaped: what it said in the delivery and in its 402.
export function promiseHTML(r) {
  const block = (label, text, sub) =>
    text ? `<figure class="promise"><figcaption><span class="k">${esc(label)}</span><span class="faint">${esc(sub)}</span></figcaption><blockquote>${esc(text)}</blockquote></figure>` : "";
  const schema = r?.schema_claims?.fields ? `Every record must carry: ${r.schema_claims.fields.join(", ")}` : null;
  const order = r?.requested_claims?.claimed_count != null ? `${r.requested_claims.claimed_count} records` : null;
  const html =
    block("In the delivery", r?.promise, "the seller's prose, read by SERV") +
    block("In the 402 advertisement", r?.advertised, "made before any money moved") +
    block("In the seller's API schema", schema, `${r?.api_schema_url ?? "its OpenAPI document"} · required fields, read by code before payment`) +
    block("In the buyer's order", order, "stated by the operator before payment");
  return html || `<p class="dim">No promise text recorded for this receipt.</p>`;
}

export function failedTags(failed) {
  if (!failed?.length) return `<span class="faint">-</span>`;
  return `<span class="failed-list">${failed.map((f) => `<span class="rule-tag">${esc(f)}</span>`).join("")}</span>`;
}

export function receiptRow(r, state) {
  const blocked = state?.blocklist?.[r.origin];
  const name = sellerName(r.origin, state?.sellers);
  const cc = claimedCount(r);
  return `<tr>
  <td data-k="Seller"><a class="row-link" href="/app/receipt?id=${encodeURIComponent(r.id)}">${esc(name)}</a><div class="faint hash">${esc(r.origin)}</div></td>
  <td data-k="Status">${statusChip(r.status)}</td>
  <td data-k="Claimed"><span class="num">${esc(cc ?? "-")}</span></td>
  <td data-k="Counted"><span class="num">${r.count ?? "-"}</span>${r.unique_count != null ? `<div class="faint">${esc(r.unique_count)} unique</div>` : ""}</td>
  <td data-k="Failed">${failedTags(r.failed)}</td>
  <td data-k="Tx hash">${txCell(r.tx_hash, r.status)}</td>
  <td data-k="Seller record">${recordCell(blocked)}</td>
</tr>`;
}

// Mobile receipt card: leads with promised → delivered. `preview` cards (empty published console)
// carry no hash and say so.
export function receiptCard(r, state, { preview = false } = {}) {
  const tone = (STATUS[r.status] ?? { tone: "muted" }).tone;
  const name = sellerName(r.origin, state?.sellers);
  const cc = claimedCount(r);
  const uniq = r?.claims?.unique === true;
  const delivered = uniq ? r.unique_count : r.count;
  const judged = r.count != null;
  const blocked = state?.blocklist?.[r.origin];
  const tag = preview ? "div" : "a";
  const href = preview ? "" : ` href="/app/receipt?id=${encodeURIComponent(r.id)}"`;
  const nums = judged
    ? `<div class="rcard-nums">
        <div><span class="k">Promised</span><span class="big">${esc(cc ?? "-")}</span></div>
        <span class="rcard-arrow" aria-hidden="true">→</span>
        <div><span class="k">Delivered</span><span class="big ${r.failed?.length ? "tone-bad" : ""}">${delivered ?? "-"}</span>${uniq ? `<span class="sub">unique of ${esc(r.count)}</span>` : ""}</div>
      </div>`
    : `<p class="rcard-note">${esc((STATUS[r.status] ?? {}).note ?? "")}</p>`;
  const hash = preview
    ? `<span class="faint">${r.status === "refused" ? "not paid" : "settlement hash after a live run"}</span>`
    : txCell(r.tx_hash, r.status);
  return `<${tag} class="rcard bar-${tone}${preview ? " is-preview" : ""}"${href}>
    <div class="rcard-top"><span class="rcard-seller">${esc(name)}</span>${statusChip(r.status)}</div>
    ${nums}
    ${r.failed?.length ? `<div class="rcard-failed">${failedTags(r.failed)}</div>` : ""}
    <div class="rcard-foot">
      <div><span class="k">Tx hash</span>${hash}</div>
      <div><span class="k">Seller record</span>${preview ? (r.status === "clean" ? `<span class="faint">in good standing</span>` : `<span class="tone-bad">held · dispute</span>`) : recordCell(blocked)}</div>
    </div>
  </${tag}>`;
}

// What a run looks like, from the committed seller payloads. No hashes.
export const PREVIEW_RECEIPTS = [
  { id: "p1", origin: "seller-a", status: "dispute", claims: { claimed_count: 1240, unique: true }, count: 1240, unique_count: 860, failed: ["count", "unique", "no_nulls"] },
  { id: "p2", origin: "seller-a", status: "refused", failed: [] },
  { id: "p3", origin: "seller-b", status: "clean", claims: { claimed_count: 200, unique: null }, count: 200, unique_count: 200, failed: [] },
];

// Everything the Sellers page knows about one seller, derived from receipts (no network).
export function sellerSummary(state, key) {
  const url = state?.sellers?.[key] ?? null;
  let origin = null;
  try {
    origin = url ? new URL(url).origin : null;
  } catch {
    origin = null;
  }
  const mine = origin ? (state?.receipts ?? []).filter((r) => r.origin === origin) : [];
  const count = (s) => mine.filter((r) => r.status === s).length;
  const judged = mine.filter((r) => r.status === "clean" || r.status === "dispute" || r.status === "unverifiable");
  const hold = origin ? state?.blocklist?.[origin] ?? null : null;
  return {
    key,
    url,
    origin,
    hold,
    holdReceipt: hold ? mine.find((r) => r.id === hold.receipt_id) ?? null : null,
    verified: count("clean"),
    // Same definition as the console's Disputes tile: promises that failed a check. An
    // "unverifiable" hold is shown by the record banner, not counted as a dispute.
    disputes: count("dispute"),
    stopped: count("refused"),
    lastCheck: judged[judged.length - 1] ?? null,
    promise: state?.seller_labels?.[key] ?? null,
  };
}

export function sellerProfileCard(s, icons = {}) {
  const name = `Seller ${String(s.key).toUpperCase()}`;
  let banner;
  if (!s.url) banner = `<div class="record-banner tone-muted-bg"><strong>Not deployed yet</strong><span>No URL in sellers.json.</span></div>`;
  else if (s.hold)
    banner = `<div class="record-banner bad"><strong>Held · ${esc(s.hold.reason)}</strong><span>The next buy stops before any payment.${
      s.holdReceipt ? ` <a href="/app/receipt?id=${encodeURIComponent(s.holdReceipt.id)}">See the receipt</a>` : ""
    }</span></div>`;
  else banner = `<div class="record-banner ok"><strong>In good standing</strong><span>${s.verified ? "Every check so far matched the promise." : "No failed check on record."}</span></div>`;

  const lc = s.lastCheck;
  const uniq = lc?.claims?.unique === true;
  const delivered = lc ? (uniq ? lc.unique_count : lc.count) : null;
  const last = lc
    ? `<a class="last-check" href="/app/receipt?id=${encodeURIComponent(lc.id)}">
        <span class="k">Last check</span>
        <span class="lc-nums"><span class="big">${esc(lc.claims?.claimed_count ?? "-")}</span><span class="arrow" aria-hidden="true">→</span><span class="big ${lc.failed?.length ? "tone-bad" : ""}">${esc(delivered ?? "-")}</span></span>
        <span class="sub"><span>promised → delivered${uniq ? " (unique)" : ""}</span>${statusChip(lc.status)}</span>
      </a>`
    : `<div class="last-check empty-check"><span class="k">Last check</span><span class="sub">No check ${s.url ? "recorded" : "published"} yet.</span></div>`;

  return `<article class="seller seller-${esc(s.key)} profile">
    <div class="seller-top"><span class="seller-name">${esc(name)}</span>${recordChip(s.hold, Boolean(s.url))}</div>
    ${banner}
    ${s.promise ? `<p class="prose">${esc(s.promise)}</p>` : ""}
    <div class="track">
      <div class="t ${s.verified ? "t-ok" : "t-zero"}"><span class="n">${s.verified}</span><span class="l">Verified</span></div>
      <div class="t ${s.disputes ? "t-bad" : "t-zero"}"><span class="n">${s.disputes}</span><span class="l">Disputes</span></div>
      <div class="t ${s.stopped ? "t-muted" : "t-zero"}"><span class="n">${s.stopped}</span><span class="l">Stopped</span></div>
    </div>
    ${last}
    <details class="conn">
      <summary>Connection details ${icons.chevron ?? ""}</summary>
      <dl class="facts">
        <div><dt>Origin · seller record key</dt><dd><span class="hash">${esc(s.origin ?? "-")}</span></dd></div>
        <div><dt>Buyer URL</dt><dd><span class="hash">${esc(s.url ?? "not set in sellers.json")}</span></dd></div>
        <div><dt>Price</dt><dd>0.001 pieUSD per call · Kite testnet</dd></div>
      </dl>
    </details>
  </article>`;
}

// User-facing name for the internal blocklist: the seller record.
export function recordCell(entry) {
  return entry ? `<span class="tone-bad">held · ${esc(entry.reason)}</span>` : `<span class="faint">in good standing</span>`;
}

export function recordChip(entry, hasUrl = true) {
  if (entry) return `<span class="chip tone-bad">held · ${esc(entry.reason)}</span>`;
  return hasUrl ? `<span class="chip tone-ok">in good standing</span>` : `<span class="chip tone-muted">not deployed</span>`;
}

export function formatTime(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

// Everything a receipt says about how it was read: claims SERV gave that code dropped, the 402
// advertisement, trusted feeds, and how the body was hashed. Plain text; render through esc().
export function receiptNotes(r) {
  return [
    ...(r?.serv_notes ?? []).map((n) => ["Reading", n]),
    ...(r?.ad_notes ?? []).map((n) => ["402 advertisement", n]),
    ...(r?.feed_notes ?? []).map((n) => ["Trusted feed", n]),
    ...(r?.body_notes ?? []).map((n) => ["Body hash", n]),
    ...(r?.identity_notes ?? []).map((n) => ["Kite identity", n]),
    ...(r?.graph_notes ?? []).map((n) => ["SERV graph", n]),
    ...(r?.schema_notes ?? []).map((n) => ["API schema", n]),
    ...(r?.check_notes ?? []).map((n) => ["Check", n]),
    ...(r?.payment_notes ?? []).map((n) => ["Payment", n]),
  ];
}

export function receiptNotesHTML(r) {
  const notes = receiptNotes(r);
  if (!notes.length) return "";
  return `<div><dt>Notes</dt><dd><ul class="notes">${notes.map(([k, n]) => `<li><span class="k">${esc(k)}</span> ${esc(n)}</li>`).join("")}</ul></dd></div>`;
}

// A plain sentence for a receipt that did not end in a verdict. The raw error stays on the receipt;
// this says what happened to the money and what to do next.
export function plainError(r) {
  const e = String(r?.error ?? "");
  switch (r?.status) {
    case "pending":
      return "Tare could not tell whether this payment settled. The seller is refused until a person checks the payer's wallet on the network's explorer and resolves the receipt (node scripts/resolve.mjs).";
    case "paid_unverified":
      return "The payment went through but no settlement hash came back, so Tare did not judge the delivery. The seller's record is unchanged.";
    case "paid_unchecked":
      if (/resolved by operator .*: settled on-chain/.test(e)) return "The payment settled on-chain (hash found by the operator on the explorer), but no delivery was received. The seller's record is unchanged.";
      if (/^SERV_INVALID/.test(e)) return "Paid and delivered, but SERV did not return a readable answer (twice), so the seller's promise was not read. The seller's record is unchanged.";
      if (/^SERV_API/.test(e)) return "Paid and delivered, but SERV could not be reached (key, credit or network), so the promise was not read. The seller's record is unchanged.";
      return "Paid and delivered, but the promise could not be read. The seller's record is unchanged.";
    case "failed":
      if (/resolved by operator .*: no settlement/.test(e)) return "Checked on the explorer: this payment never settled. No money moved.";
      if (/host_not_in_executable_catalog|payment_target_forbidden/.test(e)) return "Kite Passport refused to pay: this seller is not in Kite's service catalog. No payment was made.";
      if (/Tare refused to sign/.test(e)) return "Tare refused to sign this payment: it was outside the spending caps or not testnet pieUSD. No payment was made.";
      if (/Passport guard refused before paying/.test(e)) return "Tare's Passport guard refused before paying: the seller's offer was outside the caps, not native USDC with the exact scheme, or no session was set. Kite Passport was never called. No payment was made.";
      if (/HTTP \d+/.test(e)) return "The seller answered with an error and no settlement hash, so Tare treats this as not paid. The seller's record is unchanged.";
      return "The payment did not complete and no settlement hash came back. The seller's record is unchanged.";
    default:
      if (r?.payment_mismatch) return "The payment Kite Passport reports differs from the offer Tare approved (see the Payment notes). The seller is held until a person checks it.";
      if (/after settlement/.test(e)) return "Paid, but the seller returned an error instead of the data. The settlement hash is kept and the seller is held.";
      return null;
  }
}

// The seller's Kite agent identity, as found in Kite Passport's public directory before payment.
export function identityCell(r) {
  const id = r?.seller_identity;
  if (id?.did) return `<span class="hash">${esc(id.did)}</span>${id.verified_tier ? ` <span class="faint">(${esc(id.verified_tier)})</span>` : ""}`;
  if (r && "seller_identity" in r && (r.identity_notes ?? []).some((n) => /not registered/.test(n))) return `<span class="faint">not registered in Kite's agent directory</span>`;
  return `<span class="faint">not checked</span>`;
}

// SERV's plain-English explanation of a dispute (written from the measured evidence; display only).
export function explanationHTML(r) {
  if (!r?.explanation) return "";
  const byGraph = (r.explanation_notes ?? []).some((n) => /verify graph/.test(n));
  const who = byGraph ? "Written by the explain step of Tare's tare-verify-delivery graph (SERV Graph Sharding)" : "Written by SERV Reasoning";
  return `<div class="card explain-card"><h2>In plain English</h2><p class="explain">${esc(r.explanation)}</p>
    <p class="faint explain-note">${who} from the numbers Tare's code measured. Code checked that every number in it is in the evidence. It does not change the verdict.</p></div>`;
}

// The SERV Graph Sharding runs behind a receipt: which graph, its run id (find it in the console's
// Runs panel), how long it took, which branch it took, and whether the verify graph agreed with code.
const int = (v) => Number.isSafeInteger(v) && v >= 0;
function tokensText(t) {
  if (!t || !(int(t.input) || int(t.output))) return `<span class="faint">-</span>`;
  return `${esc(int(t.input) ? t.input : "?")} / ${esc(int(t.output) ? t.output : "?")}`;
}
function totalsText(runs) {
  const ok = runs.filter((g) => !g.error);
  if (ok.length < 2) return "";
  const sum = (f) => ok.reduce((a, g) => a + (f(g) ?? 0), 0);
  const ms = sum((g) => (Number.isFinite(g.ms) ? g.ms : 0));
  const tin = sum((g) => (int(g.tokens?.input) ? g.tokens.input : 0));
  const tout = sum((g) => (int(g.tokens?.output) ? g.tokens.output : 0));
  return `<p class="faint">${esc(ok.length)} graph runs on this receipt: ${esc(ms)} ms, ${esc(tin)} tokens in and ${esc(tout)} out, as SERV reported them.</p>`;
}

export function graphRunsHTML(r) {
  const runs = r?.graph_runs ?? [];
  if (!runs.length) return "";
  const row = (g) => `<tr><td><code>${esc(g.graph)}</code></td><td>${g.run_id ? `<span class="hash">${esc(g.run_id)}</span>` : `<span class="faint">none</span>`}</td>
    <td>${g.error ? `<span class="faint">failed: ${esc(g.error)}</span>` : esc(g.path ?? "-")}</td>
    <td>${Number.isFinite(g.ms) ? `${esc(g.ms)} ms` : "-"}</td>
    <td>${tokensText(g.tokens)}</td></tr>`;
  const c = r.graph_check;
  // Version 2 of the verify graph sees only the delivery note and the 402 advertisement: its agreement
  // is on those promises, and the receipt must not read as if it judged the schema or the order.
  const partial = c && c.version === 2 && (r.schema_claims || r.requested_claims);
  const agree = !c ? "" : c.agrees && partial
    ? `<p class="faint">The verify graph (v2) sees only the delivery note and the 402 advertisement. On those it said ${esc(c.verdict)}${c.failed?.length ? ` (${esc(c.failed.join(", "))})` : ""}, as Tare's code does; the seller's API schema and the buyer's order were checked by Tare's code alone.</p>`
    : c.agrees
    ? `<p class="faint">The verify graph reached the same verdict as Tare's code: ${esc(c.verdict)}${c.failed?.length ? ` (${esc(c.failed.join(", "))})` : ""}.</p>`
    : `<p class="faint">The verify graph said ${esc(c.verdict ?? "nothing")}${c.failed?.length ? ` (${esc(c.failed.join(", "))})` : ""}. Tare's code verdict stands; graphs never decide.</p>`;
  const oc = r.offer_check;
  const offer = !oc
    ? ""
    : `<p class="faint">Before payment, the offer graph said ${esc(oc.pay === null ? "nothing" : oc.pay ? "pay" : "refuse")}${oc.agrees ? ", the same as Tare's payment guard" : `; Tare's payment guard said ${esc(oc.guard)}, and the guard decides`}.${
        oc.contract_notes?.length ? ` ${oc.contract_notes.map((n) => esc(n.charAt(0).toUpperCase() + n.slice(1))).join(". ")}.` : ""
      }</p>`;
  return `<div class="card graph-card"><h2>SERV graph runs</h2>
    <table class="rules"><thead><tr><th>Graph</th><th>Run id</th><th>Branch</th><th>Time</th><th>Tokens in / out</th></tr></thead><tbody>${runs.map(row).join("")}</tbody></table>${totalsText(runs)}${offer}${agree}</div>`;
}


// How the seller was chosen, when Tare shopped around in Kite's catalog first (src/shop.js).
export function shopHTML(r) {
  const s = r?.shop;
  if (!s || typeof s !== "object") return "";
  const n = (v) => (Number.isSafeInteger(v) ? v : 0);
  const money = (v) => (typeof v === "number" && Number.isFinite(v) ? `$${esc(v)}` : "-");
  const others = Array.isArray(s.others) ? s.others : [];
  const skipped = Array.isArray(s.skipped) ? s.skipped : [];
  const rows = [
    ...others.map((o) => `<tr><td>${esc(o.place)}</td><td>${esc(o.host)}</td><td>${money(o.usd)}</td><td class="faint">passed every check</td></tr>`),
    ...skipped.map((o) => `<tr><td>-</td><td>${esc(o.host)}</td><td>-</td><td class="faint">skipped: ${esc(o.why)}</td></tr>`),
  ];
  return `<div class="card shop-card"><h2>Chosen from Kite's catalog</h2>
    <p>Tare searched Kite's catalog for <strong>${esc(s.words)}</strong>, looked at ${esc(n(s.looked_at))} sellers and read each one's 402 offer without paying.
    ${esc(n(s.ranked))} passed every check (Tare's own record, Kite's record of the endpoint, the payment guard, and the price against the catalog listing).
    This seller ranked <strong>#${esc(n(s.place) || 1)}</strong>${s.listed_usd !== null && s.listed_usd !== undefined ? `, listed at ${money(s.listed_usd)}` : ""}.</p>
    ${rows.length ? `<table class="rules"><thead><tr><th>#</th><th>Other sellers</th><th>402 asks</th><th>Result</th></tr></thead><tbody>${rows.join("")}</tbody></table>` : ""}
    <p class="faint">Tare's code ranked them: cheapest first, then more clean buys on Tare's record. The SERV graphs read and cross-checked each offer; they never chose.</p></div>`;
}
