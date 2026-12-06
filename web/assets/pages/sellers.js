// Page entry point (kept out of the HTML so the Content-Security-Policy needs no inline script).
import { mountLayout } from "/assets/layout.js";
import { mountSellers } from "/assets/console.js";
mountLayout("app");
mountSellers(document.querySelector("[data-root]"));
