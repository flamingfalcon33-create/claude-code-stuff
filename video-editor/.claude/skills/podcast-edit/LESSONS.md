# Lessons — podcast-edit

Hard-won rules from real edits. **Read this file before every run of /podcast-edit.** When the user corrects you, or something goes wrong, add an entry at the top straight away, then commit it. Don't wait until the end of the session.

Format: `- YYYY-MM-DD — **Rule.** What happened / why.`
If a lesson changes how a step works, also update SKILL.md (or the script) so the fix is built in, not just remembered.

## Lessons

- 2026-11-30 — **iPhone footage always goes through `vid join` first, even a single file.** The car episode came as two iPhone .MOV parts with three traps: (1) HDR (HLG), which looks washed out if converted naively, so `join` tone-maps to SDR with VideoToolbox `scale_vt`; (2) part 2 was filmed landscape but tagged "rotation -90", so it appeared sideways. Check the scan, and if footage is sideways, re-run with `--ignore-rotation`; (3) an extra 4-channel spatial-audio track ffmpeg can't decode, so only the first audio track is used.
- 2026-11-30 — **Getting videos out of the Mac Photos app:** dragging and the Share menu don't work. Use the menu bar File → Export → Export Unmodified Original (Option+Shift+Cmd+E) and save into `projects/<name>/raw/`. If it's greyed out, the video is still in iCloud: play it once to download it.
- 2026-11-30 — **Scan the footage before assuming a layout.** The skill assumed a static two-shot with both faces visible. The user's first car podcast was handheld: the person filming (the user) was never on camera, the passenger's face was cut off, and some shots pointed at the console. Always run `vid podcast scan` and look at the contact sheet first. If both faces aren't visible most of the time, stop and offer the user other reel layouts before building anything. Also: don't judge footage from a couple of screenshots. The user's first two screenshots were setup moments, but the full scan showed a mounted two-shot for almost the whole drive.
- 2026-11-30 — **Never cut mid-word.** A rough cut time (14.5s) ended inside the word "can" and left half a word in the audio. Fixed in code: `podcast.mjs` snaps every cut and reel boundary to the nearest gap between words. Still choose cut times from `transcript.txt` line boundaries, not guesses.
- 2026-11-30 — **A cut changes meaning, not just length.** Cutting "I can move my face around if I want. I can" left "I… do anything". When proposing a cut, read the sentence before and after and make sure what remains still reads naturally. Extend the cut to a sentence boundary if needed.
- 2026-11-30 — **`hyperframes transcribe` writes transcript.json next to the INPUT file** (e.g. `assets/transcript.json`), not into the working folder, and streams progress as JSON on stdout+stderr. `vid transcribe` handles this. Don't "fix" it back.
