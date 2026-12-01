/**
 * One character: art -> 16:9 canvas -> N takes per mood -> loops -> stars -> export.
 *
 * Everything lives in one folder, media/portraits/<name>/:
 *   art.<ext>          the original art, untouched (art-trimmed.png too, if bars were cut off)
 *   canvas.png         the art on a 1280x720 canvas (what mischief sees)
 *   portraits.json     the manifest: settings, every take's state and cost, the stars
 *   clips/<take>.mp4   raw mischief clips
 *   loops/<take>.mp4   seamless loops made from them
 *   export/            the starred loop of each mood as MP4, WebM and PNG frames, plus manifest.json
 *
 * Takes go through the states in jobs.ts (planned, submitted, done, failed). The manifest is
 * written after every change, so an interrupted run resumes: submitted takes are polled,
 * never paid for again.
 */

import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { MISCHIEF_MODEL, type ClientOptions, type Duration, type Resolution } from "../mischief.ts";
import { assertCellIds, pendingCells, runCells, totals, type Engine, type JobCell } from "./jobs.ts";
import { MOODS, findMood, promptFor, type Mood } from "./moods.ts";
import { makeLoop, padTo169, poster, toPngFrames, toWebm, trimBars, type Bars, type LoopMode, type PadFill } from "./media.ts";

export const MANIFEST = "portraits.json";
export const DEFAULT_TAKES = 2;

export interface Take extends JobCell {
  mood: string;
  take: number;
  /** The loop made from the clip, relative to the character folder. */
  loop?: string;
  poster?: string;
}

export interface Character {
  model: string;
  name: string;
  /** Original art and the 16:9 canvas, relative to the folder. */
  art: string;
  canvas: string;
  fill: PadFill;
  /** Black bars found painted inside the art and cut off before padding, or null. */
  trimmed_bars?: Bars | null;
  note: string;
  duration: Duration;
  resolution: Resolution;
  seed: number;
  loop: LoopMode;
  /** True when the clips are free offline placeholders, not mischief output. */
  offline: boolean;
  created_at: string;
  takes: Take[];
  /** mood id -> take id. */
  starred: Record<string, string>;
  exported_at?: string;
}

export interface CharacterOptions {
  name: string;
  fill?: PadFill;
  note?: string;
  moods?: readonly Mood[];
  takes?: number;
  duration: Duration;
  resolution: Resolution;
  seed?: number;
  loop?: LoopMode;
  offline?: boolean;
  /** Keep black bars at the art's edges instead of trimming them (for art that is meant to have them). */
  keepBars?: boolean;
}

export function takeId(mood: string, take: number): string {
  return `${mood}-${take}`;
}

/** The takes a character gets: each mood, `takes` times. */
export function planTakes(moods: readonly Mood[], takes: number, note = ""): Take[] {
  if (!Number.isInteger(takes) || takes < 1 || takes > 6) throw new Error(`--takes must be a whole number from 1 to 6, got ${takes}.`);
  const out: Take[] = [];
  for (const m of moods) {
    for (let t = 1; t <= takes; t++) out.push({ id: takeId(m.id, t), mood: m.id, take: t, prompt: promptFor(m, note), status: "planned" });
  }
  assertCellIds(out);
  return out;
}

/** Creates the character folder (art, canvas, manifest), or loads it so a run can resume. */
export async function openCharacter(dir: string, art: string, opts: CharacterOptions): Promise<Character> {
  const path = join(dir, MANIFEST);
  const moods = opts.moods ?? MOODS;
  const takes = opts.takes ?? DEFAULT_TAKES;
  if (existsSync(path)) {
    const existing = await loadCharacter(dir);
    if (existing.offline !== (opts.offline ?? false)) {
      throw new Error(`${dir} was made ${existing.offline ? "offline" : "with mischief"}. Use --name to start a separate character.`);
    }
    // New moods or extra takes join as planned. Takes with no clip yet take the current prompt.
    for (const t of planTakes(moods, takes, opts.note ?? existing.note)) {
      const found = existing.takes.find((x) => x.id === t.id);
      if (!found) existing.takes.push(t);
      else if (found.status === "planned" || found.status === "failed") found.prompt = t.prompt;
    }
    if (opts.note !== undefined) existing.note = opts.note;
    return existing;
  }
  await mkdir(dir, { recursive: true });
  const artFile = `art${extname(art).toLowerCase()}`;
  await copyFile(art, join(dir, artFile));
  const fill = opts.fill ?? "blur";
  // Image models sometimes paint black letterbox bars inside the frame. Pad from a trimmed
  // copy so the bars do not end up on the canvas; the original art stays untouched.
  const trimmed = join(dir, "art-trimmed.png");
  const bars = opts.keepBars ? null : trimBars(join(dir, artFile), trimmed);
  padTo169(bars ? trimmed : join(dir, artFile), join(dir, "canvas.png"), fill);
  const character: Character = {
    model: MISCHIEF_MODEL,
    name: opts.name,
    art: artFile,
    canvas: "canvas.png",
    fill,
    trimmed_bars: bars,
    note: opts.note ?? "",
    duration: opts.duration,
    resolution: opts.resolution,
    seed: opts.seed ?? Math.floor(Math.random() * 2 ** 31),
    loop: opts.loop ?? "pingpong",
    offline: opts.offline ?? false,
    created_at: new Date().toISOString(),
    takes: planTakes(moods, takes, opts.note),
    starred: {},
  };
  await saveCharacter(dir, character);
  return character;
}

export async function loadCharacter(dir: string): Promise<Character> {
  return JSON.parse(await readFile(join(dir, MANIFEST), "utf8")) as Character;
}

