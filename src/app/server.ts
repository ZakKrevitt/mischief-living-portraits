/**
 * The review page: a small node:http server with no framework. It reads the characters in
 * media/portraits/, shows every take as a loop, lets you star one take per mood, and
 * exports the starred loops. It never calls OpenRouter: generating is npm run portraits.
 *
 * API
 *   GET  /api/characters                      every character, newest first
 *   GET  /api/characters/:name                one character with its totals
 *   POST /api/characters/:name/star           { mood, take | null }
 *   POST /api/characters/:name/export         { frames: boolean }
 *   GET  /media/portraits/:name/<file>        art, canvas, loops, posters and exports (Range for video)
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { MANIFEST, exportStarred, loadCharacter, star, summary, type Character } from "./portraits.ts";
import { MOODS } from "./moods.ts";
import { hasFfmpeg } from "./media.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, "public");
const FONTS = resolve(HERE, "../../assets/fonts");
const NAME = /^[a-z0-9-]+$/;

export function createApp(opts: { mediaRoot?: string } = {}) {
  const root = resolve(opts.mediaRoot ?? "media", "portraits");
  const dirOf = (name: string) => {
    if (!NAME.test(name)) throw new BadRequest("Bad character name.");
    return join(root, name);
  };
  const view = (c: Character) => ({
    ...c,
    totals: summary(c),
    moods: MOODS.filter((m) => c.takes.some((t) => t.mood === m.id)).map(({ id, label }) => ({ id, label })),
    busy: busy(c),
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const method = req.method ?? "GET";

    // Only this machine's page may change files: a Host check stops DNS rebinding, a POST
    // from another site's Origin is refused, and a plain HTML form cannot send JSON.
    if (!isLocalHost(req.headers.host)) return json(res, 403, { error: "Open the page at http://localhost." });
    if (method === "POST") {
      const origin = req.headers.origin;
      if (origin && originHost(origin) !== req.headers.host) return json(res, 403, { error: "Requests from other sites are refused." });
      if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return json(res, 415, { error: "Send JSON with Content-Type: application/json." });
    }

    if (method === "GET" && (path === "/" || path === "/index.html")) return sendFile(res, join(PUBLIC, "index.html"));
    if (method === "GET" && /^\/(app\.js|styles\.css)$/.test(path)) return sendFile(res, join(PUBLIC, path.slice(1)));
    const font = path.match(/^\/fonts\/(bricolage-(?:400|600)\.woff2)$/);
    if (method === "GET" && font) return sendFile(res, join(FONTS, font[1]!));

    if (method === "GET" && path === "/api/characters") {
      const names = existsSync(root) ? (await readdir(root)).filter((n) => NAME.test(n) && existsSync(join(root, n, MANIFEST))) : [];
      const list = await Promise.all(names.map(async (n) => {
        const c = await loadCharacter(join(root, n));
        return { name: c.name, folder: n, art: c.art, offline: c.offline, created_at: c.created_at, totals: summary(c), starred: Object.keys(c.starred).length };
      }));
      list.sort((a, b) => b.created_at.localeCompare(a.created_at));
      return json(res, 200, { characters: list, ffmpeg: hasFfmpeg() });
    }

    const m = path.match(/^\/api\/characters\/([^/]+)(\/star|\/export)?$/);
    if (m) {
      const dir = dirOf(m[1]!);
      if (!existsSync(join(dir, MANIFEST))) return json(res, 404, { error: "No such character." });
      const c = await loadCharacter(dir);
      if (method === "GET" && !m[2]) return json(res, 200, view(c));
      if (method === "POST" && m[2]) {
        // npm run portraits rewrites the manifest after every take; a change made here meanwhile would be lost.
        if (busy(c)) return json(res, 409, { error: "Takes are still generating or waiting to be collected. Let npm run portraits finish, then star and export." });
        const body = await readJson(req);
        if (m[2] === "/star") {
          await star(dir, c, String(body.mood ?? ""), body.take == null ? null : String(body.take)).catch((err: Error) => {
            throw new BadRequest(err.message);
          });
          return json(res, 200, view(c));
        }
        if (!hasFfmpeg()) return json(res, 400, { error: "Exporting needs ffmpeg. Install it and restart." });
        if (Object.keys(c.starred).length === 0) return json(res, 400, { error: "Star at least one take first." });
        const result = await exportStarred(dir, c, { frames: body.frames === true });
        return json(res, 200, { ...view(c), export: result });
      }
    }

    const media = path.match(/^\/media\/portraits\/([^/]+)\/(.+)$/);
    if (method === "GET" && media) {
      const dir = dirOf(media[1]!);
      const rel = normalize(decodeURIComponent(media[2]!));
      const file = join(dir, rel);
      if (rel.startsWith("..") || !file.startsWith(dir + sep) || !/\.(mp4|webm|jpg|png|webp|json)$/.test(file)) return json(res, 404, { error: "Not found." });
      return sendFile(res, file, req.headers.range);
    }

    return json(res, 404, { error: "Not found." });
  }

  return createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      const status = err instanceof BadRequest ? 400 : 500;
      if (status === 500) console.error(err);
      json(res, status, { error: (err as Error).message });
    });
  });
}

/** True while some take is at OpenRouter, so a run may still be writing the manifest. */
function busy(c: Character): boolean {
  return c.takes.some((t) => t.status === "submitted");
}

class BadRequest extends Error {}

function originHost(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

function isLocalHost(host: string | undefined): boolean {
  return !!host && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 64 * 1024) throw new BadRequest("The request is too large.");
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new BadRequest("The request body is not valid JSON.");
  }
}

function json(res: ServerResponse, status: number, data: unknown) {
  if (res.headersSent) return res.end();
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

async function sendFile(res: ServerResponse, file: string, range?: string) {
  if (!existsSync(file)) return json(res, 404, { error: "Not found." });
  const { size } = await stat(file);
  const type = TYPES[extname(file)] ?? "application/octet-stream";
  const r = range?.match(/^bytes=(\d*)-(\d*)$/);
  if (r && size > 0) {
    // Safari will not play a video without byte ranges.
    let start = r[1] ? Number(r[1]) : size - Number(r[2]);
    const end = r[1] && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
    if (!r[1]) start = Math.max(0, start);
    if (start > end || start >= size) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` });
      return res.end();
    }
    res.writeHead(206, { "Content-Type": type, "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes" });
    return createReadStream(file, { start, end }).pipe(res);
  }
  if (type.startsWith("text/") || type.startsWith("application/json")) {
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
    return res.end(await readFile(file));
  }
  res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes", "Cache-Control": "no-cache" });
  createReadStream(file).pipe(res);
}
