// Offline tests for the portraits pipeline, the loops and the review server. Needs ffmpeg.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { request } from "node:http";
import { MOODS, promptFor } from "../src/app/moods.ts";
import { buildLoops, exportStarred, loadCharacter, openCharacter, planTakes, runCharacter, star } from "../src/app/portraits.ts";
import { findBars, hasFfmpeg, makeLoop, offlineEngine, padTo169, probeDuration, probeFrames, probeSize } from "../src/app/media.ts";
import { createApp } from "../src/app/server.ts";

const skip = !hasFfmpeg() && "ffmpeg is not installed";

async function portraitArt(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "art-"));
  const file = join(dir, "hero.png");
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=300x400", "-frames:v", "1", file]);
  return file;
}

test("planTakes makes takes per mood with stable ids and the note in every prompt", () => {
  const takes = planTakes(MOODS.slice(0, 2), 2, "ears twitch");
  assert.deepEqual(takes.map((t) => t.id), ["calm-1", "calm-2", "happy-1", "happy-2"]);
  assert.ok(takes.every((t) => t.prompt.endsWith(" Ears twitch.")), "the note is capitalised and closed with a full stop");
  assert.throws(() => planTakes(MOODS, 0), /takes/);
});

test("mood prompts keep the camera still and never describe the picture", () => {
  for (const m of MOODS) assert.match(promptFor(m), /^Locked-off camera, no camera movement\./);
});

test("portrait art is placed whole on a 1280x720 canvas", { skip }, async () => {
  const art = await portraitArt();
  for (const fill of ["blur", "#20242c"] as const) {
    const out = join(await mkdtemp(join(tmpdir(), "pad-")), "canvas.png");
    padTo169(art, out, fill);
    assert.deepEqual(probeSize(out), { width: 1280, height: 720 });
  }
});

test("black bars painted inside the art are found and trimmed; a dark sky is not a bar", { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "bars-"));
  const barred = join(dir, "barred.png");
  // 300x400 art with 40 px black bars top and bottom, like the first sample still.
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=300x320", "-vf", "pad=300:400:0:40:black", "-frames:v", "1", barred]);
  assert.deepEqual(findBars(barred), { top: 40, bottom: 40, left: 0, right: 0 });
  const night = join(dir, "night.png");
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=0x0c1430:s=300x400", "-frames:v", "1", night]);
  assert.equal(findBars(night), null);
  const c = await openCharacter(join(dir, "c"), barred, { name: "c", moods: MOODS.slice(0, 1), takes: 1, duration: 3, resolution: "480p", offline: true });
  assert.deepEqual(c.trimmed_bars, { top: 40, bottom: 40, left: 0, right: 0 });
  assert.equal(findBars(join(dir, "c", "art-trimmed.png")), null);
});

test("ping-pong loops drop the repeated turn frames; crossfade loops are 0.5 s shorter", { skip }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "loop-"));
  const clip = join(dir, "clip.mp4");
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=832x480:r=16:d=3", "-pix_fmt", "yuv420p", clip]);
  const n = probeFrames(clip);
  makeLoop(clip, join(dir, "pp.mp4"), "pingpong");
  assert.equal(probeFrames(join(dir, "pp.mp4")), 2 * n - 2);
  makeLoop(clip, join(dir, "xf.mp4"), "crossfade");
  assert.ok(Math.abs(probeDuration(join(dir, "xf.mp4")) - (probeDuration(clip) - 0.5)) < 0.15);
});

