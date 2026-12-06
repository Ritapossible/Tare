// Shared chrome: floating nav, mobile menu, footer, pixel sprinkles. Every page imports this.
import { icons } from "./icons.js";

export const REPO = "https://github.com/Ritapossible/Tare";

const SITE_LINKS = [
  ["Why it's different", "/#different"],
  ["How it works", "/#how"],
  ["The demo", "/#demo"],
  ["FAQ", "/#faq"],
  ["Check a seller", "/check"],
  ["Docs", "/docs"],
];
const APP_LINKS = [
  ["Console", "/app"],
  ["Sellers", "/app/sellers"],
  ["Check", "/check"],
  ["Docs", "/docs"],
  ["Site", "/"],
];

function current(href) {
  const here = location.pathname.replace(/\/index(\.html)?$/, "/").replace(/\.html$/, "").replace(/\/$/, "") || "/";
  const target = href.replace(/\/$/, "") || "/";
  return here === target ? ' aria-current="page"' : "";
}

function nav(kind) {
  const links = kind === "app" ? APP_LINKS : SITE_LINKS;
  const cta = kind === "app"
    ? `<a class="btn btn-ghost btn-sm" href="${REPO}" target="_blank" rel="noopener">${icons.github} GitHub</a>`
    : `<a class="btn btn-orange btn-sm" href="/app">Open the console ${icons.arrow}</a>`;
  return `
  <nav class="nav" aria-label="Main">
    <a class="brand" href="/">${icons.logo}<span>Tare</span></a>
    <div class="nav-links">${links.map(([t, h]) => `<a href="${h}"${current(h)}>${t}</a>`).join("")}</div>
    <div class="nav-cta">${cta}</div>
    <button class="menu-btn" type="button" aria-expanded="false" aria-controls="mobile-menu" aria-label="Open menu">${icons.menu}${icons.close}</button>
    <div class="mobile-menu" id="mobile-menu">
      ${links.map(([t, h]) => `<a href="${h}">${t}</a>`).join("")}
      <div class="menu-actions">
        ${kind === "app" ? "" : `<a class="btn btn-orange" href="/app">Open the console ${icons.arrow}</a>`}
        <a class="btn btn-white" href="${REPO}" target="_blank" rel="noopener">${icons.github} View on GitHub</a>
      </div>
    </div>
  </nav>`;
}

function footer() {
  return `
  <footer class="footer">
    <div class="wrap">
      <div class="footer-grid">
        <div>
          <a class="brand" href="/">${icons.logo}<span>Tare</span></a>
          <p class="dim" style="max-width:42ch;margin-top:18px">Delivery verification for agents that pay over x402. Built for SERV Hackathon 02, Kite track. Kite testnet by default; mainnet only through owner-approved Kite Passport sessions, at most $0.02 per call.</p>
        </div>
        <div>
          <h4>Product</h4>
          <ul>
            <li><a href="/#how">How it works</a></li>
            <li><a href="/app">Console</a></li>
            <li><a href="/app/sellers">Sellers</a></li>
            <li><a href="/check">Check a seller</a></li>
            <li><a href="/records.json">Records feed</a></li>
            <li><a href="/#faq">FAQ</a></li>
          </ul>
        </div>
        <div>
          <h4>Build</h4>
          <ul>
            <li><a href="/docs">Docs</a></li>
            <li><a href="${REPO}" target="_blank" rel="noopener">GitHub</a></li>
            <li><a href="${REPO}/blob/main/SPEC.md" target="_blank" rel="noopener">Spec</a></li>
            <li><a href="${REPO}/blob/main/LICENSE" target="_blank" rel="noopener">MIT license</a></li>
          </ul>
        </div>
      </div>
      <p class="small">SERV reads the promise. Code verifies and records. x402 pays on Kite testnet, or on Base through Kite Passport. Every hash shown here is a real settlement; each receipt names its network.</p>
      <div class="footer-word" aria-hidden="true">Tare<span>.</span></div>
    </div>
  </footer>`;
}

export function sprinkle(el, count = 26, { side = "both" } = {}) {
  if (!el) return;
  const colors = ["#f97316", "#1d9bf0", "#c2410c", "#56b4ec"];
  for (let i = 0; i < count; i++) {
    const s = document.createElement("span");
    s.className = "sprinkle";
    // Keep sprinkles in the side margins so they never sit on text.
    const right = side === "right" || (side === "both" && Math.random() >= 0.5);
    const x = right ? 86 + Math.random() * 12 : Math.random() * 12;
    s.style.left = `${x.toFixed(1)}%`;
    s.style.top = `${Math.round(Math.random() * 96)}%`;
    s.style.background = colors[i % colors.length];
    s.style.animationDelay = `${(Math.random() * 5).toFixed(2)}s`;
    el.appendChild(s);
  }
}

// A refresh always starts at the top of the page. Following a link to a section (/#faq) still
// lands on that section; only a reload resets, and it drops the stale #hash from the address bar.
function startAtTopOnReload() {
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  const nav = performance.getEntriesByType?.("navigation")?.[0];
  if (nav?.type !== "reload") return;
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  const toTop = () => window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  toTop();
  window.addEventListener("load", toTop, { once: true });
}

export function mountLayout(kind = "site") {
  startAtTopOnReload();
  const header = document.querySelector("[data-nav]");
  if (header) header.innerHTML = nav(kind);
  const foot = document.querySelector("[data-footer]");
  if (foot) foot.outerHTML = footer();

  const navEl = document.querySelector(".nav");
  const btn = navEl?.querySelector(".menu-btn");
  const setOpen = (open) => {
    navEl.classList.toggle("open", open);
    document.documentElement.classList.toggle("menu-open", open);
    btn.setAttribute("aria-expanded", String(open));
    btn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  };
  btn?.addEventListener("click", () => setOpen(!navEl.classList.contains("open")));
  navEl?.querySelectorAll(".mobile-menu a").forEach((a) => a.addEventListener("click", () => setOpen(false)));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && navEl?.classList.contains("open")) {
      setOpen(false);
      btn.focus();
    }
  });
  // Tap on the dimmed page closes the menu.
  document.addEventListener("click", (e) => {
    if (navEl?.classList.contains("open") && !navEl.contains(e.target)) setOpen(false);
  });
  document.querySelectorAll("[data-sprinkle]").forEach((el) => sprinkle(el, Number(el.dataset.sprinkle) || 26));
  document.querySelectorAll("[data-icon]").forEach((el) => {
    el.innerHTML = icons[el.dataset.icon] ?? "";
  });
}
