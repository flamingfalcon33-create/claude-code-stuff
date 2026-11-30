# Video Editor — Tella + FFmpeg + HyperFrames + Epidemic Sound

You record in **Tella**. **FFmpeg** cleans up the footage. **HyperFrames** adds motion graphics and captions. **Epidemic Sound** supplies licensed music. The `vid` command runs each step, and Claude Code can run the whole thing for you.

```
 Tella  ──pull──▶  FFmpeg prep  ──▶  transcribe  ──▶  HyperFrames  ──render──▶  FFmpeg finish  ──▶  exports/<name>.mp4
(record)          (level voice,      (word-level      (motion graphics,          (music + ducking,
                   cut dead air)      timings)         captions, scenes)          −14 LUFS, thumbnail)
                                                            ▲                          ▲
                                                            └──── Epidemic Sound music ┘
```

| Tool | Job in this system | Cost |
|---|---|---|
| Tella | Record screen + camera, light trims, API/MCP to pull exports | Free plan works; 4K/60fps needs paid |
| FFmpeg | Normalize, denoise, cut silences, mix music, loudness, thumbnail | Free (already installed) |
| HyperFrames | HTML + GSAP motion graphics rendered to MP4 | Free, open source |
| Epidemic Sound | Music + SFX search/download from inside Claude | Search is free; **downloads need a paid subscription** |

---

## Step-by-step setup (about 15 minutes, one time only)

### Step 1 — Check the tools you already have
You already have FFmpeg 8.1 and Node 25, so there's nothing to install. To check on another machine:
```bash
ffmpeg -version | head -1
```
```bash
node -v
```
You need Node 22 or newer. If something is missing, install it with `brew install ffmpeg node`.

### Step 2 — Run setup
```bash
cd "/Users/zackmckeever1/Desktop/Business/Claude Code Stuff/video-editor"
```
```bash
bin/vid setup
```
Setup does three things:
- checks your tools
- creates `video-editor/.env`
- copies the HyperFrames skills (`/hyperframes`, `/short-form-video`, `/gsap`, …) from `../hyperframes-student-kit` into this folder, so Claude knows how to write compositions

Optional: if you want to type `vid` instead of `bin/vid`, add this line to `~/.zshrc`:
```bash
export PATH="$HOME/Desktop/Business/Claude Code Stuff/video-editor/bin:$PATH"
```

### Step 3 — Connect Tella
1. Go to **https://www.tella.com/settings/api-keys** and create a key. It starts with `tella_pk_`.
2. Open `video-editor/.env` and paste it in: `TELLA_API_KEY=tella_pk_...`
3. Test it. You should see a list of your recordings:
   ```bash
   bin/vid tella list
   ```
4. **Optional but recommended:** connect Tella to Claude too, so you can say "edit my latest Tella recording" and Claude can find it by name or by what you said in it:
   ```bash
   claude mcp add --transport http --scope user tella https://api.tella.com/mcp
   ```
   Then, in a Claude Code terminal session, type `/mcp`, pick **tella**, choose **Authenticate**, and sign in in the browser.

### Step 4 — Connect Epidemic Sound
1. Go to **https://www.epidemicsound.com/account/api-keys** and create an **MCP Server API key**. This is not the Developer Portal key. Keys last one year.
2. Add the key to your shell profile so Claude Code can see it:
   ```bash
   echo 'export EPIDEMIC_SOUND_MCP_API_KEY="paste-your-key-here"' >> ~/.zshrc && source ~/.zshrc
   ```
3. Register the server. Keep the single quotes:
   ```bash
   claude mcp add -s user --transport http epidemic-sound https://www.epidemicsound.com/a/mcp-service/mcp --header 'Authorization: Bearer ${EPIDEMIC_SOUND_MCP_API_KEY}'
   ```
4. Check that both servers show `✔ Connected`:
   ```bash
   claude mcp list
   ```
5. **Restart the Claude desktop app** so it picks up the new key and servers.

> No subscription yet? You can still search and preview tracks. To finish a video, download a track from epidemicsound.com yourself and use `vid music` (step 5 below).

### Step 5 — Do a test run
Record a 20–30 second Tella video, then open Claude Code in the `video-editor` folder and say:

> **Use /edit-video to turn my latest Tella recording into a YouTube video with captions and upbeat music.**

Claude follows the `/edit-video` playbook. It asks you a few questions, pulls the recording, cleans it, suggests 3 music tracks, proposes the scenes, shows you a live preview, and then renders. The steps below explain what happens at each stage, in case you'd rather run it by hand.

---

## Podcast format (landscape two-shot → YouTube + vertical reels)

For conversations filmed in one landscape shot (like two people in a car). From one recording you get:
- **A YouTube episode:** the full conversation, with the bad moments cut out. No other editing.
- **Several vertical reels (9:16):** you on the top half, your guest on the bottom half, word-by-word captions on the line between you, and an optional one-line hook at the top.

The easy way: open Claude Code in `video-editor/` and say
> **Use /podcast-edit on ~/Movies/car-podcast.mp4**

