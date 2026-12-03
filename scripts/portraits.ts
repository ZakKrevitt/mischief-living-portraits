/**
 * One piece of character art -> five moods x two takes of idle loops.
 *
 *   npm run portraits -- samples/lantern-fox.png --dry-run      plan and price, nothing sent
 *   npm run portraits -- samples/lantern-fox.png                10 clips, 3 s at 480p (about $0.15)
 *   npm run portraits -- samples/lantern-fox.png --moods calm --takes 1   one clip ($0.015)
 *   npm run portraits -- samples/lantern-fox.png --offline      free placeholders, no key needed
 *
 * Options: --name (folder name, default from the file), --note "ears twitch, lantern sways"
 * (added to every prompt), --fill blur|#rrggbb (how the 16:9 canvas is filled), --takes 2,
 * --moods calm,happy, --duration 3|5, --resolution 480p|720p, --loop pingpong|crossfade,
 * --retry-failed (resubmit failed takes: each is a new paid clip), --keep-bars (do not trim black
 * bars painted at the art's edges).
 *
 * Rerun the same command to resume: finished takes are skipped and submitted jobs are polled,
 * never paid for twice. Then star and export with npm run review.
 */

import { existsSync } from "node:fs";
import { appendFile, readdir } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { parseArgs } from "node:util";
import { DURATIONS, RESOLUTIONS, estimateCostUsd, type Duration, type Resolution } from "../src/mischief.ts";
import { DEFAULT_TAKES, MANIFEST, buildLoops, loadCharacter, openCharacter, plan, planTakes, runCharacter, summary } from "../src/app/portraits.ts";
import { MOODS, findMood } from "../src/app/moods.ts";
import { LOOP_MODES, hasFfmpeg, offlineEngine, type LoopMode, type PadFill } from "../src/app/media.ts";

if (existsSync(".env")) process.loadEnvFile(".env");

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: "string" },
    note: { type: "string" },
    fill: { type: "string", default: "blur" },
    takes: { type: "string", default: String(DEFAULT_TAKES) },
    moods: { type: "string" },
    duration: { type: "string", default: "3" },
    resolution: { type: "string", default: "480p" },
    loop: { type: "string", default: "pingpong" },
    "dry-run": { type: "boolean", default: false },
    offline: { type: "boolean", default: false },
    "retry-failed": { type: "boolean", default: false },
    "keep-bars": { type: "boolean", default: false },
  },
});