test("a full offline character: generate, loop, resume, star, export", { skip }, async () => {
  const root = await mkdtemp(join(tmpdir(), "chars-"));
  const dir = join(root, "portraits", "hero");
  const art = await portraitArt();
  const c = await openCharacter(dir, art, { name: "hero", moods: MOODS.slice(0, 2), takes: 2, duration: 3, resolution: "480p", offline: true });
  assert.equal(c.takes.length, 4);
  assert.equal(await runCharacter(dir, c, { engine: offlineEngine(join(dir, ".offline"), 3) }), null);
  assert.ok(c.takes.every((t) => t.status === "done"));
  assert.equal(await buildLoops(dir, c), 4);
  assert.equal(await buildLoops(dir, c), 0, "loops are made once");

  // Reopening with a third mood adds its takes as planned and keeps the finished ones.
  const again = await openCharacter(dir, art, { name: "hero", moods: MOODS.slice(0, 3), takes: 2, duration: 3, resolution: "480p", offline: true });
  assert.equal(again.takes.filter((t) => t.status === "planned").length, 2);
  assert.equal(again.takes.filter((t) => t.status === "done").length, 4);

  await assert.rejects(star(dir, again, "angry", "angry-1"), /not finished/);
  await star(dir, again, "calm", "calm-2");
  const { entries, skipped } = await exportStarred(dir, again, { frames: true });
  assert.deepEqual(entries.map((e) => [e.mood, e.take]), [["calm", "calm-2"]]);
  assert.deepEqual(skipped, ["happy", "angry"]);
  assert.ok(existsSync(join(dir, "export", "calm.webm")));
  assert.ok(existsSync(join(dir, "export", "frames", "calm", "frame_0001.png")));
  const manifest = JSON.parse(await readFile(join(dir, "export", "manifest.json"), "utf8"));
  assert.equal(manifest.moods[0].character, "hero");
  assert.equal(manifest.moods[0].offline, true);
  assert.equal((await loadCharacter(dir)).starred.calm, "calm-2");
});

test("the review server stars, refuses other sites and stays inside the character folder", { skip }, async () => {
  const root = await mkdtemp(join(tmpdir(), "srv-"));
  const dir = join(root, "portraits", "hero");
  const c = await openCharacter(dir, await portraitArt(), { name: "hero", moods: MOODS.slice(0, 1), takes: 1, duration: 3, resolution: "480p", offline: true });
  await runCharacter(dir, c, { engine: offlineEngine(join(dir, ".offline"), 3) });
  await buildLoops(dir, c);

  const server = createApp({ mediaRoot: root }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  try {
    const list = await (await fetch(`${base}/api/characters`)).json();
    assert.equal(list.characters[0].folder, "hero");

    const starred = await post("/api/characters/hero/star", { mood: "calm", take: "calm-1" });
    assert.equal(starred.status, 200);
    assert.equal((await starred.json()).starred.calm, "calm-1");

    assert.equal((await post("/api/characters/hero/star", { mood: "calm", take: "calm-9" })).status, 400);
    assert.equal((await post("/api/characters/hero/star", { mood: "calm", take: null }, { Origin: "https://evil.example" })).status, 403);
    const form = await fetch(`${base}/api/characters/hero/star`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "{}" });
    assert.equal(form.status, 415);
    // fetch cannot set Host, so a raw request stands in for a DNS-rebinding page.
    const rebind = await new Promise<number>((resolve, reject) => {
      request(`${base}/api/characters`, { headers: { Host: "attacker.example" } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      }).on("error", reject).end();
    });
    assert.equal(rebind, 403);

    assert.equal((await fetch(`${base}/media/portraits/hero/loops/calm-1.mp4`)).status, 200);
    assert.equal((await fetch(`${base}/media/portraits/hero/..%2F..%2Fsecret.json`)).status, 404);
    assert.equal((await fetch(`${base}/api/characters/Bad_Name`)).status, 400);

    // While a take is at OpenRouter, a run may still be writing: starring waits.
    const busy = await loadCharacter(dir);
    busy.takes[0]!.status = "submitted";
    const { saveCharacter } = await import("../src/app/portraits.ts");
    await saveCharacter(dir, busy);
    assert.equal((await post("/api/characters/hero/star", { mood: "calm", take: null })).status, 409);
  } finally {
    server.close();
  }
});


test("offline CLI labels the take as offline instead of a provider bill", { skip }, async () => {
  const art = await portraitArt();
  const cwd = await mkdtemp(join(tmpdir(), "portraits-cli-"));
  const output = execFileSync(process.execPath, ["--import", import.meta.resolve("tsx"), new URL("../scripts/portraits.ts", import.meta.url).pathname, art, "--offline", "--moods", "calm", "--takes", "1"], { cwd, encoding: "utf8", timeout: 30_000 });
  assert.match(output, /calm-1\s+offline,/);
  assert.doesNotMatch(output, /calm-1\s+\$/);
});