Claude grabs a frame and asks which person is you, then lines up the framing. Next it reads the transcript and suggests cuts, which you approve, and builds the YouTube version. Last, it suggests reel moments with hook lines, which you approve, and renders them.

By hand:
```bash
bin/vid new car-ep1
cp ~/Movies/car-podcast.mp4 projects/car-ep1/raw/
bin/vid prep car-ep1 --min 1.0          # gentle: only trims pauses over 1s
bin/vid transcribe car-ep1              # add --model medium.en for noisy audio
bin/vid podcast init car-ep1
bin/vid podcast script car-ep1          # -> assets/transcript.txt, for picking moments
bin/vid podcast frame car-ep1 60        # check framing; edit podcast.json top/bottom cx
# list bad moments in cuts.json and reel moments in reels.json, then:
bin/vid podcast youtube car-ep1         # -> exports/car-ep1-youtube.mp4
bin/vid podcast reels car-ep1           # -> exports/car-ep1-reel-<id>.mp4
```

| File | What it controls |
|---|---|
| `podcast.json` | Who's on top/bottom and where each crop sits (`cx`, `cy`, `zoom`), caption font/size/colors, words per caption, hook on/off |
| `cuts.json` | Ranges to remove (`start`, `end` in seconds). Applied to the YouTube cut **and** every reel. Cut points snap to gaps between words, so no word gets clipped |
| `reels.json` | One entry per reel: `id`, `start`, `end`, `hook` |

---

## Editing a video by hand

```bash
bin/vid new my-first-video                  # add --vertical for 9:16 Shorts/Reels/TikTok
bin/vid tella list                          # copy the id of your recording
bin/vid tella pull my-first-video vid_abc123
bin/vid prep my-first-video                 # -> assets/edit.mp4 (dead air removed)
bin/vid transcribe my-first-video           # -> assets/transcript.json
bin/vid music my-first-video ~/Downloads/track.mp3
# build motion graphics with Claude (/hyperframes), then:
bin/vid preview my-first-video              # live Studio at http://localhost:3002
bin/vid render my-first-video draft         # quick check
bin/vid frames my-first-video 2 8 15        # stills to eyeball
bin/vid render my-first-video standard
bin/vid finish my-first-video               # -> exports/my-first-video.mp4 + thumbnail
```

### Tuning knobs
| Problem | Fix |
|---|---|
| Cuts feel choppy, words clipped | `vid prep <name> --min 0.7` (only cut pauses over 0.7s) |
| Noisy room, silences not detected | `vid prep <name> --noise -30` |
| Tella edit is already tight | `vid prep <name> --keep-silence` |
| Music too loud / quiet | `vid finish <name> --music-db -22` / `--music-db -14` |
| Want music at a constant level | `vid finish <name> --no-duck` |
| Raw uncut camera + screen files | `vid tella pull <name> <id> --raw` |

## What's in each project

```
projects/<name>/
├── BRIEF.md            goal, format, music mood, checklist
├── index.html          the HyperFrames composition (footage + scenes)
├── compositions/       one HTML file per scene/beat + captions
├── assets/             edit.mp4, voice.wav, transcript.json, music.m4a
├── raw/                original downloads from Tella          (not in git)
├── renders/            HyperFrames output (draft/standard)     (not in git)
└── exports/            final MP4 + thumbnail to upload         (not in git)
```
Git saves the HTML, JSON and BRIEF so you can undo creative changes. Video and audio files stay on disk only, because they're too big for GitHub.

## How the pieces fit (and why)
- **The audio is the master clock.** `prep` cuts the silences before anything else is timed. After that, every caption and scene is timed against `assets/transcript.json` from the edited file, so nothing drifts.
- **Music is added at the end, not in HyperFrames.** FFmpeg's sidechain compressor lowers the music automatically whenever you talk and brings it back up in the gaps. That sounds better than one flat volume, and you can change the music level without re-rendering the visuals.
- **Loudness is −14 LUFS.** That's what YouTube, Instagram and TikTok normalize to, so your video won't come out quieter than everyone else's.

## Troubleshooting
| Symptom | Fix |
|---|---|
| `TELLA_API_KEY is not set` | Paste the key into `video-editor/.env` |
| Tella 403 on `--raw` | Turn on raw downloads in the video's download settings in Tella |
| `epidemic-sound ✘ Failed to connect` | The key isn't exported in the shell that launched Claude. Run `source ~/.zshrc` and restart the app |
| Epidemic 401 | The key came from the wrong page or is over a year old. Make a new one under Account → API keys |
| Render fails | `bin/vid doctor` checks Node, FFmpeg and Chrome |
| Studio stuck at 0s | Hard refresh (Cmd+Shift+R) |

Docs: [HyperFrames](https://hyperframes.heygen.com/introduction) · [Tella API](https://www.tella.com/docs/introduction) · [Epidemic Sound MCP](https://developers.epidemicsound.com/docs/mcp/)
