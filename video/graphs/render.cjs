// Renders the Graph Sharding demo, scene by scene, frame by frame (screenshots, so text stays sharp).
//
//   node video/graphs/render.cjs <buildDir> <siteOrigin>
//
// Needs the voice first (video/voice.py ... video/graphs/script.json) and the local console running
// (npm run app) at <siteOrigin>. Each narration line starts a "beat" (a scroll, a zoom, the next
// screenshot, more terminal output); the beat animates for ANIM seconds and then holds until the next
// line. Writes <buildDir>/clips/<scene>.mp4 (1600x900, the page inside the browser window), the window's
// title bar for each scene and the white backdrop (video/frame.html, as in the first demo), and
// <buildDir>/plan.json (line start times for the voice and the subtitles).
const { chromium } = require("playwright");
const { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } = require("node:fs");
const { execFileSync } = require("node:child_process");
const { join, resolve } = require("node:path");

const BUILD = resolve(process.argv[2]);
const SITE = process.argv[3] ?? "http://127.0.0.1:4020";
const HERE = __dirname, ROOT = resolve(HERE, "../..");
const W = 1600, H = 900, FPS = 30, ANIM = 0.9, LEAD = 0.5, GAP = 0.35, TAIL = 0.9;
const script = JSON.parse(readFileSync(join(HERE, "script.json"), "utf8"));
const probe = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());
const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const MARK = readFileSync(join(ROOT, "brand/tare-mark.svg"), "utf8");

const BASE_CSS = `*{box-sizing:border-box;margin:0}html,body{width:${W}px;height:${H}px;overflow:hidden;background:#0a0a0b;color:#f6f6f4;font-family:"Inter Display","Inter",sans-serif}`;

function slideHTML(s) {
  return `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
  .wrap{height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 130px;background:radial-gradient(1200px 600px at 80% 20%,rgba(249,115,22,.13),transparent 60%),radial-gradient(900px 500px at 10% 90%,rgba(29,155,240,.10),transparent 60%),#0a0a0b}
  .mark{width:84px;height:84px;margin-bottom:38px}.mark svg{width:100%;height:100%}
  .eyebrow{font-family:"JetBrains Mono",monospace;font-size:21px;letter-spacing:.14em;text-transform:uppercase;color:#f97316;margin-bottom:26px}
  h1{font-size:88px;font-weight:800;letter-spacing:-.03em;line-height:1.02;max-width:1500px}
  .sub{font-size:42px;color:#a3a3a3;margin-top:30px;font-weight:500}
  .in{opacity:var(--p);transform:translateY(calc((1 - var(--p)) * 24px))}</style>
  <div class="wrap"><div class="mark in">${MARK}</div><div class="eyebrow in">${esc(s.eyebrow)}</div><h1 class="in">${esc(s.title)}</h1><div class="sub" id="sub" style="opacity:0">${esc(s.sub)}</div></div>
  <script>window.beat=(i,p)=>{document.documentElement.style.setProperty('--p',i===0?p:1);document.getElementById('sub').style.opacity=i>=1?p:0}</script>`;
}

function imageHTML(beats) {
  const shots = beats.map((b) => `data:image/jpeg;base64,${readFileSync(join(ROOT, "docs/screenshots", b.img)).toString("base64")}`);
  return `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
  body{background:radial-gradient(1000px 600px at 50% 0%,rgba(249,115,22,.08),transparent 70%),#0a0a0b}
  .label{position:absolute;left:36px;top:20px;font-family:"JetBrains Mono",monospace;font-size:22px;color:#f6f6f4;background:#17171a;border:1px solid #2a2a2e;border-radius:999px;padding:10px 22px;z-index:5}
  .label b{color:#f97316;font-weight:600;margin-right:12px}
  .stage{position:absolute;left:36px;right:36px;top:80px;bottom:22px;border-radius:18px;overflow:hidden;border:1px solid #2a2a2e;box-shadow:0 30px 80px rgba(0,0,0,.6);background:#000}
  .stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;transform-origin:0 0}</style>
  <div class="label" id="label"></div><div class="stage"><img id="a"><img id="b"></div>
  <script>
  const shots=${JSON.stringify(shots)}, beats=${JSON.stringify(beats)};
  const a=document.getElementById('a'), b=document.getElementById('b'), label=document.getElementById('label');
  const z=(k)=>beats[k].zoom??{x:.5,y:.5,scale:1};
  // translate so that point (x,y) of the frame sits in the centre at the given scale
  const tf=(q)=>{const w=a.clientWidth,h=a.clientHeight;const s=q.scale;const tx=w/2-q.x*w*s,ty=h/2-q.y*h*s;return 'translate('+Math.min(0,Math.max(w-w*s,tx))+'px,'+Math.min(0,Math.max(h-h*s,ty))+'px) scale('+s+')'};
  const mix=(p,q,t)=>({x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t,scale:p.scale+(q.scale-p.scale)*t});
  window.beat=(i,p)=>{
    const prev=Math.max(0,i-1), same=beats[i].img===beats[prev].img;
    const [name,...rest]=beats[i].label.split(' · ');
    label.innerHTML='<b>'+name+'</b>'+rest.join(' · ');
    if(i===0){a.src=shots[0];a.style.opacity=p;a.style.transform=tf(z(0));b.style.opacity=0;return}
    if(same){a.src=shots[i];a.style.opacity=1;b.style.opacity=0;a.style.transform=tf(mix(z(prev),z(i),p));return}
    a.src=shots[prev];a.style.transform=tf(z(prev));a.style.opacity=1-p;
    b.src=shots[i];b.style.transform=tf(z(i));b.style.opacity=p;
  };</script>`;
}

