#!/usr/bin/env node
// Podcast format: one landscape two-shot -> a lightly cut YouTube episode
// + vertical reels with one person on top, the other on the bottom, and captions.
//
//   node podcast.mjs init    <projectDir>             write podcast.json / cuts.json / reels.json
//   node podcast.mjs script  <projectDir>             readable timestamped transcript -> assets/transcript.txt
//   node podcast.mjs scan    <projectDir> [n]         contact sheet of n frames across the video -> renders/scan.png
//   node podcast.mjs frame   <projectDir> [sec]       preview the split-screen framing -> renders/layout.png
//   node podcast.mjs youtube <projectDir>             apply cuts.json -> exports/<name>-youtube.mp4
//   node podcast.mjs verify  <projectDir>             re-transcribe the export, print text around every cut + reel captions
//   node podcast.mjs reels   <projectDir> [id…]       build + render reels.json -> exports/<name>-reel-<id>.mp4
//
// All times are in seconds on assets/edit.mp4 (the output of `vid prep`).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";

const [cmd, dir, ...rest] = process.argv.slice(2);
if (!cmd || !dir) {
  console.error("usage: podcast.mjs <init|script|frame|youtube|reels> <projectDir> [...]");
  process.exit(1);
}
const NAME = basename(dir);
const P = (...p) => join(dir, ...p);
const EDIT = P("assets", "edit.mp4");
const readJSON = (f, def) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : def);
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(1).padStart(4, "0")}`;

function run(bin, args, { quiet = false } = {}) {
  const r = spawnSync(bin, args, { stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit", encoding: "utf8", maxBuffer: 256 << 20 });
  if (r.status !== 0) {
    if (quiet) console.error(r.stderr?.slice(-2000));
    throw new Error(`${bin} failed (${r.status})`);
  }
  return r;
}
const ffmpeg = (args, opts) => run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-stats", "-y", ...args], opts);
function probe(file) {
  const r = run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", file], { quiet: true });
  const j = JSON.parse(r.stdout);
  return { w: j.streams[0].width, h: j.streams[0].height, dur: parseFloat(j.format.duration) };
}
function need(file, hint) {
  if (!existsSync(file)) throw new Error(`${file} not found — ${hint}`);
}

// ------------------------------------------------------------------ config
const DEFAULT_CONFIG = {
  // Which part of the landscape frame goes in each half of the 9:16 reel.
  // cx/cy = center of the crop as a fraction of the source frame (0..1),
  // zoom = 1 uses the full source height; 1.3 punches in 30%.
  top: { label: "me", cx: 0.25, cy: 0.5, zoom: 1.0 },
  bottom: { label: "guest", cx: 0.75, cy: 0.5, zoom: 1.0 },
  // House style (user's choice, 2026-12-01): reels are plain split-screen,
  // no captions and no headline. Set show: true to turn either back on.
  captions: {
    show: false,
    font: "Montserrat",
    size: 66,
    color: "#FFFFFF",
    highlight: "#FFD60A",
    maxWords: 3,
    uppercase: true,
  },
  hook: { show: false, seconds: 0 }, // seconds: 0 = keep the hook on screen for the whole reel
  divider: { height: 6, color: "#000000" },
  exportLufs: -14,
};
const config = () => {
  const c = readJSON(P("podcast.json"), {});
  return { ...DEFAULT_CONFIG, ...c, captions: { ...DEFAULT_CONFIG.captions, ...c.captions }, hook: { ...DEFAULT_CONFIG.hook, ...c.hook }, divider: { ...DEFAULT_CONFIG.divider, ...c.divider } };
};

function cmdInit() {
  if (!existsSync(P("podcast.json"))) writeFileSync(P("podcast.json"), JSON.stringify(DEFAULT_CONFIG, null, 2) + "\n");
  if (!existsSync(P("cuts.json")))
    writeFileSync(P("cuts.json"), JSON.stringify([{ start: 0, end: 0, reason: "example — delete me. Removes this range from the YouTube cut AND every reel." }], null, 2) + "\n");
  if (!existsSync(P("reels.json")))
    writeFileSync(P("reels.json"), JSON.stringify([{ id: "01-example", start: 0, end: 0, hook: "Short headline shown at the top", note: "example — delete me" }], null, 2) + "\n");
  console.log("podcast.json, cuts.json, reels.json ready.");
}

// ------------------------------------------------------------------ transcript
function words() {
  need(P("assets", "transcript.json"), "run vid transcribe first");
  const t = readJSON(P("assets", "transcript.json"));
  const list = Array.isArray(t) ? t : t.words;
  let ws = list.map((w) => ({ text: (w.text ?? w.word).trim(), start: +w.start, end: +w.end })).filter((w) => w.text);
  // Caption fixes for words Whisper misheard, kept in podcast.json so they
  // survive re-renders: { "start": 844.5, "end": 845.2, "text": "two-bed condo" }
  // replaces every word that starts inside [start, end] with the new text,
  // spread evenly over the same time span.
  for (const f of readJSON(P("podcast.json"), {}).transcriptFixes || []) {
    const hit = ws.filter((w) => w.start >= f.start && w.start <= f.end);
    if (!hit.length) {
      console.warn(`  warning: transcript fix "${f.text}" matched no words at ${f.start}-${f.end}`);
      continue;
    }
    const s = hit[0].start, e = hit.at(-1).end;
    const parts = f.text.split(/\s+/).filter(Boolean);
    const step = (e - s) / parts.length;
    const repl = parts.map((text, i) => ({ text, start: s + i * step, end: s + (i + 1) * step }));
    ws = [...ws.filter((w) => w.start < f.start), ...repl, ...ws.filter((w) => w.start > f.end)];
  }
  return ws;
}

function cmdScript() {
  const ws = words();
  const lines = [];
  let cur = null;
  for (const w of ws) {
    const gap = cur ? w.start - cur.end : 0;
    if (!cur || gap > 0.9 || (/[.?!]$/.test(cur.text) && cur.text.length > 60) || cur.text.length > 220) {
      if (cur) lines.push(cur);
      cur = { start: w.start, end: w.end, text: w.text, gapBefore: gap };
    } else {
      cur.text += " " + w.text;
      cur.end = w.end;
    }
  }
  if (cur) lines.push(cur);
  const out = lines.map((l) => `[${fmt(l.start)} - ${fmt(l.end)}]${l.gapBefore > 2 ? ` (${l.gapBefore.toFixed(1)}s pause)` : ""} ${l.text}`).join("\n");
  writeFileSync(P("assets", "transcript.txt"), out + "\n");
  console.log(`assets/transcript.txt: ${lines.length} lines, ${ws.length} words, ${fmt(ws.at(-1)?.end ?? 0)} long`);
}

// ------------------------------------------------------------------ ranges
// Cut points are snapped to the middle of the nearest gap between words, so a
// cut never clips half a word even if cuts.json/reels.json times are rough.
let gapCache;
// dir: "near" (default), "down" (never later than t: reel ends, so the next
// speaker's first word never leaks in), "up" (never earlier than t: reel starts).
function snap(t, dir = "near") {
  if (!gapCache) {
    gapCache = [];
    if (existsSync(P("assets", "transcript.json"))) {
      const ws = words();
      for (let i = 0; i < ws.length - 1; i++) gapCache.push((ws[i].end + ws[i + 1].start) / 2);
      if (ws.length) gapCache.push(Math.max(0, ws[0].start - 0.1), ws.at(-1).end + 0.15);
    }
  }
  let nearest = null;
  for (const g of gapCache) {
    // 0.35s slack: Whisper often stretches a word's end into the following
    // pause, so a strict "never later" rule chopped real last words ("me", "music").
    if (dir === "down" && g > t + 0.35) continue;
    if (dir === "up" && g < t - 0.05) continue;
    if (nearest === null || Math.abs(g - t) < Math.abs(nearest - t)) nearest = g;
  }
  return nearest !== null && Math.abs(nearest - t) < 0.6 ? nearest : t;
}
function cuts() {
  return readJSON(P("cuts.json"), [])
    .filter((c) => c.end > c.start)
    // "exact": true skips snapping — for spots where Whisper's word timings are
    // off and the cut times were checked by ear or by re-transcribing a window.
    .map((c) => (c.exact ? [+c.start, +c.end] : [snap(+c.start), snap(+c.end)]))
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
}
// [start,end] minus all cut ranges -> list of kept segments
function subtract(start, end, cutList) {
  let segs = [[start, end]];
  for (const [cs, ce] of cutList) {
    segs = segs.flatMap(([s, e]) => {
      if (ce <= s || cs >= e) return [[s, e]];
      const out = [];
      if (cs > s) out.push([s, cs]);
      if (ce < e) out.push([ce, e]);
      return out;
    });
  }
  return segs.filter(([s, e]) => e - s > 0.05);
}
// Map a source time to its time in the cut output (null if it was cut).
function mapTime(t, segs) {
  let acc = 0;
  for (const [s, e] of segs) {
    if (t >= s && t <= e) return acc + (t - s);
    acc += e - s;
  }
  return null;
}

// trim+concat filter for a set of segments. 12ms audio fades hide clicks at each cut.
function segmentFilter(segs, vOut = "v", aOut = "a") {
  const parts = segs.map(([s, e], i) => {
    const d = e - s;
    const f = Math.min(0.012, d / 4);
    return (
      `[0:v]trim=start=${s.toFixed(3)}:end=${e.toFixed(3)},setpts=PTS-STARTPTS[v${i}];` +
      `[0:a]atrim=start=${s.toFixed(3)}:end=${e.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=${f.toFixed(3)},afade=t=out:st=${(d - f).toFixed(3)}:d=${f.toFixed(3)}[a${i}]`
    );
  });
  const inputs = segs.map((_, i) => `[v${i}][a${i}]`).join("");
  return parts.join(";") + `;${inputs}concat=n=${segs.length}:v=1:a=1[${vOut}][${aOut}]`;
}
function withFilterScript(filter, fn) {
  const f = P("renders", `_filter-${process.pid}.txt`);
  mkdirSync(P("renders"), { recursive: true });
  writeFileSync(f, filter);
  try {
    return fn(f);
  } finally {
    rmSync(f, { force: true });
  }
}

// ------------------------------------------------------------------ youtube
function cmdYoutube() {
  need(EDIT, "run vid prep first");
  const { dur } = probe(EDIT);
  const c = cuts();
  const segs = subtract(0, dur, c);
  const kept = segs.reduce((a, [s, e]) => a + e - s, 0);
  console.log(`YouTube cut: ${c.length} cuts, ${fmt(dur)} -> ${fmt(kept)} (removed ${(dur - kept).toFixed(1)}s)`);
  mkdirSync(P("exports"), { recursive: true });
  const out = P("exports", `${NAME}-youtube.mp4`);
  const lufs = config().exportLufs;
  withFilterScript(segmentFilter(segs) + `;[a]loudnorm=I=${lufs}:TP=-1:LRA=11[an]`, (script) =>
    ffmpeg(["-i", EDIT, "-/filter_complex", script, "-map", "[v]", "-map", "[an]",
      "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-movflags", "+faststart", out]),
  );
  // YouTube chapters-friendly thumbnail candidate
  ffmpeg(["-t", "60", "-i", out, "-vf", "thumbnail=300", "-frames:v", "1", "-q:v", "2", P("exports", `${NAME}-youtube-thumb.jpg`)], { quiet: true });
  console.log(`-> exports/${NAME}-youtube.mp4 + exports/${NAME}-youtube-thumb.jpg`);
}

// ------------------------------------------------------------------ layout
const HALF_W = 1080, HALF_H = 960; // each half of a 1080x1920 reel
function cropFor(box, src) {
  const zoom = Math.max(1, box.zoom || 1);
  let h = Math.min(src.h, src.h / zoom);
  let w = h * (HALF_W / HALF_H);
  if (w > src.w) { w = src.w; h = w * (HALF_H / HALF_W); }
  const even = (n) => Math.round(n / 2) * 2;
  w = even(w); h = even(h);
  const x = even(Math.min(src.w - w, Math.max(0, box.cx * src.w - w / 2)));
  const y = even(Math.min(src.h - h, Math.max(0, box.cy * src.h - h / 2)));
  return `crop=${w}:${h}:${x}:${y},scale=${HALF_W}:${HALF_H}:flags=lanczos,setsar=1`;
}
function stackFilter(src, cfg, vin = "v", vout = "vs") {
  return `[${vin}]split=2[top0][bot0];[top0]${cropFor(cfg.top, src)}[top];[bot0]${cropFor(cfg.bottom, src)}[bot];[top][bot]vstack=inputs=2[${vout}]`;
}

// Contact sheet of frames spread across the whole video, to check what the
// footage actually shows (are both faces in frame? is the camera handheld?)
// before choosing a reel layout. Works on raw footage, before `vid prep`.
function cmdScan(n = "24") {
  let file = EDIT;
  if (!existsSync(file)) {
    const raw = spawnSync("sh", ["-c", `ls -t "${P("raw")}"/*.{mp4,MP4,mov,MOV,m4v,mkv,webm} 2>/dev/null | head -1`], { encoding: "utf8" }).stdout.trim();
    if (!raw) throw new Error("no footage — put the video in raw/ or run vid prep");
    file = raw;
  }
  const { dur } = probe(file);
  const count = Math.max(4, Math.min(48, +n));
  const cols = 6;
  const outDir = P("renders", "scan");
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const times = [];
  for (let i = 0; i < count; i++) {
    const t = (dur * (i + 0.5)) / count;
    times.push(t);
    ffmpeg(["-ss", t.toFixed(2), "-i", file, "-frames:v", "1", "-vf", "scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2", P("renders", "scan", `${String(i).padStart(2, "0")}.png`)], { quiet: true });
  }
  ffmpeg(["-framerate", "1", "-i", join(outDir, "%02d.png"), "-vf", `tile=${cols}x${Math.ceil(count / cols)}:padding=6:color=white`, "-frames:v", "1", P("renders", "scan.png")], { quiet: true });
  console.log(`renders/scan.png — ${count} frames across ${fmt(dur)} of ${basename(file)}, left-to-right, top-to-bottom:`);
  console.log(times.map((t, i) => `#${i + 1} ${fmt(t)}`).join("  "));
}

function cmdFrame(t = "30") {
  need(EDIT, "run vid prep first");
  const src = probe(EDIT);
  const cfg = config();
  mkdirSync(P("renders"), { recursive: true });
  const sec = Math.min(+t, src.dur - 0.1);
  ffmpeg(["-ss", String(sec), "-i", EDIT, "-frames:v", "1", "-q:v", "2", P("renders", "source.png")], { quiet: true });
  ffmpeg(["-ss", String(sec), "-i", EDIT, "-filter_complex", stackFilter(src, cfg, "0:v", "vs") + ";[vs]scale=540:960[o]", "-map", "[o]", "-frames:v", "1", P("renders", "layout.png")], { quiet: true });
  console.log(`renders/source.png (full frame at ${fmt(sec)}) + renders/layout.png (reel framing: top=${cfg.top.label}, bottom=${cfg.bottom.label})`);
}

// ------------------------------------------------------------------ reels
function groupWords(ws, maxWords) {
  const groups = [];
  let g = null;
  for (const w of ws) {
    const brk = !g || g.words.length >= maxWords || w.start - g.end > 0.45 || /[.?!,]$/.test(g.words.at(-1).text) || w.end - g.start > 1.8;
    if (brk) {
      if (g) groups.push(g);
      g = { start: w.start, end: w.end, words: [w] };
    } else {
      g.words.push(w);
      g.end = w.end;
    }
  }
  if (g) groups.push(g);
  groups.forEach((g, i) => {
    const next = groups[i + 1];
    g.end = next ? Math.min(next.start, g.end + 0.4) : g.end + 0.4;
  });
  return groups;
}
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function reelHTML({ id, dur, groups, hook, cfg }) {
  const c = cfg.captions;
  if (!c.show) groups = [];
  const caps = groups
    .map((g, gi) => `        <div class="cap" id="g${gi}">${g.words.map((w, wi) => `<span class="w" id="g${gi}w${wi}">${esc(c.uppercase ? w.text.toUpperCase() : w.text)}</span>`).join(" ")}</div>`)
    .join("\n");
  const timeline = groups
    .map((g, gi) => {
      const lines = [
        `tl.set("#g${gi}", { opacity: 1, visibility: "visible" }, ${g.start.toFixed(3)});`,
        `tl.fromTo("#g${gi}", { scale: 0.92 }, { scale: 1, duration: 0.12, ease: "back.out(2)" }, ${g.start.toFixed(3)});`,
        ...g.words.map((w, wi) => `tl.set("#g${gi}w${wi}", { color: HI }, ${w.start.toFixed(3)});`),
        `tl.set("#g${gi}", { opacity: 0, visibility: "hidden" }, ${g.end.toFixed(3)});`,
      ];
      return "      " + lines.join("\n      ");
    })
    .join("\n");
  const hookEnd = cfg.hook.seconds > 0 ? Math.min(cfg.hook.seconds, dur) : dur;
  const showHook = cfg.hook.show && hook;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=1920" />
    <title>${esc(NAME)} reel ${esc(id)}</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <link href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(c.font)}:wght@800;900&display=block" rel="stylesheet" />
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 1080px; height: 1920px; overflow: hidden; background: #000; }
      #stack { position: absolute; inset: 0; overflow: hidden; }
      #stack-video { width: 1080px; height: 1920px; display: block; }
      #divider { position: absolute; left: 0; right: 0; top: ${960 - cfg.divider.height / 2}px; height: ${cfg.divider.height}px; background: ${cfg.divider.color}; }
      .cap {
        position: absolute; left: 60px; right: 60px; top: 960px; transform-origin: 50% 50%;
        translate: 0 -50%; text-align: center; opacity: 0; visibility: hidden;
        font-family: "${c.font}", sans-serif; font-weight: 900; font-size: ${c.size}px; line-height: 1.1;
        color: ${c.color}; letter-spacing: 0.01em;
        -webkit-text-stroke: 10px #000; paint-order: stroke fill;
        text-shadow: 0 6px 18px rgba(0,0,0,0.55);
      }
      #hook {
        position: absolute; top: 90px; left: 0; right: 0; margin: 0 auto; width: fit-content; max-width: 920px;
        padding: 18px 30px; border-radius: 18px; background: #fff; color: #000; text-align: center;
        font-family: "${c.font}", sans-serif; font-weight: 800; font-size: 50px; line-height: 1.15;
        box-shadow: 0 10px 30px rgba(0,0,0,0.35);
      }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${dur.toFixed(3)}" data-width="1080" data-height="1920">
      <div id="stack">
        <video id="stack-video" data-start="0" data-duration="${dur.toFixed(3)}" data-track-index="0" src="assets/split.mp4" muted playsinline></video>
      </div>
      <audio id="stack-audio" data-start="0" data-duration="${dur.toFixed(3)}" data-track-index="2" data-volume="1" src="assets/split.mp4"></audio>
      <div id="divider"></div>
${showHook ? `      <div id="hook">${esc(hook)}</div>\n` : ""}${caps}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const HI = "${c.highlight}";
      const tl = gsap.timeline({ paused: true });
${showHook ? `      tl.fromTo("#hook", { opacity: 0, y: -20 }, { opacity: 1, y: 0, duration: 0.35, ease: "power3.out" }, 0);\n      ${hookEnd < dur ? `tl.to("#hook", { opacity: 0, duration: 0.25 }, ${(hookEnd - 0.25).toFixed(3)});` : ""}\n` : ""}${timeline}
      tl.set({}, {}, ${dur.toFixed(3)});
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
}

// A reel is one stretch (start/end) or, for a highlight/trailer reel, a list of
// clips [[start,end],…] played in the order given. Every clip boundary snaps to
// a word gap (starts forward, ends backward) so no phrase is chopped. A clip
// written [start, end, "exact"] skips snapping (times checked by ear or by
// re-transcribing that window, where the main transcript's timing is off).
function reelSegs(r, cutList) {
  const ranges = r.clips?.length ? r.clips : [[r.start, r.end]];
  return ranges.flatMap(([s, e, x]) =>
    x === "exact" ? subtract(+s, +e, cutList) : subtract(snap(+s, "up"), snap(+e, "down"), cutList));
}

function cmdReels(only) {
  need(EDIT, "run vid prep first");
  const reels = readJSON(P("reels.json"), []).filter((r) => (r.clips?.length || r.end > r.start) && (!only.length || only.includes(r.id)));
  if (!reels.length) throw new Error("no reels to build — add entries to reels.json (start/end in seconds, from assets/transcript.txt)");
  const src = probe(EDIT);
  const cfg = config();
  const allWords = words();
  const cutList = cuts();
  mkdirSync(P("exports"), { recursive: true });

  for (const r of reels) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(r.id)) throw new Error(`reel id "${r.id}" must be kebab-case`);
    const segs = reelSegs(r, cutList);
    const dur = segs.reduce((a, [s, e]) => a + e - s, 0);
    const span = r.clips?.length ? `${r.clips.length} clips` : `${fmt(r.start)}-${fmt(r.end)}`;
    console.log(`\n== reel ${r.id}: ${span} -> ${dur.toFixed(1)}s${segs.length > 1 ? ` (${segs.length - 1} join(s))` : ""}`);
    const out = P("exports", `${NAME}-reel-${r.id}.mp4`);

    // No text on screen: FFmpeg does the whole reel in one pass (seconds, not
    // minutes): cut, stack the two people, draw the divider, level the audio.
    if (!cfg.captions.show && !(cfg.hook.show && r.hook)) {
      const dh = cfg.divider.height;
      const div = dh > 0 ? `,drawbox=x=0:y=${960 - dh / 2}:w=1080:h=${dh}:color=${cfg.divider.color.replace("#", "0x")}:t=fill` : "";
      withFilterScript(segmentFilter(segs, "v", "a") + ";" + stackFilter(src, cfg, "v", "vs0") + `;[vs0]null${div}[vs];[a]loudnorm=I=${cfg.exportLufs}:TP=-1:LRA=11[an]`, (script) =>
        ffmpeg(["-i", EDIT, "-/filter_complex", script, "-map", "[vs]", "-map", "[an]",
          "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p", "-r", "30",
          "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-movflags", "+faststart", out]),
      );
      console.log(`-> exports/${NAME}-reel-${r.id}.mp4 (${dur.toFixed(1)}s, no text)`);
      continue;
    }
    const rd = P("reels", r.id);
    mkdirSync(join(rd, "assets"), { recursive: true });
    mkdirSync(join(rd, "renders"), { recursive: true });

    // 1. FFmpeg: cut the segment(s) and stack the two people vertically.
    withFilterScript(segmentFilter(segs, "v", "a") + ";" + stackFilter(src, cfg, "v", "vs"), (script) =>
      ffmpeg(["-i", EDIT, "-/filter_complex", script, "-map", "[vs]", "-map", "[a]",
        "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p", "-r", "30",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", join(rd, "assets", "split.mp4")]),
    );

    // 2. Captions: words inside the kept segments, re-timed to reel time.
    const ws = allWords
      // A word that starts inside a kept segment stays in the captions even if
      // Whisper's end time runs past the cut (it often does); clamp its end.
      .map((w) => {
        const seg = segs.find(([s, e]) => w.start >= s && w.start <= e);
        if (!seg) return { ...w, start: null, end: null };
        return { ...w, start: mapTime(w.start, segs), end: mapTime(Math.min(w.end, seg[1]), segs) };
      })
      .filter((w) => w.start !== null && w.end !== null && w.end > w.start);
    const groups = groupWords(ws, cfg.captions.maxWords);

    // 3. HyperFrames composition.
    writeFileSync(join(rd, "index.html"), reelHTML({ id: r.id, dur, groups, hook: r.hook, cfg }));
    writeFileSync(join(rd, "meta.json"), JSON.stringify({ id: `${NAME}-${r.id}`, name: `${NAME} ${r.id}`, width: 1080, height: 1920, fps: 30 }, null, 2));
    writeFileSync(join(rd, "hyperframes.json"), JSON.stringify({ $schema: "https://hyperframes.heygen.com/schema/hyperframes.json", paths: { assets: "assets" } }, null, 2));

    // 4. Render, then loudness-normalize into exports/.
    const lint = spawnSync("npx", ["--yes", "hyperframes", "lint"], { cwd: rd, encoding: "utf8" });
    if (lint.status !== 0) {
      console.error(lint.stdout + lint.stderr);
      throw new Error(`lint failed for reel ${r.id}`);
    }
    const render = spawnSync("npx", ["--yes", "hyperframes", "render", "--quality", "standard", "--output", "renders/reel.mp4"], { cwd: rd, encoding: "utf8" });
    if (render.status !== 0) {
      console.error((render.stdout + render.stderr).slice(-3000));
      throw new Error(`render failed for reel ${r.id}`);
    }
    ffmpeg(["-i", join(rd, "renders", "reel.mp4"), "-af", `loudnorm=I=${cfg.exportLufs}:TP=-1:LRA=11`, "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-movflags", "+faststart", out], { quiet: true });
    console.log(`-> exports/${NAME}-reel-${r.id}.mp4 (${dur.toFixed(1)}s, ${groups.length} caption groups)`);
  }
}

// Listen-back check. Whisper's word timings can drift by seconds in noisy
// stretches, so a cut that looks right on paper can miss. This re-transcribes
// the finished YouTube export and prints what is actually heard around every
// cut, plus each reel's full caption text, for a human/Claude to read.
function cmdVerify() {
  // `verify reels [id…]` skips the (slow) YouTube check and only checks reels.
  const reelsOnly = rest[0] === "reels";
  const tmp = P("renders", "verify");
  mkdirSync(tmp, { recursive: true });
  if (!reelsOnly) verifyYoutube(tmp);
  verifyReels(tmp, reelsOnly ? rest.slice(1) : []);
}
function verifyYoutube(tmp) {
  const yt = P("exports", `${NAME}-youtube.mp4`);
  need(yt, "run vid podcast youtube first");
  const { dur } = probe(EDIT);
  const segs = subtract(0, dur, cuts());
  const joins = [];
  let acc = 0;
  for (let i = 0; i < segs.length - 1; i++) {
    acc += segs[i][1] - segs[i][0];
    joins.push(acc);
  }
  const wav = join(tmp, "youtube.wav");
  ffmpeg(["-i", yt, "-vn", "-ac", "1", "-ar", "16000", wav], { quiet: true });
  rmSync(join(tmp, "transcript.json"), { force: true });
  console.log("Re-transcribing the YouTube export to check every cut…");
  spawnSync("npx", ["--yes", "hyperframes", "transcribe", wav, "--model", "small.en", "--json"], { encoding: "utf8", maxBuffer: 256 << 20 });
  need(join(tmp, "transcript.json"), "transcription of the export failed");
  const heard = readJSON(join(tmp, "transcript.json"));
  console.log(`\n== YouTube: what you hear around each of the ${joins.length} cut(s) (| marks the cut)`);
  joins.forEach((t, i) => {
    const before = heard.filter((w) => w.start >= t - 6 && w.start < t).map((w) => w.text).join(" ");
    const after = heard.filter((w) => w.start >= t && w.start < t + 6).map((w) => w.text).join(" ");
    console.log(`  ${i + 1}. [${fmt(t)}] …${before} | ${after}…`);
  });
}
function verifyReels(tmp, only) {
  // Reels: re-transcribe each export and print its first words, last words and
  // what is heard around every join (highlight reels have many).
  console.log("\n== Reels: what you hear at the start, at each join (|) and at the end");
  for (const r of readJSON(P("reels.json"), []).filter((r) => (r.clips?.length || r.end > r.start) && (!only.length || only.includes(r.id)))) {
    const f = P("exports", `${NAME}-reel-${r.id}.mp4`);
    if (!existsSync(f)) continue;
    const segs = reelSegs(r, cuts());
    const w = join(tmp, `reel-${r.id}.wav`);
    ffmpeg(["-i", f, "-vn", "-ac", "1", "-ar", "16000", w], { quiet: true });
    rmSync(join(tmp, "transcript.json"), { force: true });
    spawnSync("npx", ["--yes", "hyperframes", "transcribe", w, "--model", "small.en", "--json"], { encoding: "utf8", maxBuffer: 256 << 20 });
    if (!existsSync(join(tmp, "transcript.json"))) { console.log(`  ${r.id}: transcription failed`); continue; }
    const h = readJSON(join(tmp, "transcript.json"));
    const say = (a, b) => h.filter((x) => x.start >= a && x.start < b).map((x) => x.text).join(" ");
    const total = segs.reduce((a, [s, e]) => a + e - s, 0);
    console.log(`  ${r.id} (${total.toFixed(1)}s)\n    start: ${say(0, 4)}…`);
    let t = 0;
    segs.slice(0, -1).forEach(([s, e], i) => { t += e - s; console.log(`    ${i + 1}. [${t.toFixed(1)}s] …${say(t - 4, t)} | ${say(t, t + 4)}…`); });
    console.log(`    end: …${say(total - 4, total + 1)}`);
  }
}

try {
  if (cmd === "init") cmdInit();
  else if (cmd === "verify") cmdVerify();
  else if (cmd === "script") cmdScript();
  else if (cmd === "frame") cmdFrame(rest[0]);
  else if (cmd === "scan") cmdScan(rest[0]);
  else if (cmd === "youtube") cmdYoutube();
  else if (cmd === "reels") cmdReels(rest);
  else throw new Error(`unknown podcast command "${cmd}"`);
} catch (e) {
  console.error(`error: ${e.message}`);
  process.exit(1);
}
