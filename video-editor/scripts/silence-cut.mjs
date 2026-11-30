#!/usr/bin/env node
// Remove dead air from a talking-head recording, frame-accurately.
//   node silence-cut.mjs <in.mp4> <out.mp4> [--noise -35] [--min 0.4] [--pad 0.08]
//
// 1. ffmpeg silencedetect finds quiet stretches longer than --min seconds.
// 2. We keep everything else, plus --pad seconds either side so words aren't clipped.
// 3. A single select/aselect filter pass cuts video and audio together (no
//    keyframe drift, which the concat-demuxer approach suffers from).
import { spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : def;
};
const [input, output] = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1] || "").startsWith("--"));
if (!input || !output) {
  console.error("usage: silence-cut.mjs <in> <out> [--noise -35] [--min 0.4] [--pad 0.08]");
  process.exit(1);
}
const NOISE = opt("--noise", -35);
const MIN = opt("--min", 0.4);
const PAD = opt("--pad", 0.08);

const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", input], { encoding: "utf8" });
const total = parseFloat(probe.stdout);
if (!total) throw new Error(`could not read duration of ${input}`);

const det = spawnSync("ffmpeg", ["-hide_banner", "-i", input, "-af", `silencedetect=noise=${NOISE}dB:d=${MIN}`, "-f", "null", "-"], { encoding: "utf8", maxBuffer: 64 << 20 });
const starts = [...det.stderr.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, +m[1]));
const ends = [...det.stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
// A recording that ends in silence has a start with no matching end.
while (ends.length < starts.length) ends.push(total);

// Keep segments = gaps between silences, padded.
const keep = [];
let cursor = 0;
starts.forEach((s, i) => {
  const segEnd = Math.min(total, s + PAD);
  if (segEnd - cursor > 0.1) keep.push([cursor, segEnd]);
  cursor = Math.max(cursor, ends[i] - PAD);
});
if (total - cursor > 0.1) keep.push([cursor, total]);

const kept = keep.reduce((a, [s, e]) => a + e - s, 0);
console.log(`  ${starts.length} silences found, keeping ${keep.length} segments: ${total.toFixed(1)}s -> ${kept.toFixed(1)}s (cut ${(total - kept).toFixed(1)}s)`);

if (starts.length === 0) {
  spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-c", "copy", output], { stdio: "inherit" });
  process.exit(0);
}

const expr = keep.map(([s, e]) => `between(t,${s.toFixed(3)},${e.toFixed(3)})`).join("+");
const filter = `[0:v]select='${expr}',setpts=N/FRAME_RATE/TB[v];[0:a]aselect='${expr}',asetpts=N/SR/TB[a]`;
// Long edits produce long filters, so pass it via a script file.
const dir = mkdtempSync(join(tmpdir(), "vid-cut-"));
const script = join(dir, "filter.txt");
writeFileSync(script, filter);
const r = spawnSync(
  "ffmpeg",
  ["-hide_banner", "-loglevel", "error", "-stats", "-y", "-i", input, "-/filter_complex", script,
   "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
   "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-shortest", "-movflags", "+faststart", output],
  { stdio: "inherit" },
);
rmSync(dir, { recursive: true, force: true });
process.exit(r.status ?? 1);
