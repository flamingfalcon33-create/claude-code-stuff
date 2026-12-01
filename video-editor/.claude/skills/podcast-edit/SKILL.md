---
name: podcast-edit
description: Edit a landscape two-person podcast (e.g. filmed in a car) into (1) a lightly cut YouTube episode with bad moments removed and (2) several vertical reels with one person on the top half, the other on the bottom half, plus word-by-word captions. Use when the user mentions a podcast, a two-shot, a car conversation, "cut the bad parts", "make reels/shorts/clips from this episode".
---

# Podcast → YouTube episode + split-screen reels

Style is deliberately bare-bones: no motion graphics, no music, no zooms. The YouTube version is the full conversation minus the bad moments. Each reel is the two people stacked vertically, with captions on the seam between them and an optional one-line hook at the top. Everything goes through `bin/vid` (run it from `video-editor/`).

## Before you start: read LESSONS.md
Read `LESSONS.md` in this skill's folder first. It holds rules learned from past mistakes, and they override anything below.

`bin/vid` lives at `/Users/zackmckeever1/Desktop/Business/Claude Code Stuff/video-editor/bin/vid`. Run it from that `video-editor/` folder (or use the full path).

## Learning loop (do this every time; it is part of the job)
Whenever the user corrects you ("no, that cut was wrong", "my face is cropped", "don't cut that kind of thing"), or a command fails or produces a bad result:
1. Fix it.
2. Right away, add a dated rule to the top of `LESSONS.md`: the rule in bold, then what happened.
3. If the fix belongs in the process, also update this SKILL.md or the script (`bin/vid`, `scripts/*.mjs`) so it can't happen again. A rule in code beats a rule in prose.
4. Commit with a message like `Lesson: snap cuts to word gaps` and push.
Also record preferences the user states ("I like 2-word captions", "always keep the swearing"). Taste counts as a lesson too. For podcast taste, update the defaults in `podcast.json` / `scripts/podcast.mjs`.


## 1. Ingest
- Ask where the file is if you don't know. If it's in Tella, use `bin/vid tella pull`.
- `bin/vid new <name>` (16:9, because the YouTube version stays landscape), then copy the file into `projects/<name>/raw/`.
- Phone footage, or several parts of one conversation: `bin/vid join <name>` → `raw/episode.mp4`. This puts the parts in recording order and fixes HDR and stray audio tracks. Check the scan: if anything is sideways, re-run with `--ignore-rotation`.
- `bin/vid prep <name> --min 1.0`. This only trims pauses longer than 1s, which keeps the conversation feeling natural. Car audio is noisy: if nothing gets cut, retry with `--noise -30`.
- Run `bin/vid transcribe <name>` in the background. It takes a while for long episodes. Use `--model medium.en` if `small.en` mishears a lot (road noise, two voices). Skim the transcript for garbage before going on.
- `bin/vid podcast init <name>` and `bin/vid podcast script <name>` → `assets/transcript.txt` (timestamped lines).

## 2. Scan the footage (before any layout decision)
- `bin/vid podcast scan <name> 24` → `renders/scan.png`, 24 frames spread across the whole video. It works on raw footage, so run it before `prep` to catch problems early. READ the image.
- Note for each frame: are both faces visible? Is the camera handheld or mounted? Is it pointed at something useless (floor, console, a thumb)?
- **Both faces visible in most frames** → continue to framing (step 3).
- **Otherwise** → stop and show the user what you saw, then offer reel layouts that fit the footage:
  - (a) Captions-first: the best available footage, center-cropped to fill 9:16, with large captions and speaker names.
  - (b) Split screen only where both faces are visible: pick reel moments from those stretches.
  - (c) Re-shoot tip for next time: phone mounted on the dash or windshield, landscape, 0.5x lens, both faces in frame.
  - Record the user's choice as a lesson.

## 3. Framing (do this before picking reels)
- `bin/vid podcast frame <name> 60` → `renders/source.png` (full frame) and `renders/layout.png` (the reel framing). Read both images.
- Ask the user once which person is them. The user goes on TOP, the guest on the BOTTOM. Edit `podcast.json`:
  - `top.cx` / `bottom.cx`: horizontal center of each person (0–1 of frame width). `cy` is the vertical center. `zoom` > 1 punches in. Each half needs a 1080:960 crop, so with zoom 1 a crop is about 63% of the frame width. If the two people sit close together, their crops will overlap; that's fine.
  - `top.label` / `bottom.label`: names, for your own notes.
- Re-run `frame` until both faces are centered with headroom. Check a second timestamp too, because people lean in cars.

## 4. YouTube cut
Read `assets/transcript.txt` in full (in chunks for long episodes). Propose cuts as a table: `start–end | quote | reason`. Good reasons:
- false starts, stumbles, "wait, let me say that again"
- long tangents that go nowhere, dead air, eating or driving chatter ("turn left here")
- things the user would regret: factually wrong claims, unkind remarks about named people, private info (addresses, phone numbers, money details, client names)
- "dumb moments" in the user's words: rambling, contradicting themselves, weak takes they'd cut. Flag these as suggestions, not decisions.

Be conservative. This is minimal editing, so leave ordinary "um"s and the natural back-and-forth alone. Wait for the user to approve or edit the list, then write `cuts.json` (`[{ "start", "end", "reason" }]`). Times can be rough, because cut points snap to the nearest gap between words. Then:
- `bin/vid podcast youtube <name>` → `exports/<name>-youtube.mp4` (−14 LUFS) + thumbnail candidate.
- Run `bin/vid podcast verify <name>`, which re-transcribes the finished export, and read what's actually heard at EVERY cut. Whisper's word timings can drift by seconds in noisy stretches, so a cut can miss its words. If one does, re-transcribe a small window of `assets/edit.mp4` around it (ffmpeg `-ss <t-5> -t 20`, then `npx hyperframes transcribe`) to get true times, and set that cut with `"exact": true` in cuts.json.

## 5. Reels
Pick 3–8 moments, each 20–60s, that:
- start strong (first sentence makes sense with no context: a claim, a question, a story opener)
- have a payoff (punchline, insight, strong opinion) and end right after it
- avoid inside jokes that need earlier context

Propose a table: `id | start–end | first line | why it works | hook text (≤8 words)`. After approval, write `reels.json` (`[{ "id": "01-kebab-name", "start", "end", "hook" }]`). Cuts from `cuts.json` inside a reel are applied automatically.
- `bin/vid podcast reels <name>` (or `… reels <name> 01-id` for just one) → `exports/<name>-reel-<id>.mp4`.
- Read every reel's caption text (also printed by `podcast verify`). Fix misheard words with `transcriptFixes` in podcast.json (`{start, end, text}`), not by editing transcript.json. Make sure no reel ends on a stray word from the next speaker; reel ends snap backwards to a word gap.
- Verify each reel: pull 3 frames (start, middle, end) from the export with ffmpeg and READ them. Check that faces aren't cropped, captions are readable and not covering a mouth, and the hook isn't over a face.

## Style knobs (`podcast.json`)
- `captions`: `font`, `size` (66), `color`, `highlight` (active word, default yellow), `maxWords` per caption (3), `uppercase`.
- `hook.show` (true/false), `hook.seconds` (0 = whole reel, e.g. 4 = only the first 4s).
- `divider.height` / `divider.color`: the line between the two halves.
After a style change, re-run `podcast reels`. It's fast because FFmpeg does the cropping and HyperFrames only draws the text.

## Done
Report the export paths and durations, and the list of cuts made. Don't commit project folders: the repo is public and they hold client conversations. Commit only tool, skill and lesson changes.
