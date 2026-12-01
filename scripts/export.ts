/**
 * Exports the starred take of every mood from the command line (the review page has the
 * same button).
 *
 *   npm run export -- lantern-fox              MP4 + WebM per mood, and export/manifest.json
 *   npm run export -- lantern-fox --frames     also a numbered PNG sequence per mood
 *   npm run export -- lantern-fox --star calm=calm-2,happy=happy-1   star from here first
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { MANIFEST, exportStarred, loadCharacter, star } from "../src/app/portraits.ts";
import { hasFfmpeg } from "../src/app/media.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { frames: { type: "boolean", default: false }, star: { type: "string" } },
});
const name = positionals[0];
if (!name) fail("Usage: npm run export -- <character name> [--frames] [--star mood=take,...]");
const dir = name.includes("/") ? name : join("media", "portraits", name);
if (!existsSync(join(dir, MANIFEST))) fail(`No character at ${dir}. Make one with npm run portraits first.`);
if (!hasFfmpeg()) fail("ffmpeg is needed for the WebM and PNG exports.");

const c = await loadCharacter(dir);
for (const pair of values.star?.split(",").filter(Boolean) ?? []) {
  const [mood, take] = pair.split("=").map((s) => s.trim());
  await star(dir, c, mood!, take || null).catch((err: Error) => fail(err.message));
}
const { entries, skipped } = await exportStarred(dir, c, { frames: values.frames });
for (const e of entries) console.log(`  ${e.mood.padEnd(9)} ${e.take.padEnd(11)} ${join(dir, "export", e.mp4)}${e.webm ? `, ${e.webm}` : ""}${e.frames ? `, ${e.frame_count} PNG frames` : ""}`);
if (skipped.length) console.log(`No star yet, skipped: ${skipped.join(", ")}.`);
console.log(`Wrote ${join(dir, "export", "manifest.json")}.`);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
