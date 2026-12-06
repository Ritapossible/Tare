// Page entry point (kept out of the HTML so the Content-Security-Policy needs no inline script).
import { mountLayout, sprinkle } from "/assets/layout.js";
import { lookupRecord, checkResultHTML, recordListHTML, feedSignerHTML } from "/assets/records-view.js";
mountLayout("app");
sprinkle(document.querySelector("[data-sprinkle-right]"), 12, { side: "right" });
const form = document.querySelector("[data-check-form]");
const input = form.querySelector("input");
const out = document.querySelector("[data-check-result]");
let feed = { records: [] };
try {
  const r = await fetch("/records.json", { cache: "no-store" });
  if (r.ok) feed = await r.json();
} catch {}
document.querySelector("[data-check-list]").innerHTML = recordListHTML(feed);
document.querySelector("[data-feed-signer]").innerHTML = feedSignerHTML(feed);
const run = (value) => {
  out.innerHTML = checkResultHTML(lookupRecord(feed, value), { siteOrigin: location.origin, publisher: "Tare" });
};
form.addEventListener("submit", (e) => {
  e.preventDefault();
  run(input.value);
  const u = new URL(location.href);
  u.searchParams.set("url", input.value.trim());
  history.replaceState(null, "", u);
});
const initial = new URLSearchParams(location.search).get("url");
if (initial) {
  input.value = initial;
  run(initial);
}
