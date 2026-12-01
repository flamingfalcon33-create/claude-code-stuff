# Lessons — edit-video

Hard-won rules from real edits. **Read this file before every run of /edit-video.** When the user corrects you, or something goes wrong, add an entry at the top straight away, then commit it. Don't wait until the end of the session.

Format: `- YYYY-MM-DD — **Rule.** What happened / why.`
If a lesson changes how a step works, also update SKILL.md (or the script) so the fix is built in, not just remembered.

## Lessons

- 2026-11-30 — **Never edit `bin/vid` or `scripts/*` while a render is running in the background.** Bash reads scripts as it goes, so editing `bin/vid` mid-run made the reel step fail with a syntax error, and the reels silently weren't re-rendered (the old files stayed). Wait for the job to finish. Afterwards, always check export file timestamps or verify output to confirm everything really was re-rendered.
- 2026-11-30 — **iPhone footage always goes through `vid join` first, even a single file.** The car episode came as two iPhone .MOV parts with three traps: (1) HDR (HLG), which looks washed out if converted naively, so `join` tone-maps to SDR with VideoToolbox `scale_vt`; (2) part 2 was filmed landscape but tagged "rotation -90", so it appeared sideways. Check the scan, and if footage is sideways, re-run with `--ignore-rotation`; (3) an extra 4-channel spatial-audio track ffmpeg can't decode, so only the first audio track is used.
- 2026-11-30 — **Getting videos out of the Mac Photos app:** dragging and the Share menu don't work. Use the menu bar File → Export → Export Unmodified Original (Option+Shift+Cmd+E) and save into `projects/<name>/raw/`. If it's greyed out, the video is still in iCloud: play it once to download it.
- 2026-11-30 — **`hyperframes transcribe` writes transcript.json next to the INPUT file** (e.g. `assets/transcript.json`), not into the working folder. `vid transcribe` handles this.
- 2026-11-30 — **`vid prep` rewrites durations only on `#root`, `#face-video`, `#face-audio` and `const DUR`.** Don't hard-code the footage length anywhere else in `index.html`, or it goes stale after a re-prep.
