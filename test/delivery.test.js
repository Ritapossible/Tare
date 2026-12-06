import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findRecords, parseDelivery, requiredFields, responseSchema, readApiSchema } from "../src/delivery.js";
import { createBuyer } from "../src/buy.js";
import { memoryStore } from "../src/store.js";

// A trimmed copy of a real catalog seller's published /openapi.json (schemas only, no data).
const DOC = JSON.parse(readFileSync(new URL("./fixtures/weather-openapi.json", import.meta.url), "utf8"));
const W_URL = "https://weather.example.test/weather/forecast?city=Tokyo&days=3";
const DAY_FIELDS = ["date", "condition", "weather_code", "temp_max_c", "temp_min_c", "precipitation_mm", "precipitation_probability_pct", "wind_max_kmh"];

const day = (date, extra = {}) => ({
  date, condition: "Clear", weather_code: 0, temp_max_c: 14.2, temp_min_c: 6.1,
  precipitation_mm: 0, precipitation_probability_pct: 5, wind_max_kmh: 11.3, ...extra,
});
const forecast = (days) => JSON.stringify({ city: "Tokyo", country: "Japan", latitude: 35.69, longitude: 139.69, days });

test("findRecords: the longest array of objects, and its path", () => {
  const r = findRecords({ meta: { pages: [{ a: 1 }] }, data: { items: [{ id: 1 }, { id: 2 }] } });
  assert.deepEqual(r.path, ["data", "items"]);
  assert.equal(r.rows.length, 2);
});

test("findRecords: a tie goes to the shallowest array; nested arrays inside records are fields", () => {
  const r = findRecords({ a: [{ x: [{ y: 1 }, { y: 2 }, { y: 3 }] }], b: { c: [{ z: 1 }] } });
  assert.deepEqual(r.path, ["a"]);
});

test("findRecords: a lone object is one record; scalars and arrays of scalars are none", () => {
  assert.deepEqual(findRecords({ price: 1 }), { rows: [{ price: 1 }], path: [] });
  assert.equal(findRecords([1, 2, 3]), null);
  assert.equal(findRecords("text"), null);
});

test("parseDelivery: Tare's own {prose, rows}, a real seller's JSON, and non-JSON", () => {
  assert.equal(parseDelivery(JSON.stringify({ prose: "two rows", rows: [{ id: 1 }, { id: 2 }] })).kind, "tare");
  const w = parseDelivery(forecast([day("2026-12-06"), day("2026-12-07")]));
  assert.equal(w.kind, "json");
  assert.equal(w.prose, null);
  assert.deepEqual(w.path, ["days"]);
  assert.equal(w.rows.length, 2);
  assert.equal(parseDelivery("<html>"), null);
});

test("responseSchema + requiredFields: the seller's own required fields for the records found", () => {
  const schema = responseSchema(DOC, W_URL);
  assert.ok(schema?.properties?.days);
  assert.deepEqual(requiredFields(DOC, schema, ["days"]), DAY_FIELDS);
  assert.deepEqual(requiredFields(DOC, schema, []), ["city", "country", "latitude", "longitude", "days"]);
  assert.equal(requiredFields(DOC, schema, ["nope"]), null);
  assert.equal(responseSchema(DOC, "https://weather.example.test/other"), null);
});

test("requiredFields: a $ref loop or an external $ref reads as no schema, never a crash", () => {
  const loop = { components: { schemas: { A: { $ref: "#/components/schemas/A" } } } };
  assert.equal(requiredFields(loop, { $ref: "#/components/schemas/A" }, []), null);
  assert.equal(requiredFields({}, { $ref: "https://evil.test/x.json" }, []), null);
});

test("readApiSchema: reads <origin>/openapi.json unpaid; a missing schema is a note, not an error", async () => {
  const seen = [];
  const ok = await readApiSchema(W_URL, {
    fetchImpl: async (u) => (seen.push(u), { status: 200, text: async () => JSON.stringify(DOC) }),
  });
  assert.deepEqual(seen, ["https://weather.example.test/openapi.json"]);
  assert.ok(ok.doc && ok.schema);
  const none = await readApiSchema(W_URL, { fetchImpl: async () => ({ status: 404, text: async () => "" }) });
  assert.match(none.note, /no API schema/);
  const bad = await readApiSchema(W_URL, { fetchImpl: async () => ({ status: 200, text: async () => "<html>" }) });
  assert.match(bad.note, /not JSON/);
  const down = await readApiSchema(W_URL, { fetchImpl: async () => { throw new Error("ECONNREFUSED"); } });
  assert.match(down.note, /ECONNREFUSED/);
});

