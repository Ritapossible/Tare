// Joins the rendered scenes (video/graphs/render.cjs) into the final video, styled like the first
// demo: each scene inside a desktop browser window on a white backdrop, its title bar on top,
// crossfades between scenes, the voice line by line, and dark subtitles under the window.
//
//   node video/graphs/assemble.mjs <buildDir> <out.mp4>
//
// Also writes <out>.srt next to the video for X or YouTube captions.
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const BUILD = process.argv[2];
const OUT = process.argv[3] ?? join(BUILD, "tare-graph-sharding.mp4");
const XFADE = 0.4;
const plan = JSON.parse(readFileSync(join(BUILD, "plan.json"), "utf8"));
const run = (args) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });
const probe = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());

// scene start times on the joined timeline
const starts = [0];
for (let i = 1; i < plan.scenes.length; i++) starts.push(starts[i - 1] + plan.scenes[i - 1].length - XFADE);
const total = starts.at(-1) + plan.scenes.at(-1).length;

// subtitles: one cue per narration line, under the window (it ends at y 972)
const ts = (s) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${(s % 60).toFixed(2).padStart(5, "0")}`;
let ass = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,Inter Display Medium,38,&H00171717,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,2,190,190,20,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
const cues = [];
const voice = [];
plan.scenes.forEach((sc, i) => {
  sc.lines.forEach((l, k) => {
    const at = starts[i] + sc.starts[k];
    cues.push({ from: at, to: at + l.seconds + 0.15, text: l.text });
    voice.push({ file: l.audio, at });
  });
});
for (const c of cues) ass += `Dialogue: 0,${ts(c.from)},${ts(c.to)},Sub,,0,0,0,,${c.text}\n`;
const assFile = join(BUILD, "subtitles.ass");
writeFileSync(assFile, ass);
const srtTime = (s) => { const ms = Math.round(s * 1000); const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sec = Math.floor((ms % 60000) / 1000); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`; };
writeFileSync(OUT.replace(/\.mp4$/, ".srt"), cues.map((c, n) => `${n + 1}\n${srtTime(c.from)} --> ${srtTime(c.to)}\n${c.text}\n`).join("\n"));

// video: crossfade chain; audio: every line delayed to its cue
const inputs = plan.scenes.flatMap((s) => ["-i", s.clip]);
let filter = "", prev = "0:v";
for (let i = 1; i < plan.scenes.length; i++) {
  const out = `x${i}`;
  filter += `[${prev}][${i}:v]xfade=transition=fade:duration=${XFADE}:offset=${(starts[i]).toFixed(3)}[${out}];`;
  prev = out;
}
// window: page (1600x900) at (160, 72) with rounded bottom corners, on the white backdrop; each
// scene's title bar at (160, 24), switched at the middle of each crossfade
const BG = plan.scenes.length, MASK = BG + 1, BAR0 = BG + 2;
inputs.push("-loop", "1", "-framerate", "30", "-i", join(BUILD, "frame-bg.png"), "-loop", "1", "-framerate", "30", "-i", join(BUILD, "frame-mask.png"));
plan.scenes.forEach((sc) => inputs.push("-loop", "1", "-framerate", "30", "-i", sc.bar));
filter += `[${prev}]format=rgba[win];[${MASK}:v]format=gray[mask];[win][mask]alphamerge[winA];[${BG}:v]format=rgba[bg];[bg][winA]overlay=160:72:shortest=1:format=auto[f0];`;
plan.scenes.forEach((sc, i) => {
  const from = i ? starts[i] + XFADE / 2 : 0, to = i + 1 < plan.scenes.length ? starts[i + 1] + XFADE / 2 : total + 1;
  filter += `[f${i}][${BAR0 + i}:v]overlay=160:24:format=auto:enable='between(t,${from.toFixed(3)},${to.toFixed(3)})'[f${i + 1}];`;
});
filter += `[f${plan.scenes.length}]subtitles=${assFile}:fontsdir=/usr/share/fonts,format=yuv420p[v];`;
const A0 = BAR0 + plan.scenes.length;
voice.forEach((v, k) => {
  inputs.push("-i", v.file);
  const ms = Math.round(v.at * 1000);
  filter += `[${A0 + k}:a]adelay=${ms}|${ms},aformat=channel_layouts=stereo[a${k}];`;
});
filter += `${voice.map((_, k) => `[a${k}]`).join("")}amix=inputs=${voice.length}:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]`;
run([...inputs, "-filter_complex", filter, "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", total.toFixed(2), OUT]);
console.log(`${OUT}: ${probe(OUT).toFixed(1)} s, ${plan.scenes.length} scenes, ${voice.length} voice lines`);