function terminalHTML(beats) {
  const text = readFileSync(join(HERE, "graph_check.txt"), "utf8").replace(/^\n+/, "").trimEnd().split("\n");
  const cut = beats.map((bt) => (bt.upto === 0 ? 0 : bt.upto === null ? text.length : text.findIndex((l) => l.startsWith(bt.upto))));
  const fmt = (l) => {
    let h = esc(l);
    h = h.replace(/^PASS/, '<span class="ok">PASS</span>');
    h = h.replace(/(run )([0-9a-f-]{36})/, '$1<span class="id">$2</span>');
    h = h.replace(/(path )(\w+)/, '$1<span class="path">$2</span>');
    h = h.replace(/→ (dispute|clean|pay|refuse)/, '→ <span class="v-$1">$1</span>');
    if (/^(Seller|Real seller|Offer)/.test(l)) h = `<span class="head">${h}</span>`;
    if (/^All graph checks passed/.test(l)) h = `<span class="ok big">${h}</span>`;
    return h;
  };
  return `<!doctype html><meta charset="utf-8"><style>${BASE_CSS}
  .win{position:absolute;left:0;right:0;top:0;bottom:0;border-radius:0;background:#0f0f12;border:1px solid #2a2a2e;box-shadow:0 30px 80px rgba(0,0,0,.6);overflow:hidden}
  .bar{display:none}
  .dot{width:14px;height:14px;border-radius:50%;background:#333}.bar span{margin-left:14px}
  .body{position:absolute;top:0;left:0;right:0;bottom:0;overflow:hidden;padding:18px 28px}
  pre{font-family:"JetBrains Mono",monospace;font-size:17px;line-height:1.5;white-space:pre-wrap;word-break:break-word;color:#d4d4d4}
  .cmd{color:#f6f6f4}.cmd b{color:#f97316}.ok{color:#22c55e;font-weight:700}.id{color:#7cc4ff}.path{color:#f6f6f4;font-weight:600}
  .v-dispute,.v-refuse{color:#f97316;font-weight:700}.v-clean,.v-pay{color:#22c55e;font-weight:700}.head{color:#fff;font-weight:700}.big{font-size:24px}</style>
  <div class="win"><div class="bar"><i class="dot"></i><i class="dot"></i><i class="dot"></i><span>graph_check · SERV Graph Sharding · no payment</span></div>
  <div class="body" id="body"><pre id="out"></pre></div></div>
  <script>
  const text=${JSON.stringify(text.map(fmt))}, cut=${JSON.stringify(cut)};
  const cmd='<span class="cmd"><b>$</b> TARE_GRAPH_OFFER=gr_591104f7d6af9324 TARE_GRAPH_READ=gr_52b765a72a3180bf TARE_GRAPH_VERIFY=gr_91fd8a79f7accf97 node scripts/graph_check.mjs</span>';
  const out=document.getElementById('out'), body=document.getElementById('body');
  window.beat=(i,p)=>{
    const from=i?cut[i-1]:0, to=cut[i], n=Math.round(from+(to-from)*p);
    out.innerHTML=cmd+'\\n\\n'+text.slice(0,n).join('\\n');
    const max=Math.max(0,out.scrollHeight-body.clientHeight+36);
    body.scrollTop=max;
  };</script>`;
}

