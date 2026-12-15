// The payment order from SPEC.md. This is the only module that may call kpass.
//
// deps = {
//   store,                       // Store
//   kpass: { execute(url) },     // → { status, bodyText, bodyBytes?, bodyNote?, paymentHash|null, raw }
//   extract(prose),              // → { claims, attempts } or throws ServError
//   promptSha256, now(), newId()
// }

import { createHash, randomUUID } from "node:crypto";
import { check, shapeFailure } from "./check.js";
import { parseDelivery, requiredFields, exampleFields, findRecords } from "./delivery.js";

const NO_CLAIMS = { claimed_count: null, unique: null, fields: null, no_nulls: null, max_age_hours: null };

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
// Evidence hash of the delivery: the seller's exact bytes when the rail has them.
const bodyHash = (paid) => (paid.bodyBytes ? createHash("sha256").update(paid.bodyBytes).digest("hex") : sha256(paid.bodyText ?? ""));
const bodyNotes = (paid) => (paid.bodyNote ? { body_notes: [paid.bodyNote] } : {});

// Payment-rail idempotency key: hex, fixed length, derived from Tare's own origin|request_id key.
export function paymentKey(idempotencyKey) {
  return `tare-${sha256(idempotencyKey).slice(0, 40)}`;
}

export function originOf(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error(`unsupported URL scheme: ${u.protocol}`);
  return u.origin;
}

