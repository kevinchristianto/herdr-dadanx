// Installs Liquid Dock's Mac look from a folder that mirrors Herdr's (themes, backgrounds, mods, layouts).
//   node dock-install.mjs <staging>/herdr-app [Herdr's folder]     --undo instead of a staging folder puts all back
// Before a file is changed or removed for the first time, its original goes to ~/.dadanx/backup/7/herdr-app and stays there
// until undo. A file someone changed after an install is copied to backup/7/edited <time> before it is written again.
//
// Of the layout file liquid-dock.json a later run keeps: font, font_size, font_weight, background, the props `opacity` and
// `layout` of "top", which of "panel", "summary" and "projects" are hidden, the panel's size and its open tab.
// It does not keep any other edit by hand: colors, theme, keys of other blocks, sizes and the order of blocks (`layout`
// decides those), added blocks. In keys.json only the key that still toggles the old Dock block (Ctrl-Shift-B) is changed,
// and F11 (full screen) is added to "global" if no section uses it.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const LAYOUT = "layouts/liquid-dock.json", KEYS = "keys.json", GONE = ["mods/dadanx/dock.js", "mods/dadanx/lens.js", "mods/herdr-glass-tabs/lens.js"];
const find = (n, id) => (n.id === id ? n : (n.children ?? []).map((c) => find(c, id)).find(Boolean));

/** The new layout `fresh` with the user's own state from `old`, the layout file as it is now (either version). `arrange(d, props)` puts the blocks where the settings say. */
export function merge(old, fresh, arrange = () => {}) {
  const d = structuredClone(fresh), mine = find(old, "top")?.content?.props ?? {}, props = find(d, "top").content.props;
  for (const k of ["font", "font_size", "font_weight", "background"]) if (old[k] !== undefined) d[k] = old[k];
  // Only from the first version, which had no "projects": later the brighter picture is the user's choice.
  if (!find(old, "projects") && d.background?.image === "backgrounds/Silk Dunes Night.jpg") d.background = { ...d.background, image: "backgrounds/Silk Dunes Night Soft.jpg" };
  if (Number.isFinite(mine.opacity)) props.opacity = mine.opacity;
  if (mine.layout) props.layout = mine.layout;
  for (const id of ["panel", "summary", "projects"]) {
    const was = find(old, id), now = find(d, id);
    if (!was || !now) continue;
    if (was.hidden) now.hidden = true; else delete now.hidden;
  }
  if (find(old, "panel")?.size) find(d, "panel").size = find(old, "panel").size;
  if (find(old, "panel-body")?.active) find(d, "panel-body").active = find(old, "panel-body").active;
  arrange(d, props);
  return d;
}

