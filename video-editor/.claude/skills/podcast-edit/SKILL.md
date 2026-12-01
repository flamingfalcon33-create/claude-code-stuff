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
House style (see LESSONS.md): **keep the humour. Minimal cuts only.** Read `assets/transcript.txt` in full.
- **Cut long dead silences only:** pauses over ~2.5s, found with `ffmpeg … silencedetect` on `assets/voice.wav` (Whisper gaps are unreliable). Use `"exact": true` with times inside the detected silence. Keep a pause that's part of a joke's timing.
- **Cut "bad agent" moments only:** the user says something factually wrong, or sounds unsure about real-estate knowledge (prices, process, a listing's details). Use common sense and be conservative. Mess-ups, wrong turns, rambling, false starts and unprofessional jokes all STAY.
- Never cut while someone is talking, except for a bad-agent moment.
- Then do it, and report two lists: **Cut** (time, quote, reason) and **Considered but kept** (time, quote, why it might matter). The user reviews the pattern afterwards; no pre-approval is needed for this light style.
- `bin/vid podcast youtube <name>` → `exports/<name>-youtube.mp4` (−14 LUFS) + thumbnail candidate.
- Run `bin/vid podcast verify <name>`, which re-transcribes the finished export, and read what's actually heard at EVERY cut. If a cut missed, re-transcribe a small window of `assets/edit.mp4` around it to get true times, and set it with `"exact": true`.

## 5. Reels
Plain split-screen: you on top, the guest on the bottom, **no captions, no headline** (house style). They exist for the format and as ready-made options. Pick 5–8 moments, 25–75s each:
- one idea or one funny exchange, which makes sense with no earlier context
- include the joke's setup (e.g. start at the question that leads to the funny answer)
- mix useful real-estate moments with the funny ones; the user likes options

Write `reels.json` (`[{ "id": "01-kebab-name", "start", "end" }]`). Cuts inside a reel are applied automatically. Reel ends snap backwards to a word gap, starts forwards.
- `bin/vid podcast reels <name>` (or `… reels <name> 01-id`) → `exports/<name>-reel-<id>.mp4`. With no text this is a single FFmpeg pass per reel.
- Verify each reel: pull 3 frames (start, middle, end) and READ them, checking faces aren't cropped. Check each reel starts and ends on a clean sentence. Re-transcribe the reel if unsure.

### 5b. Highlight reel (`00-highlights`, every episode)

This is a trailer for the full episode: 60s or less, fast cuts, and the goofiest and most useful bits in one plain split-screen reel. There are no captions, text or effects.
- Pick 6–9 bits. Open on a funny moment, put the real-estate value (advice, market facts) in the middle, and end on a comic button.
- Every clip starts and ends on a full sentence. Never chop a phrase, and keep a joke's setup.
- Add it to `reels.json` as `{"id": "00-highlights", "clips": [[start,end], …]}` (play order). Use `[start,end,"exact"]` where you have fixed a time by ear or with a loudness scan.
- Render with `vid podcast reels <name> 00-highlights`, then check it with `vid podcast verify <name> reels 00-highlights`. Read every join: each side must be a whole sentence. Fix any join that isn't, and re-render.
- In the hand-off, list each bit with its time and why it made the cut.

## Style knobs (`podcast.json`)
- `captions.show` (default false). When on: `font`, `size` (66), `color`, `highlight` (active word), `maxWords` per caption (3), `uppercase`.
- `hook.show` (default false) shows the reel's `hook` text at the top; `hook.seconds` (0 = whole reel).
- `divider.height` / `divider.color`: the line between the two halves.
After a style change, re-run `podcast reels`. It's fast because FFmpeg does the cropping and HyperFrames only draws the text.

## Done
Report the export paths and durations, and the list of cuts made. Don't commit project folders: the repo is public and they hold client conversations. Commit only tool, skill and lesson changes.