export function createBuyer(deps) {
  const now = deps.now ?? (() => new Date().toISOString());
  const newId = deps.newId ?? (() => randomUUID());
  const { store, kpass, extract, promptSha256, paymentRail = null, feedCheck = null, readAdvertisement = null, findIdentity = null, explain = null, verifyGraph = null, readApiSchema = null, checkOffer = null } = deps;

  // Buys run strictly one at a time, so two clicks can never race past the checks below.
  let queue = Promise.resolve();
  function buy(url, opts = {}) {
    const run = queue.then(() => buyOnce(url, opts));
    queue = run.catch(() => {});
    return run;
  }

  async function buyOnce(url, { requestId, allowFeedHold = false, expect = null, shop = null } = {}) {
    const origin = originOf(url);
    const request_id = requestId ?? newId();
    const idempotency_key = `${origin}|${request_id}`;

    const base = {
      id: `rcpt_${newId()}`,
      request_id,
      idempotency_key,
      url,
      origin,
      tx_hash: null,
      body_sha256: null,
      prompt_sha256: promptSha256,
      payment_rail: paymentRail,
      payment_network: null, // e.g. "eip155:8453" (Base) when the rail says where it paid
      claims: null,
      count: null,
      unique_count: null,
      failed: [],
      reason: null,
      error: null,
      feed_notes: [],
      promise: null, // the seller's prose, word for word (from the delivery)
      advertised: null, // the seller's description in its 402 payment request (before payment)
      advertised_claims: null,
      ad_notes: [],
      oldest_age_hours: null,
      seller_identity: null, // the seller's Kite agent identity, if its origin is in Kite's directory
      identity_notes: [],
      // The buyer's order, stated by the operator (e.g. --expect-count 3 for days=3). Checked like a promise.
      requested_claims: Number.isInteger(expect?.count) && expect.count >= 0 ? { ...NO_CLAIMS, claimed_count: expect.count } : null,
      api_schema_url: null, // the seller's OpenAPI document, read before payment
      schema_notes: [],
      graph_runs: [], // SERV Graph Sharding runs for this buy: { graph, graph_id, run_id, ms, path?, error? }
      graph_notes: [],
      offer_check: null, // tare-check-offer vs the payment guard, before payment (evidence only)
      shop: shop && typeof shop === "object" ? shop : null, // how the seller was chosen from Kite's catalog (src/shop.js), if it was
      created_at: now(),
    };

    // 1. Same request seen before: return what happened, never pay again.
    const seen = store.byKey(idempotency_key);
    if (seen) return { ...seen, replayed: true };

    // 2. Blocklisted origin: refuse before kpass.
    const blocked = store.blockEntry(origin);
    if (blocked) {
      return store.put({ ...base, status: "refused", reason: `seller held (${blocked.reason})` });
    }

    // 3. An unresolved pending payment to this origin (e.g. a crash mid-payment): we do not know
    //    whether it settled, so refuse until a human resolves it.
    const pending = store.pendingFor(origin);
    if (pending) {
      return store.put({ ...base, status: "refused", reason: `unresolved pending payment ${pending.id}` });
    }

    // 3b. Trusted seller-record feeds (opt-in). A seller held in a feed the operator trusts is
    //     stopped before payment unless a human explicitly allows this buy. Feed problems never
    //     block a buy and are always written on the receipt.
    if (feedCheck) {
      let result;
      try {
        result = await feedCheck(origin);
      } catch (err) {
        result = { hold: null, notes: [`feed check failed: ${err?.message ?? err}`] };
      }
      base.feed_notes = [...(result.notes ?? [])];
      if (result.hold) {
        const where = `held in trusted feed ${result.hold.source} (${result.hold.reason})`;
        if (!allowFeedHold) {
          return store.put({ ...base, status: "refused", reason: where });
        }
        base.feed_notes.push(`${where}; this buy was allowed by the operator`);
      }
    }

    // 3c. Unpaid reads, in parallel (audit P2): the seller's 402 advertisement (its description and
    //     the decoded offer), its published API schema, and its identity in Kite's directory. Each is
    //     evidence: a problem is noted, never fatal.
    const [adR, schemaR, idR] = await Promise.allSettled([
      readAdvertisement ? readAdvertisement(url) : null,
      readApiSchema ? readApiSchema(url) : null,
      findIdentity ? findIdentity(origin) : null,
    ]);
    let challenge = null;
    if (readAdvertisement) {
      if (adR.status === "fulfilled") {
        base.advertised = adR.value?.description ?? null;
        challenge = adR.value?.challenge ?? null;
        if (adR.value?.note) base.ad_notes.push(adR.value.note);
      } else base.ad_notes.push(`advertisement unavailable: ${adR.reason?.message ?? adR.reason}`);
    }
    let apiSchema = null;
    if (readApiSchema) {
      if (schemaR.status === "fulfilled") {
        apiSchema = schemaR.value;
        base.api_schema_url = apiSchema?.doc ? apiSchema.url : null;
        if (apiSchema?.note) base.schema_notes.push(apiSchema.note);
      } else base.schema_notes.push(`API schema not read: ${schemaR.reason?.message ?? schemaR.reason}`);
    }
    if (findIdentity) {
      if (idR.status === "fulfilled") {
        base.seller_identity = idR.value ?? null;
        if (!base.seller_identity) base.identity_notes.push("this seller origin is not registered as an agent in Kite Passport's directory");
      } else base.identity_notes.push(`Kite directory not read: ${idR.reason?.message ?? idR.reason}`);
    }

    // 3d. The offer graph: the 402 offer and the seller's own contract, checked before payment by a
    //     code-only graph and compared with the payment guard. Evidence only: the guard decides.
    if (checkOffer && challenge) {
      let schemaFields = null;
      if (apiSchema?.doc) {
        const sample = findRecords(challenge?.extensions?.bazaar?.info?.output?.example ?? null);
        schemaFields = requiredFields(apiSchema.doc, apiSchema.schema, sample?.path ?? []);
      }
      const o = await checkOffer({ url, challenge, schemaFields, exampleFields: exampleFields(challenge), orderCount: base.requested_claims?.claimed_count ?? null });
      base.graph_runs = [...base.graph_runs, o.graph_run];
      base.offer_check = o.offer_check;
      base.graph_notes = [...base.graph_notes, ...o.notes];
    }

    // 3e. The payment guard (Passport rail): decides on the same 402 before anything is recorded as a
    //     payment attempt. A refusal is final and nothing is paid.
    let prepared = null;
    if (typeof kpass.prepare === "function") {
      try {
        prepared = await kpass.prepare(url, { challenge });
      } catch (err) {
        return store.put({ ...base, status: "failed", error: `payment: ${err?.message ?? err}` });
      }
    }

    // 4. Record intent before paying.
    let receipt = store.put({ ...base, status: "pending" });
    const finish = (patch) => (receipt = store.put({ ...receipt, ...patch }));

    // 5. Pay.
    store.countKpassCall();
    let paid;
    try {
      // Scoped to origin + request id (the same id on two sellers must never share a payment key).
      paid = await kpass.execute(url, { idempotencyKey: paymentKey(idempotency_key), ...(prepared ? { prepared } : {}) });
    } catch (err) {
      if (err?.outcome === "unknown") {
        // We cannot tell whether money moved. Stay pending: the origin is refused until a human
        // checks the chain. Never mark it failed (that would allow a second payment).
        return finish({ status: "pending", error: `payment outcome unknown: ${err?.message ?? err}` });
      }
      return finish({ status: "failed", error: `payment: ${err?.message ?? err}` });
    }
    // What the rail says it paid. A difference from the offer the guard approved holds the seller.
    if (paid.paymentNotes?.length || paid.amountUnits) {
      finish({ payment_notes: paid.paymentNotes ?? [], ...(paid.paymentMismatch ? { payment_mismatch: true } : {}), payment_amount_units: typeof paid.amountUnits === "string" ? paid.amountUnits : null });
    }
    if (paid.paymentMismatch) store.block(origin, { receipt_id: receipt.id, reason: "payment_mismatch", at: now() });

    let result;
    if (paid.status !== 200 && paid.paymentHash) {
      // Settled, but the seller did not deliver. Keep the real hash; nothing usable was delivered.
      finish({ tx_hash: paid.paymentHash, payment_network: paid.network ?? null, body_sha256: bodyHash(paid), ...bodyNotes(paid), error: `seller returned HTTP ${paid.status} after settlement` });
      result = shapeFailure();
    } else if (paid.status !== 200) {
      return finish({ status: "failed", error: `payment returned HTTP ${paid.status}` });
    } else if (!paid.paymentHash) {
      // Never invent a hash. Without one we do not judge the delivery.
      return finish({ status: "paid_unverified", error: "no PAYMENT-RESPONSE hash returned" });
    } else {
      finish({ tx_hash: paid.paymentHash, payment_network: paid.network ?? null, body_sha256: bodyHash(paid), ...bodyNotes(paid) });
      if (paid.bodyTooLarge) finish({ error: "the delivery was larger than Tare reads" });
      // 6. Find the records. Tare's demo sellers send {prose, rows}; a real seller sends its API's JSON.
      const body = paid.bodyTooLarge ? null : parseDelivery(paid.bodyText ?? "");
      if (!body) {
        result = shapeFailure();
      } else {
        const r = await judge(body);
        if (r.unchecked) return finish({ status: "paid_unchecked", error: r.unchecked });
        result = r.result;
      }
    }

    finish({
      status: result.verdict,
      count: result.count,
      unique_count: result.unique_count,
      oldest_age_hours: result.oldest_age_hours ?? null,
      failed: result.failed,
      details: result.details ?? null,
      ...(result.notes?.length ? { check_notes: result.notes } : {}),
    });

    const held = result.verdict === "dispute" || result.verdict === "unverifiable";
    if (held) store.block(origin, { receipt_id: receipt.id, reason: result.verdict, at: now() });

    // 7d. The verify graph (SERV Graph Sharding) runs the same checks on the same measured numbers.
    //     The verdict and the hold above are already final: a disagreement is recorded, never applied.
    let graphExplanation = null;
    if (verifyGraph) {
      let g;
      try {
        g = await verifyGraph(receipt);
      } catch (err) {
        g = { graph_run: null, graph_check: null, explanation: null, notes: [`verify graph failed: ${err?.message ?? err}`] };
      }
      graphExplanation = g.explanation ?? null;
      finish({
        graph_runs: g.graph_run ? [...receipt.graph_runs, g.graph_run] : receipt.graph_runs,
        graph_check: g.graph_check ?? null,
        graph_notes: [...receipt.graph_notes, ...(g.notes ?? [])],
      });
    }

    if (held) {
      // 8. Plain-English explanation, written by SERV from the measured evidence. The verdict and the
      //    hold are already final; this is display only, and a failure just leaves it out.
      if (graphExplanation) {
        finish({ explanation: graphExplanation, explanation_notes: ["written by the verify graph and checked by code"] });
      } else if (explain) {
        let out;
        try {
          out = await explain(receipt);
        } catch (err) {
          out = { explanation: null, notes: [`no explanation: ${err?.message ?? err}`] };
        }
        finish({ explanation: out.explanation ?? null, explanation_notes: out.notes ?? [] });
      }
    }
    return receipt;

    // 6-7. Every promise checked against the same records. → { result } or { unchecked: error }.
    async function judge(body) {
      finish({ delivery_kind: body.kind, records_path: body.path.join(".") });
      const at = Date.parse(receipt.created_at);
      const nowMs = Number.isFinite(at) ? at : Date.now();

      // 6a. The delivery note (prose only), read by SERV. Real sellers send no note. If SERV cannot
      //     read it, the promises code reads itself (schema, order) are still checked (audit B3).
      let claims = null;
      let noteError = null;
      if (body.kind === "tare") {
        let servNotes, graphRun;
        try {
          ({ claims, notes: servNotes, graph_run: graphRun } = await extract(body.prose, { source: "delivery_note" }));
          finish({ claims, promise: body.prose, serv_notes: servNotes ?? [], ...(graphRun ? { graph_runs: [...receipt.graph_runs, graphRun] } : {}) });
        } catch (err) {
          noteError = `${err.code ?? "SERV_ERROR"}: ${err.message}`;
          finish({ promise: body.prose, serv_notes: [...(receipt.serv_notes ?? []), `delivery note not read: ${noteError}`] });
        }
      }
      // 7. Code decides.
      let result = check(body.rows, claims ?? NO_CLAIMS, { now: nowMs });

      const others = []; // [prefix, claims, details key]
      // 7a. The 402 advertisement, made before payment.
      if (receipt.advertised) {
        let adClaims = null;
        try {
          let adRun;
          ({ claims: adClaims, graph_run: adRun } = await extract(receipt.advertised, { source: "advertisement" }));
          if (adRun) finish({ graph_runs: [...receipt.graph_runs, adRun] });
        } catch (err) {
          finish({ ad_notes: [...receipt.ad_notes, `advertisement not read: ${err.code ?? "SERV_ERROR"}: ${err.message}`] });
        }
        if (adClaims) {
          finish({ advertised_claims: adClaims });
          others.push(["advertised", adClaims, "advertised_details"]);
        }
      }
      // 7b. The seller's own API schema: the fields each record must carry, read by code.
      if (apiSchema?.doc) {
        const fields = requiredFields(apiSchema.doc, apiSchema.schema, body.path);
        if (fields) {
          const schemaClaims = { ...NO_CLAIMS, fields };
          finish({ schema_claims: schemaClaims });
          others.push(["schema", schemaClaims, "schema_details"]);
        } else {
          finish({ schema_notes: [...(receipt.schema_notes ?? []), "the seller's API schema names no usable required fields for these records"] });
        }
      }
      // 7c. The buyer's order, stated by the operator (e.g. days=3 → 3 records).
      if (receipt.requested_claims) others.push(["requested", receipt.requested_claims, "requested_details"]);

      let failed = noteError ? [] : [...result.failed];
      const notes = noteError ? [] : [...(result.notes ?? [])];
      for (const [prefix, c, key] of others) {
        const r2 = check(body.rows, c, { now: nowMs });
        finish({ [key]: r2.details });
        failed = [...failed, ...r2.failed.map((f) => `${prefix}:${f}`)];
        for (const n of r2.notes ?? []) notes.push(`${prefix}: ${n}`);
      }
      // A note SERV could not read is not the seller's failure: without another broken promise the
      // delivery stays unchecked and the seller is not held.
      if (noteError && !failed.length) return { unchecked: noteError };
      const anyCount = [claims, ...others.map((o) => o[1])].some((c) => c && c.claimed_count !== null && c.claimed_count !== undefined);
      result = { ...result, failed, notes, verdict: failed.length ? "dispute" : anyCount ? "clean" : "unverifiable" };
      return { result };
    }
  }

  return { buy };
}
