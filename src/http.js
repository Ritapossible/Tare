// Network reads of seller-controlled URLs. Two rules (audit S5, S6):
//   - never follow a redirect: a seller could point an unpaid read at another host, including the
//     operator's own network. A 3xx is an answer like any other non-402/non-200 status.
//   - never read more than a set number of bytes: a seller could send an endless body.

export const LIMITS = {
  challenge: 64 * 1024, // a 402 body (x402 v1)
  schema: 1024 * 1024, // /openapi.json
  delivery: 10 * 1024 * 1024, // a paid body
  feed: 2 * 1024 * 1024, // a records.json feed
};

export class TooLargeError extends Error {
  constructor(what, max) {
    super(`${what} is larger than ${max} bytes`);
    this.code = "TOO_LARGE";
  }
}

// GET with no redirects and a timeout. Returns the Response.
export function sellerFetch(url, { fetchImpl = globalThis.fetch, timeoutMs = 20_000, headers } = {}) {
  return fetchImpl(url, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(timeoutMs), ...(headers ? { headers } : {}) });
}

// The body as bytes, at most maxBytes, or throws TooLargeError. Works with a streaming body and with
// the simple { text() } / { arrayBuffer() } stand-ins tests use.
export async function readBytes(res, maxBytes, what = "the response") {
  const declared = Number(res.headers?.get?.("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new TooLargeError(what, maxBytes);
  if (res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new TooLargeError(what, maxBytes);
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  }
  const buf = typeof res.arrayBuffer === "function" ? Buffer.from(await res.arrayBuffer()) : Buffer.from(String(await res.text()), "utf8");
  if (buf.length > maxBytes) throw new TooLargeError(what, maxBytes);
  return buf;
}

export async function readText(res, maxBytes, what) {
  return (await readBytes(res, maxBytes, what)).toString("utf8");
}
