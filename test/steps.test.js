// graphs/steps.json records what the SERV console built. Every node count in the docs and on the site
// must match it, and graphs/README.md must list exactly those nodes, so a regenerated graph cannot
// leave a wrong count behind (it did once: tare-read-claims was documented as 6 nodes, built as 8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const steps = JSON.parse(readFileSync("graphs/steps.json", "utf8"));
const read = (f) => readFileSync(f, "utf8");
const count = (g) => {
  const n = (t) => g.nodes.filter((x) => x.type === t).length;
  return { all: g.nodes.length, script: n("SCRIPT"), decision: n("DECISION"), agent: n("AGENT") };
};
const total = steps.graphs.map(count).reduce((a, c) => ({ all: a.all + c.all, script: a.script + c.script, decision: a.decision + c.decision, agent: a.agent + c.agent }));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("graphs/steps.json: unique node names, known types, a model on every AGENT and DECISION only", () => {
  for (const g of steps.graphs) {
    assert.match(g.id, /^gr_[0-9a-f]{16}$/);
    assert.equal(new Set(g.nodes.map((n) => n.name)).size, g.nodes.length, g.name);
    for (const n of g.nodes) {
      assert.ok(["SCRIPT", "DECISION", "AGENT"].includes(n.type), n.name);
      assert.equal(n.model === null, n.type === "SCRIPT", `${g.name}.${n.name}: a model only on AGENT and DECISION nodes`);
    }
  }
});

test("every per-graph count in the docs matches what the console built", () => {
  for (const g of steps.graphs) {
    const c = count(g);
    const row = new RegExp(`\`${esc(g.name)}\`[^\\n]*\\|\\s*(\\d+) \\((\\d+) / (\\d+) / (\\d+)\\)\\s*\\|`);
    for (const f of ["README.md", "graphs/README.md", "SPEC.md", "docs/WRITEUP.md"]) {
      const m = row.exec(read(f));
      assert.ok(m, `${f}: no node-count row for ${g.name}`);
      assert.deepEqual(m.slice(1).map(Number), [c.all, c.script, c.decision, c.agent], `${f}: ${g.name}`);
    }
  }
});

test("every total in the docs matches: nodes, SCRIPT, DECISION, AGENT", () => {
  const line = new RegExp(`(\\d+) nodes(?: in all)?: (\\d+) SCRIPT, (\\d+) DECISION, (\\d+) AGENT`);
  for (const f of ["README.md", "graphs/README.md", "docs/WRITEUP.md"]) {
    const m = line.exec(read(f));
    assert.ok(m, `${f}: no total line`);
    assert.deepEqual(m.slice(1).map(Number), [total.all, total.script, total.decision, total.agent], f);
  }
  assert.match(read("docs/LAUNCH.md"), new RegExp(`3 graphs, ${total.all} nodes`));
  assert.match(read("docs/GRAPH_SHARDING_PLAN.md"), new RegExp(`\\), ${total.all} nodes\\.`));
  for (const f of ["README.md", "JUDGES.md", "graphs/README.md", "SPEC.md", "docs/WRITEUP.md", "docs/LAUNCH.md", "docs/GRAPH_SHARDING_PLAN.md", "web/index.html"]) {
    for (const m of read(f).matchAll(/(\d+) (?:graph )?nodes\b/g)) {
      const n = Number(m[1]);
      const known = n === total.all || steps.graphs.some((g) => g.nodes.length === n) || n === 5; // 5: retired verify v2
      assert.ok(known, `${f}: "${m[0]}" matches no graph`);
    }
  }
});

test("the landing page's graph cards match what the console built", () => {
  const html = read("web/index.html");
  for (const g of steps.graphs) {
    const c = count(g);
    const big = new RegExp(`<div class="n">(\\d+)</div>\\s*<h3>${esc(g.name)}</h3>`).exec(html);
    assert.ok(big, `no big number on the ${g.name} card`);
    assert.equal(Number(big[1]), c.all, `${g.name}: big number on the card`);
    const card = new RegExp(`<h3>${esc(g.name)}</h3>\\s*<p[^>]*>(\\d+) nodes[^<]*<span class="hash">(gr_[0-9a-f]+)</span>`).exec(html);
    assert.ok(card, `no card for ${g.name}`);
    assert.equal(Number(card[1]), c.all, g.name);
    assert.equal(card[2], g.id, g.name);
    const after = html.slice(card.index, card.index + 1200);
    const mix = [c.script && `${c.script} script`, c.decision && `${c.decision} decision`, c.agent && `${c.agent} agent`].filter(Boolean).join(" · ");
    assert.ok(after.includes(mix), `${g.name}: card should say "${mix}"`);
  }
});

test("graphs/README.md lists exactly the nodes the console built, with their types", () => {
  const md = read("graphs/README.md");
  for (const g of steps.graphs) {
    const start = md.search(new RegExp(`\\*\\*Graph \\d, \`${esc(g.name)}\``));
    assert.ok(start >= 0, `no node table for ${g.name}`);
    const next = md.slice(start + 10).search(/\n\*\*Graph \d|\n## /);
    const section = md.slice(start, next < 0 ? undefined : start + 10 + next);
    const rows = [...section.matchAll(/^\| `([a-z_]+)` \| (SCRIPT|DECISION|AGENT) \|/gm)].map((m) => `${m[1]}:${m[2]}`);
    assert.deepEqual(rows.sort(), g.nodes.map((n) => `${n.name}:${n.type}`).sort(), g.name);
  }
});
