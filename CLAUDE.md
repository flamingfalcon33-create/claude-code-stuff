# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository

GitHub: https://github.com/flamingfalcon33-create/claude-code-stuff

**Git workflow — required on every task:**
- Commit and push to `origin main` after every meaningful unit of work (feature added, bug fixed, file created).
- Never leave completed work uncommitted — each push is a save point we can revert to.
- Commit messages must be clean and descriptive: imperative mood, short subject line (e.g. `Add AI opponent to tictactoe`), no filler.
- Stage files specifically by name rather than `git add .`.

**Learning loop — required:** when the user corrects you or something goes wrong in video work, add a dated rule to the relevant `video-editor/.claude/skills/<skill>/LESSONS.md` right away. Bake the fix into the skill or the scripts where possible, then commit and push. Read LESSONS.md before running a skill. The skills are linked into `~/.claude/skills` by `video-editor/bin/vid setup`, so they work in every session.

## Project Structure

This is a single-file web project. Each game or tool lives as a standalone `.html` file with all CSS and JS inlined — no build step, no dependencies, no package manager.

To run any file, open it directly in a browser.

## Current Files

- `tictactoe.html` — Two-player Tic Tac Toe with score tracking, win highlighting, and a dark theme.
- `video-editor/` — Video editing pipeline (Tella → FFmpeg → HyperFrames → Epidemic Sound), driven by `video-editor/bin/vid`. Has its own `README.md` (setup guide) and `CLAUDE.md`. Media files are gitignored.
- `hyperframes-student-kit/` — Separate clone of the HyperFrames kit (gitignored). `vid setup` copies its skills into `video-editor/`.

## Architecture: tictactoe.html

- **State**: `board` (9-element array), `current` (active player `'X'`/`'O'`), `over` (boolean), `scores` object persisted across games.
- **Win detection**: `checkWinner()` iterates the 8 `WINS` combos; returns `{ winner, line }` on win or `{ winner: null, tie: true }` on draw.
- **DOM**: 9 `.cell` divs addressed by `data-i` index. Classes `taken`, `x`/`o`, and `win` drive all visual state.
- **Reset**: `init()` resets board/state and clears cell classes/text without touching `scores`.