// ---- the buy flow with a real seller's JSON --------------------------------------------------

function weatherBuyer(bodyText, { expect, schema = true, ad = null } = {}) {
  const store = memoryStore();
  const extracts = [];
  let n = 0;
  const buyer = createBuyer({
    store,
    kpass: { async execute() { return { status: 200, bodyText, paymentHash: "0xTEST_HASH_W", raw: "(fake)" }; } },
    extract: async (prose, opts) => {
      extracts.push(opts?.source);
      return { claims: { claimed_count: null, unique: null, fields: null, no_nulls: null, max_age_hours: null }, notes: [] };
    },
    readAdvertisement: ad ? async () => ({ description: ad }) : null,
    readApiSchema: schema ? async () => ({ url: "https://weather.example.test/openapi.json", doc: DOC, schema: responseSchema(DOC, W_URL) }) : null,
    promptSha256: "x",
    now: () => "2026-12-06T00:00:00.000Z",
    newId: () => `w${++n}`,
  });
  return { buy: (u) => buyer.buy(u, { expect }), store, extracts };
}

test("real seller, honest: 3 days ordered, 3 delivered, every required field present → clean", async () => {
  const t = weatherBuyer(forecast([day("2026-12-06"), day("2026-12-07"), day("2026-12-08")]), { expect: { count: 3 } });
  const r = await t.buy(W_URL);
  assert.equal(r.status, "clean");
  assert.deepEqual(r.failed, []);
  assert.equal(r.delivery_kind, "json");
  assert.equal(r.records_path, "days");
  assert.deepEqual(r.schema_claims.fields, DAY_FIELDS);
  assert.equal(r.requested_claims.claimed_count, 3);
  assert.equal(r.api_schema_url, "https://weather.example.test/openapi.json");
  assert.equal(r.tx_hash, "0xTEST_HASH_W");
  assert.deepEqual(t.extracts, []); // no note, no ad: nothing for SERV to read
  assert.equal(t.store.blockEntry("https://weather.example.test"), null);
});

test("real seller, short delivery: 3 ordered, 2 delivered → dispute requested:count, origin held", async () => {
  const t = weatherBuyer(forecast([day("2026-12-06"), day("2026-12-07")]), { expect: { count: 3 } });
  const r = await t.buy(W_URL);
  assert.equal(r.status, "dispute");
  assert.deepEqual(r.failed, ["requested:count"]);
  assert.equal(r.requested_details.rows, 2);
  assert.equal(r.count, 2);
  assert.equal(t.store.blockEntry("https://weather.example.test").reason, "dispute");
});

test("real seller, broken records: a field its own schema requires is missing → dispute schema:fields", async () => {
  const broken = day("2026-12-07");
  delete broken.wind_max_kmh;
  const t = weatherBuyer(forecast([day("2026-12-06"), broken, day("2026-12-08")]), { expect: { count: 3 } });
  const r = await t.buy(W_URL);
  assert.equal(r.status, "dispute");
  assert.deepEqual(r.failed, ["schema:fields"]);
});

test("real seller, no schema and no order: nothing promised a count → unverifiable, held (fail closed)", async () => {
  const t = weatherBuyer(forecast([day("2026-12-06")]), { schema: false });
  const r = await t.buy(W_URL);
  assert.equal(r.status, "unverifiable");
  assert.equal(t.store.blockEntry("https://weather.example.test").reason, "unverifiable");
});

test("real seller: the 402 description is read by SERV as the advertisement, never the rows", async () => {
  const t = weatherBuyer(forecast([day("2026-12-06")]), { ad: "Daily weather forecast (1-7 days) by city name", expect: { count: 1 } });
  const r = await t.buy(W_URL);
  assert.deepEqual(t.extracts, ["advertisement"]);
  assert.equal(r.status, "clean");
});
