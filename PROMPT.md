# Copy for AI

Paste this into your coding agent.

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
