// Page entry point (kept out of the HTML so the Content-Security-Policy needs no inline script).
import { mountLayout } from "/assets/layout.js";
import { mountConsole } from "/assets/console.js";
mountLayout("app");
mountConsole(document.querySelector("[data-root]"));