const duration = Number(values.duration) as Duration;
const resolution = values.resolution as Resolution;
if (!DURATIONS.includes(duration)) fail(`--duration must be ${DURATIONS.join(" or ")}.`);
if (!RESOLUTIONS.includes(resolution)) fail(`--resolution must be ${RESOLUTIONS.join(" or ")}.`);
const loop = values.loop as LoopMode;
if (!LOOP_MODES.includes(loop)) fail(`--loop must be ${LOOP_MODES.join(" or ")}.`);
const fill = values.fill as PadFill;
if (fill !== "blur" && !/^#[0-9a-fA-F]{6}$/.test(fill)) fail('--fill must be "blur" or a colour like "#20242c".');
const takes = Number(values.takes);
const moodIds = values.moods?.split(",").map((s) => s.trim()).filter(Boolean);
const unknown = moodIds?.filter((id) => !findMood(id)) ?? [];
if (unknown.length) fail(`Unknown moods: ${unknown.join(", ")}. Moods: ${MOODS.map((m) => m.id).join(", ")}.`);
const moods = moodIds ? MOODS.filter((m) => moodIds.includes(m.id)) : MOODS;

const art = positionals[0] ?? (await firstSample());
if (!existsSync(art)) fail(`No art at ${art}.`);
const name = (values.name ?? basename(art, extname(art))).toLowerCase().replace(/[^a-z0-9-]+/g, "-") + (values.offline ? "-offline" : "");
const dir = join("media", "portraits", name);

if (values["dry-run"]) {
  let rows: { id: string; prompt: string; status: string }[];
  let per = estimateCostUsd(duration, resolution);
  if (existsSync(join(dir, MANIFEST))) {
    const c = await loadCharacter(dir);
    const p = plan(c, values["retry-failed"]);
    rows = p.cells;
    per = p.perClip;
    console.log(`Plan for ${dir} (already started, ${c.duration} s at ${c.resolution}): ${p.cells.length} takes left, ${p.toSubmit} new submits.`);
    for (const r of rows) console.log(`  ${r.id.padEnd(12)} ${r.status === "submitted" ? "(submitted, will be polled) " : ""}${r.prompt}`);
    console.log(`Would cost about $${p.plannedUsd.toFixed(3)} ($${per} per new clip). Nothing was sent.`);
  } else {
    rows = planTakes(moods, takes, values.note);
    console.log(`Plan for ${art}: ${moods.length} moods x ${takes} takes = ${rows.length} clips, ${duration} s at ${resolution}, ${loop} loops.`);
    for (const r of rows) console.log(`  ${r.id.padEnd(12)} ${r.prompt}`);
    console.log(`Would cost about $${(rows.length * per).toFixed(3)} ($${per} per clip). Nothing was sent.`);
  }
  process.exit(0);
}

if (!hasFfmpeg()) fail("ffmpeg is needed to put the art on a 16:9 canvas and to make the loops. Install it (brew install ffmpeg, apt install ffmpeg).");
if (!values.offline && !process.env.OPENROUTER_API_KEY) {
  fail("OPENROUTER_API_KEY is not set. Copy .env.example to .env and add your key, or try --offline for a free preview.");
}

const c = await openCharacter(dir, art, { name, fill, note: values.note, moods, takes, duration, resolution, loop, offline: values.offline, keepBars: values["keep-bars"] }).catch((err: Error) => fail(err.message));
if (c.duration !== duration || c.resolution !== resolution) console.log(`Resuming ${dir}: it was started at ${c.duration} s ${c.resolution}, so it stays that way.`);
if (c.trimmed_bars) console.log(`Trimmed black bars painted inside the art (${Object.entries(c.trimmed_bars).filter(([, v]) => v).map(([k, v]) => `${k} ${v}px`).join(", ")}) before padding. Use --keep-bars to keep them.`);
const p = plan(c, values["retry-failed"]);
const price = c.offline ? "free (offline)" : `about $${p.plannedUsd.toFixed(3)}`;
console.log(p.cells.length ? `${dir}: ${p.cells.length} takes to make (${p.toSubmit} new submits), ${price}. Three at a time.` : `Nothing to generate in ${dir}.`);

const started = Date.now();
let n = 0;
const stopped = await runCharacter(dir, c, {
  engine: c.offline ? offlineEngine(join(dir, ".offline"), c.duration) : undefined,
  retryFailed: values["retry-failed"],
  onTake: (t) => {
    n += 1;
    const what = t.status === "done"
      ? c.offline ? `offline, ${t.wall_time_s} s` : `$${(t.cost_usd ?? 0).toFixed(3)}${t.cost_estimated ? " (estimated, not reported)" : ""}, ${t.wall_time_s} s`
      : t.status === "planned" ? `not sent: ${t.error}` : t.status === "submitted" ? `still at OpenRouter, rerun to collect it: ${t.error}` : `failed: ${t.error}`;
    console.log(`  [${String(n).padStart(2)}/${p.cells.length}] ${t.id.padEnd(12)} ${what}`);
  },
});
if (stopped) console.error(`Stopped: ${stopped}`);

const made = await buildLoops(dir, c, (l) => console.log(l));
if (made) console.log(`Made ${made} ${c.loop} loops in ${join(dir, "loops")}.`);

const t = summary(c);
const wall = Math.round((Date.now() - started) / 1000);
console.log(`Takes: ${t.done} done, ${t.failed} failed, ${t.planned + t.submitted} waiting. Spent $${t.spentUsd.toFixed(3)}${t.estimated ? " (partly estimated)" : ""}${c.offline ? " (offline, nothing billed)" : ""}; this run took ${wall} s.`);
if (t.submitted) console.log("Some jobs are still at OpenRouter. Run the same command again: they are polled, not paid for again.");
if (t.failed) console.log("Some takes failed. Rerun with --retry-failed to resubmit them (each is a new paid clip).");
console.log(`Star the best take of each mood and export: npm run review, then open http://localhost:3000/?c=${name}`);

if (!c.offline && p.cells.length) {
  await appendFile(join("media", "runs.jsonl"), JSON.stringify({
    at: new Date().toISOString(), character: name, takes: p.cells.length, done: t.done, failed: t.failed,
    duration: c.duration, resolution: c.resolution, character_spent_usd: t.spentUsd, cost_estimated: t.estimated, wall_time_s: wall,
  }) + "\n");
}
if (stopped) process.exit(1);

async function firstSample(): Promise<string> {
  const files = existsSync("samples") ? await readdir("samples") : [];
  const found = files.sort().find((f) => /\.(jpe?g|png|webp)$/i.test(f));
  if (!found) fail("No art in samples/. Pass a path to your character art, or make some with npm run still.");
  return join("samples", found!);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
