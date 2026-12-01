# AGENTS.md

Notes for coding agents working in this repo or copying living portraits into another project.

## What this repo is

A command line pipeline plus a small review page on [tbc/mischief-1](https://openrouter.ai/tbc/mischief-1): character art goes onto a 16:9 canvas, becomes two takes for each of five moods, each take becomes a seamless loop, and the starred take of each mood is exported as MP4, WebM, PNG frames and a JSON manifest. No framework and no runtime dependencies: `node:http`, plain HTML, CSS and browser JavaScript, and ffmpeg for media.

```text
src/mischief.ts        shared client, copied unchanged from mischief-template
src/app/jobs.ts        processCell / runCells: the explicit job states, resume, batch guard, totals
src/app/moods.ts       the five moods and how a prompt is built (mood + optional note)
src/app/portraits.ts   Character and Take types, portraits.json on disk, loops, stars, export
src/app/media.ts       ffmpeg helpers and the offline engine
src/app/still.ts       character art from a prompt (google/gemini-3-pro-image-preview by default, full-bleed line added)
src/app/server.ts      review API; it never calls OpenRouter
scripts/portraits.ts   the run: plan, price, generate, loop, print the bill
scripts/export.ts      export from the terminal
scripts/sample.ts      copy starred loops into media/<name>/ for the README
```

## The model, in short

The full table with sources is in [mischief-template's AGENTS.md](https://github.com/ZakKrevitt/mischief-template/blob/main/AGENTS.md). What matters here:

- Image and prompt are both required. Every take sends the canvas and its mood prompt.
- 16:9 only: 480p is 832x480, 720p is 1280x720, 16 fps. Anything else is center-cropped by the model, which cuts the head off portrait art. That is why the canvas step exists.
- 3 or 5 s (3.06 or 5.06 s of video), no audio. Default here: 3 s at 480p.
- $0.005 per second at 480p, $0.01 at 720p. One take is $0.015 (3 s, 480p) to $0.05 (5 s, 720p). A default character is 10 takes, $0.15.
- 16 to 27 s per clip. Three in flight, so a character takes about 1.5 minutes.
- The seed is accepted but not deterministic. One seed is recorded per character as a label only.
- No `last_frame`: a clip never ends where it started. Loops are made afterwards (below).
- Outputs expire after about 24 hours; each clip is downloaded as soon as it finishes.

## Prices for your own estimate

| What | Price |
| --- | --- |
| mischief clip, 480p | $0.005 per second |
| mischief clip, 720p | $0.01 per second |
| Character art from `npm run still` | about $0.15 per image on google/gemini-3-pro-image-preview (the reported cost is printed) |

## How a run works

Every take has one explicit state, saved in `portraits.json` after every change (temp file, then rename):

| State | Meaning | What a rerun does |
| --- | --- | --- |
| `planned` | nothing sent | submits it |
| `submitted` | a paid job exists; `job_id` and `polling_url` saved | polls it, never resubmits |
| `done` | clip saved under `clips/`, cost and wall time recorded | skips it |
| `failed` | the job failed, or a submit got no answer | skips it, unless `--retry-failed` |

- A submit rejected with a 4xx is free: the take stays `planned` with the error.
- A submit that got a 5xx or network error may have started a job with no id we know, so the take is `failed` with the price-table estimate as its cost and a pointer to https://openrouter.ai/activity. The total counts it, so the bill never undercounts.
- After submit, only a terminal job state (failed, cancelled, expired, or a 410 or a download error after the job's `expires_at`) fails a take. A job that failed before completing costs nothing; one that completed and then could not be downloaded was billed, so it keeps its reported cost (or the estimate, marked estimated). Any other error (timeout, 429, 5xx) leaves it `submitted` for the next run to poll.
- `runCells` runs three at a time (`mapWithConcurrency`) and feeds every outcome to the client's `createBatchGuard()`. It stops at the first 401, 402, 403 or missing key, after 3 submits in a row that failed with a 5xx, network error or 429, or after 5 submits that may have been billed. Takes already in flight finish; the rest stay `planned`.
- The CLI prints each take's cost (reported, or the estimate marked "estimated") and wall time, then the character's total. Real runs append a line to `media/runs.jsonl`.

## Canvas and loops

- `trimBars` first cuts off black letterbox or pillarbox bars painted inside the art: a row or column counts only when 98% of its pixels are near black, and bands under 1% of the side are ignored, so a dark sky survives. The original stays as `art.<ext>`; the trimmed copy is `art-trimmed.png`, and `portraits.json` records the bars in `trimmed_bars`. `--keep-bars` skips it.
- `padTo169` scales the art to fit 1280x720 and centres it. Default fill is a blurred, slightly darkened copy of the art, which reads as depth and keeps the model from inventing a new background. `--fill "#rrggbb"` pads with a flat colour instead. Nothing is cropped.
- `makeLoop(..., "pingpong")` concatenates the clip with its reverse, dropping the first and last reversed frames so neither turn shows a held frame: a 49-frame clip gives a 96-frame loop.
- `makeLoop(..., "crossfade")` fades the last 0.5 s into the first 0.5 s and ends on the frame where the body starts again. Motion keeps one direction, but the loop is 0.5 s shorter and fast motion can ghost.

## The review page

`npm run review` serves `src/app/public/` and a JSON API over `media/portraits/`. It reads manifests from disk on every request, so a run going in another terminal shows up as it progresses. While any take is `submitted`, starring and export are refused (409), because the run's next save would overwrite them. Only this machine's page may change files: the server checks Host (stops DNS rebinding), refuses a POST whose Origin is another site, and takes only `application/json`. Keep all three if you add a route.

## Rules

- Every submit is a paid generation. Never retry a submit automatically.
- Save the job id before doing anything else after a submit. Resuming never pays twice.
- Show the cost and wall time of every take and the total. Offline runs say "offline" wherever a cost would show.
- The key comes from `OPENROUTER_API_KEY` in `.env`. Offline mode and the review page need no key.
- `src/mischief.ts` is shared. Change it in mischief-template first, then copy it here byte for byte.
- Use only character art the user owns or has rights to.

## Extending

- Different moods: edit `MOODS` in `src/app/moods.ts`. Keep the locked-camera opening and name one visible action per mood. New moods added to an existing character join as `planned` takes on the next run.
- Per-character motion: `--note` is appended to every prompt ("long ears twitch, the lantern flame flickers").
- Outpainting instead of padding: write a function with `padTo169`'s shape that calls an image model, and use it in `openCharacter`.
- Run `npm test` (offline: the engine and fetch are faked; ffmpeg is used for the media tests) and `npm run typecheck` before pushing.

## What broke or surprised

- From the mischief-atlas runs: at 3 s, small facial motion (a blink, a yawn, a shrug) often barely moved. The mood prompts here each ask for one clear action on top of the idle motion. If a mood still looks static, try `--duration 5` or make the action bigger in `moods.ts`.
- The first sample still (gemini-3-pro-image-preview, asked for 3:4) came back as a JPEG with black letterbox bars painted inside the frame, top and bottom, which then showed on the canvas. Fixes: `makeStill` adds a full-bleed line to every prompt, `trimBars` cuts painted bars off before padding, and nothing assumes the still is a PNG.
- `fetch` cannot set the Host header, so the DNS-rebinding test uses `node:http` directly.
