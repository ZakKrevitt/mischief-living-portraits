// The review page: pick a take per mood, star it, export the starred loops.
// Generating happens in the terminal (npm run portraits); this page only reads and stars.

const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const usd = (n) => `$${(n ?? 0).toFixed(3)}`;

let current = null; // the character shown
let selected = null; // take id on the stage
let refreshTimer = null;

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status}).`);
  return data;
}

function notice(text, isError = false) {
  const el = $("notice");
  el.hidden = !text;
  el.textContent = text ?? "";
  el.classList.toggle("error", isError);
}

function media(c, file) {
  return `/media/portraits/${c.folder}/${file.split("/").map(encodeURIComponent).join("/")}`;
}

// Loops play only while on screen, and wait for a tap when the visitor prefers less motion.
const onScreen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (reduceMotion) continue;
    if (e.isIntersecting) e.target.play().catch(() => {});
    else e.target.pause();
  }
}, { rootMargin: "80px" });

async function loadList() {
  const { characters } = await api("/api/characters");
  const params = new URLSearchParams(location.search);
  if (characters.length === 0) {
    $("empty").hidden = false;
    $("stage").hidden = true;
    $("bill").textContent = "";
    return;
  }
  const pick = $("pick");
  pick.replaceChildren(...characters.map((c) => new Option(`${c.name}${c.offline ? " (offline)" : ""}`, c.folder)));
  $("pick-wrap").hidden = characters.length < 2;
  const wanted = params.get("c");
  pick.value = characters.some((c) => c.folder === wanted) ? wanted : characters[0].folder;
  await loadCharacter(pick.value);
}

async function loadCharacter(folder) {
  const c = await api(`/api/characters/${encodeURIComponent(folder)}`);
  c.folder = folder;
  const changed = current?.folder !== folder;
  current = c;
  if (changed) {
    selected = null;
    history.replaceState(null, "", `?c=${encodeURIComponent(folder)}`);
  }
  render();
  clearTimeout(refreshTimer);
  if (c.busy || c.totals.planned) refreshTimer = setTimeout(() => loadCharacter(folder).catch(() => {}), 3000);
}

function render() {
  const c = current;
  $("empty").hidden = true;
  $("title").textContent = c.name;
  const t = c.totals;
  const starredCount = Object.keys(c.starred).length;
  const parts = [
    `${t.done} of ${c.takes.length} takes`,
    c.offline ? "offline preview, nothing billed" : `${usd(t.spentUsd)}${t.estimated ? " (partly estimated)" : ""}`,
    `${starredCount} of ${c.moods.length} moods starred`,
  ];
  $("bill").textContent = parts.join(" · ");
  $("export").hidden = false;
  $("export-btn").disabled = c.busy || starredCount === 0;
  $("export-btn").title = starredCount === 0 ? "Star a take of at least one mood first." : "";

  if (c.busy) notice("Takes are still generating. Starring and export open once npm run portraits finishes; this page refreshes itself.");
  else if (t.planned) notice(`${t.planned} takes were not sent yet. Run npm run portraits again to make them.`);
  else notice(null);

  const done = c.takes.filter((x) => x.status === "done" && x.loop);
  if (!selected || !done.some((x) => x.id === selected)) {
    selected = (done.find((x) => Object.values(c.starred).includes(x.id)) ?? done[0])?.id ?? null;
  }
  renderStage();

  const icon = $("star-icon").content;
  $("moods").replaceChildren(...c.moods.map((m) => {
    const section = document.createElement("section");
    section.className = "mood";
    const takes = c.takes.filter((x) => x.mood === m.id);
    const h = document.createElement("h2");
    h.textContent = m.label;
    const sub = document.createElement("span");
    sub.textContent = c.starred[m.id] ? `take ${takes.find((x) => x.id === c.starred[m.id])?.take} starred` : "no star yet";
    h.append(" ", sub);
    const grid = document.createElement("div");
    grid.className = "takes";
    grid.append(...takes.map((x) => tile(c, m, x, icon)));
    section.append(h, grid);
    return section;
  }));
}

function tile(c, mood, x, icon) {
  const el = document.createElement("article");
  el.className = "take";
  el.classList.toggle("selected", x.id === selected);
  el.classList.toggle("starred", c.starred[mood.id] === x.id);
  el.classList.toggle("failed", x.status === "failed");
  const label = `${mood.label}, take ${x.take}`;

  if (x.status === "done" && x.loop) {
    const pick = document.createElement("button");
    pick.className = "pick-take";
    pick.type = "button";
    pick.setAttribute("aria-label", `Show ${label} large`);
    const v = document.createElement("video");
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.preload = "metadata";
    if (x.poster) v.poster = media(c, x.poster);
    v.src = media(c, x.loop);
    onScreen.observe(v);
    pick.append(v);
    pick.addEventListener("click", () => {
      selected = x.id;
      render();
    });
    el.append(pick);
  } else {
    const state = document.createElement("p");
    state.className = "state";
    state.textContent = x.status === "failed" ? x.error ?? "Failed." : x.status === "submitted" ? "Generating" : x.status === "done" ? "Loop not made yet (needs ffmpeg)" : "Not sent yet";
    el.append(state);
  }

  const row = document.createElement("div");
  row.className = "row";
  const info = document.createElement("span");
  const take = document.createElement("strong");
  take.textContent = `Take ${x.take}`;
  info.append(take);
  if (x.status === "done") info.append(` · ${c.offline ? "free" : usd(x.cost_usd)} · ${x.wall_time_s ?? "?"} s`);
  else if (x.status === "failed" && x.cost_usd) info.append(` · may be billed ${usd(x.cost_usd)}`);
  const star = document.createElement("button");
  star.className = "star";
  star.type = "button";
  const on = c.starred[mood.id] === x.id;
  star.setAttribute("aria-pressed", String(on));
  star.setAttribute("aria-label", on ? `Unstar ${label}` : `Star ${label}`);
  star.disabled = c.busy || x.status !== "done";
  star.append(icon.cloneNode(true));
  star.addEventListener("click", async () => {
    try {
      const next = await api(`/api/characters/${encodeURIComponent(c.folder)}/star`, { mood: mood.id, take: on ? null : x.id });
      next.folder = c.folder;
      current = next;
      if (!on) selected = x.id;
      render();
    } catch (err) {
      notice(err.message, true);
    }
  });
  row.append(info, star);
  el.append(row);
  return el;
}

function renderStage() {
  const c = current;
  const x = c.takes.find((t) => t.id === selected);
  $("stage").hidden = !x;
  if (!x) return;
  const mood = c.moods.find((m) => m.id === x.mood);
  const v = $("stage-video");
  const src = media(c, x.loop);
  if (v.getAttribute("src") !== src) {
    v.src = src;
    if (x.poster) v.poster = media(c, x.poster);
    v.controls = reduceMotion;
    if (!reduceMotion) v.play().catch(() => {});
  }
  const starred = c.starred[x.mood] === x.id;
  $("stage-title").textContent = `${mood?.label ?? x.mood}, take ${x.take}${starred ? " (starred)" : ""}`;
  $("stage-meta").textContent = `${c.offline ? "offline preview" : `${usd(x.cost_usd)}${x.cost_estimated ? " estimated" : ""}`} · ${x.wall_time_s ?? "?"} s to make · ${c.loop === "pingpong" ? "ping-pong" : "crossfade"} loop`;
  $("stage-prompt").textContent = x.prompt;
}

$("pick").addEventListener("change", (e) => loadCharacter(e.target.value).catch((err) => notice(err.message, true)));

$("export").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("export-btn");
  btn.disabled = true;
  btn.textContent = "Exporting";
  try {
    const next = await api(`/api/characters/${encodeURIComponent(current.folder)}/export`, { frames: $("frames").checked });
    next.folder = current.folder;
    current = next;
    render();
    const list = $("exported-list");
    list.replaceChildren(...next.export.entries.map((x) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = media(current, `export/${x.mp4}`);
      a.textContent = x.mp4;
      li.append(a);
      if (x.webm) {
        const w = document.createElement("a");
        w.href = media(current, `export/${x.webm}`);
        w.textContent = x.webm;
        li.append(", ", w);
      }
      if (x.frames) li.append(`, ${x.frame_count} PNG frames in export/${x.frames}`);
      return li;
    }));
    const manifest = document.createElement("li");
    const a = document.createElement("a");
    a.href = media(current, "export/manifest.json");
    a.textContent = "manifest.json";
    manifest.append(a, ` · in media/portraits/${current.folder}/export/`);
    list.append(manifest);
    if (next.export.skipped.length) {
      const li = document.createElement("li");
      li.textContent = `No star, so not exported: ${next.export.skipped.join(", ")}`;
      list.append(li);
    }
    $("exported").hidden = false;
    notice(null);
  } catch (err) {
    notice(err.message, true);
  } finally {
    btn.textContent = "Export starred loops";
    btn.disabled = current.busy || Object.keys(current.starred).length === 0;
  }
});

loadList().catch((err) => notice(err.message, true));