/** Windows won't replace or remove a file the open window is using (lens.exe while it draws, the wallpaper): try again for a while. */
export const patience = { ms: 15000 };
const patiently = (file, act) => {
  for (const end = Date.now() + patience.ms; ;) {
    try { return act(); } catch (e) {
      if (!["EPERM", "EBUSY", "EACCES"].includes(e.code)) throw e;
      if (Date.now() > end) throw new Error(`${file} is in use or protected (${e.code}). Files before it are done, their originals are safe. Close what uses it and run this again.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
};
const remove = (file) => patiently(file, () => fs.rmSync(file, { force: true }));
const write = (file, data) => { // all of it or nothing: Herdr reads the file the moment it changes
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(`${file}.new`, data);
    patiently(file, () => fs.renameSync(`${file}.new`, file));
  } finally { fs.rmSync(`${file}.new`, { force: true }); }
};
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file) : null);
const filesIn = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll("\\", "/"));

const hash = (data) => createHash("sha256").update(data).digest("hex");
const stamp = () => new Date().toISOString().slice(0, 23).replace(/[T:.]/g, "-");
/** What is known of this install. added: files that weren't there before. installed: file -> hash of what was written last. */
const state = (keep) => ({ added: JSON.parse(read(path.join(keep, "added.json")) ?? "[]"), installed: JSON.parse(read(path.join(keep, "installed.json")) ?? "{}") });
const json = (v) => `${JSON.stringify(v, null, 2)}\n`;

/** The user's own keys.json with the Dock's key (the block has another id now) and F11, if it is free. All else stays byte for byte. */
export const rekey = (text) => {
  const s = text.replace(/("layout:liquid-dock"\s*:\s*\{[^{}]*?"layout\.toggle:)dock"/, '$1projects"');
  return /"f11"\s*:/i.test(s) ? s : s.replace(/("global"\s*:\s*\{)(\s*)(?=")/, '$1$2"f11":  "mod.open:fullscreen",$2');
};

export async function install(from, home, keep) {
  const { arrange, settingsOf } = await import(pathToFileURL(path.join(from, "mods/liquid-dock/settings.js"))), text = (f) => JSON.parse(fs.readFileSync(f, "utf8")), keys = read(path.join(home, KEYS));
  const plan = new Map(filesIn(from).filter((f) => f !== LAYOUT).map((f) => [f, fs.readFileSync(path.join(from, f))]));
  for (const f of GONE) plan.set(f, null);
  if (keys) plan.set(KEYS, Buffer.from(rekey(keys.toString("latin1")), "latin1"));
  // The layout last: until then the old one stays.
  plan.set(LAYOUT, Buffer.from(json(merge(text(path.join(home, LAYOUT)), text(path.join(from, LAYOUT)), (d, p) => arrange(d, settingsOf(p), 1920)))));
  const todo = [...plan].map(([f, data]) => ({ f, data, now: read(path.join(home, f)) })).filter(({ data, now }) => (data === null ? now !== null : !now?.equals(data)));
  if (!todo.length) return 0;

  // First every copy, then the lists, then the changes: stopped at any point, nothing is lost and a new run goes on.
  const { added, installed } = state(keep), edited = path.join(keep, `edited ${stamp()}`);
  for (const { f, data, now } of todo) {
    const saved = path.join(keep, "herdr-app", f), known = added.includes(f) || fs.existsSync(saved);
    if (!now) { if (!known) added.push(f); }
    else if (!known) write(saved, now);
    else if (hash(now) !== installed[f]) write(path.join(edited, f), now);
    if (data) installed[f] = hash(data); else delete installed[f];
  }
  write(path.join(keep, "added.json"), json(added));
  write(path.join(keep, "installed.json"), json(installed));
  for (const { f, data } of todo) data ? write(path.join(home, f), data) : remove(path.join(home, f));
  return todo.length;
}

export function undo(home, keep) {
  if (!fs.existsSync(path.join(keep, "added.json"))) throw new Error(`Nothing to undo: there is no added.json in ${keep}.`);
  const { added, installed } = state(keep), saved = path.join(keep, "herdr-app"), files = fs.existsSync(saved) ? filesIn(saved) : [], edited = path.join(keep, `edited ${stamp()}`);
  const todo = [...files.filter((f) => f !== LAYOUT), ...added, ...files.filter((f) => f === LAYOUT)].map((f) => ({ f, data: added.includes(f) ? null : fs.readFileSync(path.join(saved, f)), now: read(path.join(home, f)) }));
  for (const { f, data, now } of todo) if (now && hash(now) !== installed[f] && !(data && now.equals(data))) write(path.join(edited, f), now);
  for (const { f, data, now } of todo) if (data ? !now?.equals(data) : now) data ? write(path.join(home, f), data) : remove(path.join(home, f));
  // Done: the next install starts its own backup. The copies go first; the lists without them do no harm.
  const old = path.join(keep, `undone ${stamp()}`);
  fs.mkdirSync(old, { recursive: true });
  for (const f of ["herdr-app", "added.json", "installed.json"]) if (fs.existsSync(path.join(keep, f))) patiently(path.join(keep, f), () => fs.renameSync(path.join(keep, f), path.join(old, f)));
  return todo.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [from, home = path.join(os.homedir(), ".config", "herdr-app"), keep = path.join(os.homedir(), ".dadanx", "backup", "7")] = process.argv.slice(2);
  try {
    if (!from) throw new Error("Give the staging folder's herdr-app, or --undo.");
    console.log(from === "--undo" ? `${undo(home, keep)} files put back or removed.` : `${await install(from, home, keep)} files changed. The originals are in ${keep}.`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
