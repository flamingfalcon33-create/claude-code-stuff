---
name: edit-video
description: Run the full video pipeline in this folder — pull a recording from Tella, clean it with FFmpeg, transcribe, pick Epidemic Sound music, build HyperFrames motion graphics, render, and finish. Use when the user says "edit my video", "edit my latest Tella recording", "make a video from <recording>", "add music", "add captions / motion graphics", or names a project in projects/.
---

# Edit a video end to end

Everything runs through `bin/vid` from the `video-editor/` folder. Each step writes into `projects/<name>/`. Run `bin/vid help` for flags.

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


## 0. Brief
Ask (once, briefly) for anything you can't infer: format (16:9 YouTube vs 9:16 Shorts), goal/CTA, vibe, music mood. Create the project with `bin/vid new <name> [--vertical]` and fill in `projects/<name>/BRIEF.md`. Tick the status boxes in BRIEF.md as steps finish.

## 1. Footage — Tella
- Tella MCP connected (`list_videos`, `search_videos`, `get_transcript`)? Use it to find the recording the user means. Otherwise `bin/vid tella list`.
- Download with `bin/vid tella pull <name> <videoId>` (finished Tella edit). Use `--raw` only if the user wants the uncut camera/screen files.
- The user may instead drop a file in `projects/<name>/raw/` — that works too.

## 2. Clean — FFmpeg
- `bin/vid prep <name>` normalizes to 30fps H.264, removes hum/hiss, levels the voice, cuts dead air, writes `assets/edit.mp4` and updates `index.html` durations.
- If the result sounds choppy, rerun with `--min 0.7` (only cut longer pauses) or `--noise -40`. If the Tella edit is already tight, use `--keep-silence`.
- `bin/vid transcribe <name>` -> `assets/transcript.json` (word-level). ALL scene timing comes from this file, in edited time.

## 3. Music — Epidemic Sound
- With the Epidemic Sound MCP connected: `SearchRecordings` using the brief's mood/BPM/no-vocals, show the user 3 options (title, artist, BPM, preview link), let them choose, then `DownloadRecording`. Save the file into `projects/<name>/raw/` and run `bin/vid music <name> <file>`.
- If the track is much longer/shorter than the video, `EditRecording` can fit it to the length (beta, max 5 min).
- Without MCP: the user downloads from epidemicsound.com and you run `bin/vid music`.
- Downloads need a paid Epidemic Sound subscription. Never use music from anywhere else without the user confirming they have the license.
- Do NOT put music in the HyperFrames composition — `vid finish` mixes it with ducking.

## 4. Motion graphics — HyperFrames
- Invoke `/hyperframes` (and `/short-form-video` for 9:16) BEFORE editing HTML. Read `MOTION_PHILOSOPHY.md` before brainstorming scenes.
- Propose a beat list from the transcript first (timestamp, words, what appears on screen) and get a yes before building.
- One sub-composition per beat in `compositions/`, added to `index.html` on track 4+. Captions as their own sub-composition. Keep the `main` timeline, `#face-wrapper`, `#face-video`, `#face-audio` from the template.
- `bin/vid lint <name>` must have zero errors. Then run `bin/vid preview <name>` in the background and give the user the localhost URL. Wait for their OK before rendering.

## 5. Render + verify
- `bin/vid render <name> draft`, then `bin/vid frames <name> <t1> <t2> …` (one per beat) and actually look at every PNG. Fix cropped faces, overflowing text, blank frames.
- After the user approves: `bin/vid render <name> standard`.

## 6. Finish
- `bin/vid finish <name>` -> `exports/<name>.mp4` (music ducked under voice, -14 LUFS for YouTube/socials) + thumbnail. Music too loud/quiet: `--music-db -22` / `-14`.
- Report the export path and duration. Commit the project's HTML/JSON/BRIEF (media is gitignored).
