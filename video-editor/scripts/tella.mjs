#!/usr/bin/env node
// Tella API helper (https://www.tella.com/docs) — needs TELLA_API_KEY in video-editor/.env
//   node tella.mjs list [--limit 20] [--workspace]
//   node tella.mjs pull <dest-dir> <videoId> [--raw] [--4k]
//
// `pull` starts an export, polls until Tella finishes rendering it, then downloads
// the file(s). --raw grabs the original camera/screen recordings without cuts
// (needs raw downloads enabled on the video); the default is the finished
// Tella edit as one 1080p MP4.
import { createWriteStream, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const API = "https://api.tella.com/v1";
const KEY = process.env.TELLA_API_KEY;
if (!KEY) {
  console.error("TELLA_API_KEY is not set. Create one at https://www.tella.com/settings/api-keys and put it in video-editor/.env");
  process.exit(1);
}

async function api(path, init = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(API + path, {
      ...init,
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after") || 5);
      await sleep(wait * 1000);
      continue;
    }
    const body = await res.text();
    if (!res.ok) throw new Error(`Tella ${init.method || "GET"} ${path} -> ${res.status}: ${body.slice(0, 300)}`);
    return body ? JSON.parse(body) : {};
  }
  throw new Error("Tella rate limit: gave up after 5 retries");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const val = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);

async function list() {
  const limit = Number(val("--limit", 20));
  const scope = flag("--workspace") ? "workspace" : "personal";
  const { videos } = await api(`/videos?limit=${Math.min(limit, 100)}&scope=${scope}`);
  if (!videos?.length) return console.log("No videos found.");
  for (const v of videos) {
    const date = (v.updatedAt || v.createdAt || "").slice(0, 10);
    console.log(`${v.id.padEnd(24)} ${date}  ${v.aspectRatio || ""}  ${v.name}`);
  }
}

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
}

async function pull(dest, videoId) {
  if (!dest || !videoId) throw new Error("usage: tella.mjs pull <dest-dir> <videoId> [--raw] [--4k]");
  mkdirSync(dest, { recursive: true });
  const body = { granularity: flag("--raw") ? "raw" : "video", resolution: flag("--4k") ? "4k" : "1080p", fps: "30" };
  console.log(`Starting Tella export (${body.granularity}, ${body.resolution})…`);
  const { export: start } = await api(`/videos/${encodeURIComponent(videoId)}/exports`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  // Export ids contain slashes; Tella wants them encoded as one path segment.
  const statusPath = `/videos/${encodeURIComponent(videoId)}/exports/${encodeURIComponent(start.exportId)}`;
  let exp = start;
  while (exp.status !== "completed") {
    if (exp.status === "failed") throw new Error("Tella export failed — try again from the Tella app");
    process.stdout.write(`\r  ${exp.status} ${exp.progress ?? 0}%   `);
    await sleep(4000);
    ({ export: exp } = await api(statusPath));
  }
  console.log("\r  completed 100%   ");
  const url = new URL(exp.downloadUrl);
  const ext = url.pathname.match(/\.(mp4|mov|webm|zip)$/i)?.[1] || "mp4";
  const file = join(dest, `tella-${videoId}${flag("--raw") ? "-raw" : ""}.${ext}`);
  console.log(`Downloading -> ${file}`);
  await download(exp.downloadUrl, file);
  if (ext === "zip") console.log("Raw export is a .zip — unzip it, then run: vid prep <name> <file-you-want>");
  console.log("Done.");
}

const [cmd, ...rest] = args;
const positional = rest.filter((a, i) => !a.startsWith("--") && !["--limit"].includes(rest[i - 1]));
try {
  if (cmd === "list") await list();
  else if (cmd === "pull") await pull(positional[0], positional[1]);
  else console.error("usage: tella.mjs list | pull <dest-dir> <videoId>");
} catch (e) {
  console.error(`error: ${e.message}`);
  process.exit(1);
}
