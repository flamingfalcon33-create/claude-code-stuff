# video-editor — Claude guide

Video pipeline: Tella (record) → FFmpeg (prep) → HyperFrames (motion graphics) → Epidemic Sound (music) → FFmpeg (finish). See README.md for setup.

- Landscape two-person podcast → YouTube cut + split-screen reels: follow `.claude/skills/podcast-edit/SKILL.md` (`/podcast-edit`), commands under `bin/vid podcast`.
- To edit any other video, follow `.claude/skills/edit-video/SKILL.md` (`/edit-video`). All steps go through `bin/vid`.
- Before you write any composition HTML, invoke `/hyperframes` (and `/short-form-video` for 9:16). These skills are copied in by `bin/vid setup`. If they are missing, run it.
- The render contract (data-* attributes, one paused GSAP timeline on `window.__timelines["<id>"]`, muted `<video>` plus a separate `<audio>`, never animate `<video>` itself) comes from the hyperframes skill. Don't break it.
- Music is mixed by `vid finish`. Never put it in `index.html`.
- Time everything from `assets/transcript.json` (edited time).
- Show the user a live preview (`vid preview`) before any render. Look at frames (`vid frames`) before calling a render done.
- Only download Epidemic Sound tracks through the user's own account and MCP connection.
- The GitHub repo is PUBLIC. `projects/*` is gitignored because it holds client conversations. Commit tools, skills and lessons only, and keep client names out of them.
