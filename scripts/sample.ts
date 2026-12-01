/**
 * Copies a character's starred loops into media/<name>/ for the README: the art, the 16:9
 * canvas, each starred loop as a small MP4 and a GIF, and the export manifest. media/portraits/
 * is git-ignored; media/<name>/ is meant to be committed.
 *
 *   npm run sample -- lantern-fox
 */

import { existsSync } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MANIFEST, exportStarred, loadCharacter } from "../src/app/portraits.ts";
import { ffmpeg, gif, hasFfmpeg, poster } from "../src/app/media.ts";

const name = process.argv[2];
if (!name) fail("Usage: npm run sample -- <character name>");
const dir = join("media", "portraits", name);
if (!existsSync(join(dir, MANIFEST))) fail(`No character at ${dir}.`);
if (!hasFfmpeg()) fail("ffmpeg is needed.");

const c = await loadCharacter(dir);
const { entries } = await exportStarred(dir, c, { webm: false });
if (entries.length === 0) fail("Star at least one take first (npm run review).");
const out = join("media", name);
await mkdir(out, { recursive: true });
await copyFile(join(dir, c.art), join(out, c.art));
// A small JPEG of the canvas: the README shows what mischief was given.
ffmpeg(["-i", join(dir, c.canvas), "-vf", "scale=960:-2", "-q:v", "3", join(out, "canvas.jpg")]);
for (const e of entries) {
  const src = join(dir, "export", e.mp4);
  ffmpeg(["-i", src, "-an", "-vf", "scale=640:-2:flags=lanczos", "-c:v", "libx264", "-crf", "26", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(out, `${e.mood}.mp4`)]);
  gif(src, join(out, `${e.mood}.gif`), 480, 12);
  poster(src, join(out, `${e.mood}.jpg`), 0, 640);
  console.log(`  ${e.mood}: ${join(out, `${e.mood}.gif`)}`);
}
await writeFile(join(out, "manifest.json"), JSON.stringify({ character: c.name, offline: c.offline, duration: c.duration, resolution: c.resolution, loop: c.loop, moods: entries.map(({ mp4, webm, frames, frame_count, ...rest }) => rest) }, null, 2) + "\n");
console.log(`Wrote ${out}/. Commit it to show the sample in the README.`);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