/** Atomic write: temp file, then rename, so a crash never leaves half a manifest. */
export async function saveCharacter(dir: string, c: Character): Promise<void> {
  const tmp = join(dir, `${MANIFEST}.${process.pid}.tmp`);
  await writeFile(tmp, JSON.stringify(c, null, 2) + "\n");
  await rename(tmp, join(dir, MANIFEST));
}

export function plan(c: Character, retryFailed = false) {
  return pendingCells(c.takes, c, retryFailed);
}

export interface RunOptions {
  engine?: Engine;
  client?: ClientOptions;
  retryFailed?: boolean;
  onTake?: (t: Take) => void;
}

/** Generates every pending take, three at a time. Returns why the batch stopped early, or null. */
export async function runCharacter(dir: string, c: Character, opts: RunOptions = {}): Promise<string | null> {
  const { stopped } = await runCells(c.takes, {
    dir,
    settings: c,
    imageFor: () => join(dir, c.canvas),
    save: () => saveCharacter(dir, c),
    engine: opts.engine,
    client: opts.client,
    retryFailed: opts.retryFailed,
    onCell: (cell) => opts.onTake?.(cell as Take),
  });
  return stopped;
}

/** Makes the loop and poster for every finished take that has none yet. Needs ffmpeg. */
export async function buildLoops(dir: string, c: Character, log: (line: string) => void = () => {}): Promise<number> {
  let made = 0;
  await mkdir(join(dir, "loops"), { recursive: true });
  for (const t of c.takes) {
    if (t.status !== "done" || !t.clip) continue;
    const loop = join("loops", `${t.id}.mp4`);
    const still = join("loops", `${t.id}.jpg`);
    if (t.loop === loop && existsSync(join(dir, loop))) continue;
    try {
      makeLoop(join(dir, t.clip), join(dir, loop), c.loop);
      poster(join(dir, t.clip), join(dir, still), 0);
      Object.assign(t, { loop, poster: still });
      made += 1;
    } catch (err) {
      log(`  loop for ${t.id} failed: ${(err as Error).message.split("\n")[0]}`);
    }
  }
  await saveCharacter(dir, c);
  return made;
}

/** Stars one take of a mood, or clears the mood's star with null. Only finished takes can be starred. */
export async function star(dir: string, c: Character, mood: string, take: string | null): Promise<Character> {
  if (!findMood(mood) && !c.takes.some((t) => t.mood === mood)) throw new Error(`No mood "${mood}".`);
  if (take === null) {
    delete c.starred[mood];
  } else {
    const t = c.takes.find((x) => x.id === take);
    if (!t || t.mood !== mood) throw new Error(`No take "${take}" for ${mood}.`);
    if (t.status !== "done") throw new Error(`${take} has not finished, so it cannot be starred yet.`);
    c.starred[mood] = take;
  }
  await saveCharacter(dir, c);
  return c;
}

export interface ExportEntry {
  character: string;
  mood: string;
  take: string;
  mp4: string;
  webm: string | null;
  frames: string | null;
  frame_count: number | null;
  loop: LoopMode;
  prompt: string;
  cost_usd: number | null;
  cost_estimated: boolean;
  job_id: string | null;
  offline: boolean;
}

/**
 * Exports the starred loop of every mood to export/: <mood>.mp4, <mood>.webm, and with
 * frames on, frames/<mood>/frame_0001.png ... Writes export/manifest.json. Moods with no
 * star are skipped and listed. The folder is rebuilt from scratch each time.
 */
export async function exportStarred(dir: string, c: Character, opts: { frames?: boolean; webm?: boolean } = {}): Promise<{ entries: ExportEntry[]; skipped: string[] }> {
  const out = join(dir, "export");
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const moods = [...new Set(c.takes.map((t) => t.mood))];
  const entries: ExportEntry[] = [];
  const skipped: string[] = [];
  for (const mood of moods) {
    const t = c.takes.find((x) => x.id === c.starred[mood]);
    if (!t || t.status !== "done") {
      skipped.push(mood);
      continue;
    }
    if (!t.loop || !existsSync(join(dir, t.loop))) {
      makeLoop(join(dir, t.clip!), join(dir, "loops", `${t.id}.mp4`), c.loop);
      t.loop = join("loops", `${t.id}.mp4`);
    }
    const mp4 = `${mood}.mp4`;
    await copyFile(join(dir, t.loop), join(out, mp4));
    let webm: string | null = null;
    if (opts.webm !== false) {
      webm = `${mood}.webm`;
      toWebm(join(out, mp4), join(out, webm));
    }
    let frames: string | null = null;
    let frameCount: number | null = null;
    if (opts.frames) {
      frames = join("frames", mood);
      frameCount = await toPngFrames(join(out, mp4), join(out, frames));
    }
    entries.push({
      character: c.name,
      mood,
      take: t.id,
      mp4,
      webm,
      frames,
      frame_count: frameCount,
      loop: c.loop,
      prompt: t.prompt,
      cost_usd: t.cost_usd ?? null,
      cost_estimated: !!t.cost_estimated,
      job_id: c.offline ? null : t.job_id ?? null,
      offline: c.offline,
    });
  }
  await writeFile(join(out, "manifest.json"), JSON.stringify({ character: c.name, model: c.model, fps: 16, exported_at: new Date().toISOString(), moods: entries, skipped }, null, 2) + "\n");
  c.exported_at = new Date().toISOString();
  await saveCharacter(dir, c);
  return { entries, skipped };
}

export function summary(c: Character) {
  return totals(c.takes, c);
}
