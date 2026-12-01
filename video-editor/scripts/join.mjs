#!/usr/bin/env node
// Join one or more phone recordings into a single clean episode file.
//   node join.mjs <projectDir> [--ignore-rotation] [--keep-hdr] [files…]
//
// Handles what iPhone footage throws at you:
//  - parts recorded separately (ordered by their recording time, not filename)
//  - HDR (HLG/PQ) -> SDR BT.709 via Apple VideoToolbox, so colours aren't washed out
//  - a wrong portrait rotation tag on landscape footage (--ignore-rotation)
//  - extra spatial-audio tracks ffmpeg can't decode (only the first audio track is used)
//  - variable frame rate -> constant 30fps
// Output: raw/episode.mp4 (H.264 CRF 16), ready for `vid prep <name> raw/episode.mp4`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { join, basename } from "node:path";

const args = process.argv.slice(2);
const dir = args[0];
const ignoreRotation = args.includes("--ignore-rotation");
const keepHdr = args.includes("--keep-hdr");
const raw = join(dir, "raw");
let files = args.slice(1).filter((a) => !a.startsWith("--"));
if (!files.length)
  files = readdirSync(raw)
    .filter((f) => /\.(mov|mp4|m4v|mkv)$/i.test(f) && !f.startsWith("episode") && !f.startsWith("_"))
    .map((f) => join(raw, f));
if (!files.length) {
  console.error(`no videos in ${raw}`);
  process.exit(1);
}

function info(f) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries",
    "format=duration:format_tags=creation_time,com.apple.quicktime.creationdate:stream=codec_type,width,height,color_transfer:stream_side_data=rotation",
    "-of", "json", f], { encoding: "utf8" });
  const j = JSON.parse(r.stdout);
  const v = j.streams.find((s) => s.codec_type === "video");
  const rot = (v.side_data_list || []).find((s) => "rotation" in s)?.rotation ?? 0;
  const tags = j.format.tags || {};
  return {
    file: f,
    dur: +j.format.duration,
    created: new Date(tags["com.apple.quicktime.creationdate"] || tags.creation_time || 0).getTime(),
    hdr: ["arib-std-b67", "smpte2084"].includes(v.color_transfer),
    rotation: rot,
    w: v.width,
    h: v.height,
  };
}

const parts = files.map(info).sort((a, b) => a.created - b.created || a.file.localeCompare(b.file));
const total = parts.reduce((a, p) => a + p.dur, 0);
console.log(`Joining ${parts.length} part(s) in recording order (${(total / 60).toFixed(1)} min total):`);
parts.forEach((p, i) =>
  console.log(`  ${i + 1}. ${basename(p.file)}  ${(p.dur / 60).toFixed(1)} min  ${p.w}x${p.h}${p.hdr ? "  HDR" : ""}${p.rotation ? `  rotation ${p.rotation}°${ignoreRotation ? " (ignored)" : ""}` : ""}`),
);

const tmp = join(raw, "_join");
mkdirSync(tmp, { recursive: true });
const list = [];
parts.forEach((p, i) => {
  const out = join(tmp, `part${i + 1}.mp4`);
  const rotated = p.rotation && !ignoreRotation && Math.abs(p.rotation) % 180 === 90;
  const [W, H] = rotated ? [1080, 1920] : [1920, 1080];
  // Decode on the GPU; scale_vt also does the HDR->SDR tone mapping.
  const vt = p.hdr && !keepHdr
    ? `scale_vt=w=${p.w}:h=${p.h}:color_matrix=bt709:color_primaries=bt709:color_transfer=bt709,hwdownload,format=p010le,`
    : "hwdownload,format=nv12,";
  const rotate = rotated ? (p.rotation === -90 ? "transpose=1," : "transpose=2,") : "";
  const vf = `${vt}${rotate}fps=30,scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p`;
  console.log(`\nPart ${i + 1}/${parts.length}: converting…`);
  const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-stats", "-y",
    "-noautorotate", "-hwaccel", "videotoolbox", "-hwaccel_output_format", "videotoolbox_vld",
    "-i", p.file, "-map", "0:v:0", "-map", "0:a:0", "-vf", vf,
    "-c:v", "libx264", "-preset", "fast", "-crf", "16",
    "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
    "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2", out], { stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`conversion failed for ${basename(p.file)}`);
    process.exit(1);
  }
  list.push(`file '${out.replace(/'/g, "'\\''")}'`);
});

const listFile = join(tmp, "list.txt");
writeFileSync(listFile, list.join("\n") + "\n");
const episode = join(raw, "episode.mp4");
const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", listFile,
  "-c", "copy", "-movflags", "+faststart", episode], { stdio: "inherit" });
if (r.status !== 0) process.exit(1);
rmSync(tmp, { recursive: true, force: true });

// Where each part starts in the joined file, so transcript times can be traced back.
let t = 0;
const map = parts.map((p) => { const m = { part: basename(p.file), startsAt: +t.toFixed(3), duration: +p.dur.toFixed(3) }; t += p.dur; return m; });
writeFileSync(join(dir, "parts.json"), JSON.stringify(map, null, 2) + "\n");
console.log(`\n-> raw/episode.mp4 (${(total / 60).toFixed(1)} min). Part start times saved in parts.json.`);
