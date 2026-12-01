# mischief-living-portraits

One piece of character art becomes five idle loops, one per mood: calm, happy, angry, scared and thinking. Two takes of each, a review page to star the best take per mood, and an export of the starred loops as MP4, WebM and PNG frames with a JSON manifest, ready to drop into a game or a character select screen. Built on [tbc/mischief-1](https://openrouter.ai/tbc/mischief-1) through OpenRouter.

![A cel-anime fox spirit in a purple hood holds a glowing lantern under a full moon; the lantern flickers and the fox breathes and blinks in a 3 second loop](media/lantern-fox-v2/calm.gif)

The calm loop above came from one generated 3:4 still ([art](media/lantern-fox-v2/art.jpg), [16:9 canvas](media/lantern-fox-v2/canvas.jpg)) and one 3 s 480p clip: $0.015 for the clip and 20 s of wall time, measured on the run in `media/runs.jsonl`.

## Copy for AI

```text
Build a "living portraits" tool in this project using tbc/mischief-1 on OpenRouter: one piece
of character art becomes five idle loops, one per mood (calm, happy, angry, scared, thinking),
shown in a grid so the user can star the best take of each mood and export them.
Use https://github.com/ZakKrevitt/mischief-living-portraits as the reference implementation,
especially src/mischief.ts (copy it in as-is), src/app/jobs.ts, src/app/media.ts and AGENTS.md.
Framing: character art is usually portrait. mischief outputs 16:9 only and center-crops other
shapes, which cuts off heads. Place the whole art on a 16:9 canvas first (pad with a blurred
copy of the art or a matching colour) so the face stays in the middle third.
Prompts: keep the camera still and describe only motion for the mood: breathing, a blink,
hair and cloth movement, a glance, a smile. Name one clear action per mood, since very small
motion barely shows in 3 s. Large motion breaks the loop.
Loops: mischief cannot end on its first frame (no last_frame), so make each loop by ping-pong or
a 0.5 s crossfade with ffmpeg. Export each starred loop as MP4 and WebM, plus a sprite-ready
PNG sequence on request, and a JSON manifest of character, mood, file, prompt and cost.
Make 2 takes per mood by default (10 clips per character), 3 s at 480p.
mischief limits: image to video only, every clip needs a start image AND a prompt. 16:9 only,
3 or 5 s, 480p (832x480) or 720p (1280x720), 16 fps, no audio, seed not repeatable.
The API is async: POST /api/v1/videos, poll the polling_url until completed, then download
/api/v1/videos/{id}/content?index=0 within 24 hours. Save each job id as soon as it is
submitted, so a rerun polls instead of paying again. Read the key from OPENROUTER_API_KEY in
.env and never hardcode it. Run at most 3 clips at once, and stop the batch when
createBatchGuard says so. Show the cost and wall time of every clip and the total. Never retry
a submit automatically: each submit is a paid generation.
```

## Quickstart

Needs Node 20.12 or newer and ffmpeg (for the 16:9 canvas, the loops and the exports).

```bash
git clone https://github.com/ZakKrevitt/mischief-living-portraits && cd mischief-living-portraits
npm install
cp .env.example .env                                  # then paste your key from openrouter.ai/settings/keys
npm run portraits -- path/to/your-art.png --dry-run   # the 10 prompts and the price, nothing sent
npm run portraits -- path/to/your-art.png             # 10 clips, 3 s at 480p, about $0.15
npm run review                                        # open http://localhost:3000, star a take per mood, export
```

No key yet? Add `--offline` to `npm run portraits`: every step runs with free placeholder clips (a slow zoom on your art), marked offline everywhere, so you can try the review page and the exports. Nothing is sent to OpenRouter.

No art yet? `npm run still -- --name my-hero --prompt-file prompts/lantern-fox.txt` makes a 3:4 character portrait (saved as whatever format the model returns, usually `samples/my-hero.jpg` or `.png`) with an image model (one paid call, roughly $0.15). Use only art you own or have rights to.

More options:

```bash
npm run portraits -- art.png --note "the ears twitch, the lantern flame flickers"   # added to every prompt
npm run portraits -- art.png --moods calm,happy --takes 3
npm run portraits -- art.png --fill "#1d1f2a"           # pad with a flat colour instead of blurred art
npm run portraits -- art.png --loop crossfade           # 0.5 s crossfade instead of ping-pong
npm run portraits -- art.png --duration 5 --resolution 720p
npm run export -- my-hero --frames                      # export from the terminal, with PNG frames
```

Rerun the same `npm run portraits` command after an interruption: finished takes are skipped, and takes already submitted are polled, not paid for again. `--retry-failed` resubmits takes that failed (each is a new paid clip).

## What you get

```text
media/portraits/<name>/
  art.<ext>            your art, untouched (PNG, JPEG or WebP, whatever you passed)
  canvas.png           the art on a 1280x720 canvas: what mischief sees
  portraits.json       every take: prompt, state, job id, cost, wall time; and your stars
  clips/<mood>-<n>.mp4 raw clips
  loops/<mood>-<n>.mp4 seamless loops
  export/              <mood>.mp4, <mood>.webm, frames/<mood>/frame_0001.png..., manifest.json
```

`export/manifest.json` lists, per mood: character, mood, take, files, frame count, loop type, prompt, cost and job id. Frames are 16 fps.

## What it costs

| Run | Clips | Cost |
| --- | --- | --- |
| One character, defaults (5 moods x 2 takes, 3 s, 480p) | 10 | $0.15 |
| 3 takes per mood | 15 | $0.225 |
| 5 s at 480p | 10 | $0.25 |
| 3 s at 720p | 10 | $0.30 |

Every take shows the cost OpenRouter reported and its wall time; the run prints the total, and `media/runs.jsonl` keeps a line per run.

## How it works

1. Black letterbox bars that an image model painted inside the art are trimmed first (`--keep-bars` skips this). Then the art is scaled to fit a 1280x720 canvas and centred, with the sides filled by a blurred, dimmed copy of the art (or a flat colour). Nothing else is cropped, so the face stays in the middle.
2. Each mood prompt keeps the camera locked and asks for one clear action on top of idle motion (`src/app/moods.ts`).
3. Takes run three at a time. Each job id is saved the moment it is submitted, and the run stops early on a bad key, no credits or an outage (`src/app/jobs.ts`).
4. Each clip becomes a loop with ffmpeg: ping-pong (forward then backward, the repeated turn frames dropped) or a 0.5 s crossfade (`src/app/media.ts`).
5. The review page plays every loop, you star one take per mood, and Export writes the files.

[AGENTS.md](AGENTS.md) has the details and the API facts.

## When not to use it

mischief makes fast, cheap drafts: 16:9 only, 3 or 5 s, 480p or 720p, no audio, and faces drift a little between takes, so expect to star per mood rather than to get one take that matches the art exactly. Large motion (turning around, walking) breaks a loop. For a hero animation you will show big, use a stronger video model and keep this for idles, NPCs and select screens.

## Layout

```text
src/mischief.ts        the shared mischief client (from mischief-template, unchanged)
src/app/jobs.ts        resumable jobs: planned, submitted, done, failed; batch guard; totals
src/app/moods.ts       the five mood prompts
src/app/portraits.ts   one character: canvas, takes, loops, stars, export
src/app/media.ts       ffmpeg: 16:9 canvas, loops, WebM, PNG frames, offline placeholders
src/app/still.ts       character art from a prompt (image model on OpenRouter)
src/app/server.ts      the review page's API; src/app/public/ is the page
scripts/               portraits, export, still and sample commands
prompts/               the prompt for the sample character
AGENTS.md              for coding agents: API facts, states, rules, how to extend
DESIGN.md              the review page's design brief
```

## Keys

The key lives only in `.env`, which git ignores. `npm install` turns on a pre-push hook that refuses to push anything that looks like a key, in the files or in history. Run it by hand with `npm run check-keys`.

## License

MIT. The page font in `assets/fonts/` is Bricolage Grotesque under the SIL Open Font License (`assets/fonts/OFL.txt`).
