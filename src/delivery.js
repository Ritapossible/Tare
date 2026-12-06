// Real sellers. Tare's own demo sellers send {prose, rows}; a seller in Kite's catalog sends whatever
// JSON its API returns. This module finds the records in such a body, and reads two promises that do
// not come from prose at all:
//
// - the seller's own API schema (its published OpenAPI document): the fields every record must carry,
//   read by code, verbatim, before any money moves;
// - the buyer's order: what the operator asked for (e.g. days=3 → 3 records), stated by the operator.
//
// Neither goes through a model. Code reads them; check() measures the rows against them.

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// The records in a JSON body: the longest array of objects (shallowest wins a tie, depth ≤ 5).
// No such array and the body is an object → that object is the one record. Returns { rows, path }
// with path as a list of keys ([] = the body itself), or null when the body has no records at all.
export function findRecords(data, { maxDepth = 5 } = {}) {
  let best = null;
  const visit = (v, path) => {
    if (path.length > maxDepth) return;
    if (Array.isArray(v)) {
      if (v.length && v.every(isObject) && (!best || v.length > best.rows.length || (v.length === best.rows.length && path.length < best.path.length))) {
        best = { rows: v, path };
      }
      return; // records inside records are fields, not more records
    }
    if (isObject(v)) for (const [k, x] of Object.entries(v)) visit(x, [...path, k]);
  };
  visit(data, []);
  if (best) return best;
  if (isObject(data)) return { rows: [data], path: [] };
  return null;
}

// A paid body → { kind: "tare", prose, rows } | { kind: "json", prose: null, rows, path } | null.
export function parseDelivery(bodyText) {
  let data;
  try {
    data = JSON.parse(bodyText);
  } catch {
    return null;
  }
  if (isObject(data) && typeof data.prose === "string" && Array.isArray(data.rows) && data.rows.every(isObject)) {
    return { kind: "tare", prose: data.prose, rows: data.rows, path: ["rows"] };
  }
  const found = findRecords(data);
  if (!found) return null;
  return { kind: "json", prose: null, rows: found.rows, path: found.path };
}

// The fields of the example record a seller publishes in its 402 (x402 "bazaar" extension,
// extensions.bazaar.info.output.example), or null. Every key that appears in any example record.
export function exampleFields(challenge) {
  const ex = challenge?.extensions?.bazaar?.info?.output?.example;
  if (ex === undefined || ex === null) return null;
  const found = findRecords(ex);
  if (!found) return null;
  const keys = new Set();
  for (const r of found.rows) for (const k of Object.keys(r)) if (k.length <= 100) keys.add(k);
  return keys.size ? [...keys].slice(0, 100) : null;
}

// ---------- the seller's API schema ----------

function resolveRef(doc, schema, seen = new Set()) {
  let s = schema;
  while (isObject(s) && typeof s.$ref === "string") {
    if (seen.has(s.$ref) || !s.$ref.startsWith("#/")) return null;
    seen.add(s.$ref);
    s = s.$ref.slice(2).split("/").reduce((o, k) => (isObject(o) ? o[k.replace(/~1/g, "/").replace(/~0/g, "~")] : undefined), doc);
  }
  // A nullable wrapper (anyOf: [X, {type: null}]) is X.
  if (isObject(s) && Array.isArray(s.anyOf)) {
    const real = s.anyOf.filter((x) => !(isObject(x) && x.type === "null"));
    if (real.length === 1) return resolveRef(doc, real[0], seen);
  }
  return isObject(s) ? s : null;
}

// The 200 JSON response schema the seller documents for GET <url>, or null.
export function responseSchema(doc, url) {
  if (!isObject(doc?.paths)) return null;
  const path = new URL(url).pathname;
  const op = doc.paths[path]?.get;
  const content = op?.responses?.["200"]?.content;
  const media = content?.["application/json"] ?? Object.values(content ?? {})[0];
  return media?.schema ? resolveRef(doc, media.schema) : null;
}

// The fields the schema says every record at `recordsPath` must carry (its `required` list), or null.
export function requiredFields(doc, schema, recordsPath) {
  let s = resolveRef(doc, schema);
  for (const key of recordsPath) {
    s = resolveRef(doc, s?.properties?.[key]);
    if (!s) return null;
  }
  if (s?.type === "array" || s?.items) s = resolveRef(doc, s.items);
  if (!s || !Array.isArray(s.required)) return null;
  const fields = s.required.filter((f) => typeof f === "string" && f.length);
  return fields.length ? fields : null;
}

// Unpaid read of <origin>/openapi.json before payment. → { url, doc, schema } or { url, note }.
export async function readApiSchema(url, { fetchImpl = globalThis.fetch, timeoutMs = 15_000 } = {}) {
  const src = `${new URL(url).origin}/openapi.json`;
  let res;
  try {
    res = await fetchImpl(src, { method: "GET", signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    return { url: src, note: `no API schema read (${err?.message ?? err})` };
  }
  if (res.status !== 200) return { url: src, note: `the seller publishes no API schema (HTTP ${res.status} at /openapi.json)` };
  let doc;
  try {
    doc = JSON.parse(await res.text());
  } catch {
    return { url: src, note: "the seller's /openapi.json is not JSON" };
  }
  const schema = responseSchema(doc, url);
  if (!schema) return { url: src, note: `the seller's API schema documents no JSON response for GET ${new URL(url).pathname}` };
  return { url: src, doc, schema };
}