async function renderScene(browser, scene, timing) {
  const dir = join(BUILD, "frames", scene.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // the website at 1.5x (a 1280-wide desktop layout, text large enough on a phone); everything else 1:1
  const page = scene.kind === "page"
    ? await browser.newPage({ viewport: { width: Math.round(W / 1.5), height: Math.round(H / 1.5) }, deviceScaleFactor: 1.5, colorScheme: "dark" })
    : await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: "dark" });
  const beats = scene.beats ?? scene.lines.map(() => ({}));
  let beat;
  if (scene.kind === "page") {
    await page.goto(SITE + scene.url, { waitUntil: "networkidle" });
    await page.addStyleTag({ content: "html{scroll-behavior:auto!important}" });
    await page.waitForTimeout(600);
    const targets = [];
    for (const b of beats) {
      const y = await page.locator(b.scroll).first().evaluate((el, off) => el.getBoundingClientRect().top + window.scrollY + off, b.offset ?? -100);
      targets.push(Math.max(0, y));
    }
    let from = 0;
    beat = async (i, p) => {
      if (p === 0) from = await page.evaluate(() => window.scrollY);
      await page.evaluate((y) => window.scrollTo(0, y), from + (targets[i] - from) * ease(p));
    };
  } else {
    const html = scene.kind === "slide" ? slideHTML(scene.slide) : scene.kind === "image" ? imageHTML(beats) : terminalHTML(beats);
    const file = join(dir, "..", `${scene.id}.html`);
    writeFileSync(file, html);
    await page.goto("file://" + file);
    await page.waitForTimeout(300);
    beat = (i, p) => page.evaluate(([i, p]) => window.beat(i, p), [i, ease(p)]);
  }
  // timeline: line k starts at LEAD + sum of earlier lines; beat k starts with line k
  const starts = [];
  let t = LEAD;
  for (const l of timing) { starts.push(t); t += l.seconds + GAP; }
  const length = t + TAIL;
  const frames = [];
  let n = 0;
  const shot = async (at) => { const f = join(dir, `${String(n++).padStart(5, "0")}.png`); await page.screenshot({ path: f }); frames.push({ f, at }); };
  const nb = Math.min(beats.length, timing.length);
  await beat(0, 0);
  await shot(0);
  for (let k = 0; k < nb; k++) {
    const t0 = k === 0 ? 0.05 : starts[k];
    const steps = Math.round(ANIM * FPS);
    for (let s = 1; s <= steps; s++) { await beat(k, s / steps); await shot(t0 + (s / steps) * ANIM); }
  }
  await page.close();
  let list = "";
  frames.forEach((fr, i) => {
    const d = (i + 1 < frames.length ? frames[i + 1].at : length) - fr.at;
    list += `file '${fr.f}'\nduration ${Math.max(1 / FPS, d).toFixed(4)}\n`;
  });
  list += `file '${frames.at(-1).f}'\n`;
  const listFile = join(dir, "list.txt");
  writeFileSync(listFile, list);
  mkdirSync(join(BUILD, "clips"), { recursive: true });
  const clip = join(BUILD, "clips", `${scene.id}.mp4`);
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", listFile,
    "-vf", `fps=${FPS},scale=${W}:${H},format=yuv420p`, "-t", length.toFixed(2),
    "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-r", String(FPS), clip]);
  // the window's title bar for this scene: the real address for a web page, a title otherwise
  const bar = join(BUILD, "bars", `${scene.id}.png`);
  mkdirSync(join(BUILD, "bars"), { recursive: true });
  const q = new URLSearchParams(scene.kind === "page" ? { k: "bar", url: SITE + scene.url } : { k: "bar", title: scene.bar ?? "Tare" });
  const bp = await browser.newPage({ viewport: { width: 1600, height: 48 } });
  await bp.goto(`file://${join(HERE, "..", "frame.html")}?${q}`, { waitUntil: "networkidle" });
  await bp.screenshot({ path: bar, omitBackground: true });
  await bp.close();
  return { id: scene.id, clip, length: probe(clip), starts, bar };
}

(async () => {
  const only = process.argv[4];
  const browser = await chromium.launch();
  // white backdrop with the window's shadow, and the mask for the page's rounded corners
  for (const k of ["bg", "mask"]) {
    const pg = await browser.newPage({ viewport: k === "bg" ? { width: 1920, height: 1080 } : { width: 1600, height: 900 } });
    await pg.goto(`file://${join(HERE, "..", "frame.html")}?k=${k}`, { waitUntil: "networkidle" });
    await pg.screenshot({ path: join(BUILD, `frame-${k}.png`) });
    await pg.close();
  }
  const plan = existsSync(join(BUILD, "plan.json")) ? JSON.parse(readFileSync(join(BUILD, "plan.json"), "utf8")) : { scenes: [] };
  for (const scene of script.scenes) {
    if (only && scene.id !== only) continue;
    const timing = scene.lines.map((text, i) => {
      const wav = join(BUILD, "audio", `${scene.id}-${i + 1}.wav`);
      if (!existsSync(wav)) throw new Error(`no voice for ${scene.id}-${i + 1}: run video/voice.py first`);
      return { text, seconds: probe(wav), audio: wav };
    });
    const r = await renderScene(browser, scene, timing);
    const entry = { ...r, lines: timing };
    const k = plan.scenes.findIndex((s) => s.id === scene.id);
    if (k >= 0) plan.scenes[k] = entry; else plan.scenes.push(entry);
    console.log(`${scene.id.padEnd(9)} ${r.length.toFixed(1)} s, ${scene.lines.length} lines`);
  }
  plan.scenes.sort((a, b) => script.scenes.findIndex((s) => s.id === a.id) - script.scenes.findIndex((s) => s.id === b.id));
  writeFileSync(join(BUILD, "plan.json"), JSON.stringify(plan, null, 2));
  await browser.close();
})();
