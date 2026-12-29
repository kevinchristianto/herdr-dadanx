// Data for the Summary sidebar. Read only: Claude logs, git, the ledger and the limits cache.
// The same scan runs on Windows and inside WSL (`node collect.mjs scan <options json>`), each
// with its own cache file in state/, so WSL logs are read at native speed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFile, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DAY = 86400000;
const KEEP = 40 * DAY; // longer than any window shown (a month)
const RECENT = 30 * DAY;
const WSL_EVERY = 180000; // longer than WSL's idle timeouts, so a refresh can't keep it awake
const GRACE = 15 * 60000;

// One line, no control or direction-changing characters, short.
export const snippet = (s, max = 160) => {
  const line = String(s ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, " ").replace(/\s+/g, " ").trim();
  return line.length > max ? line.slice(0, max - 1).trimEnd() + "…" : line;
};

// How Claude Code names a folder's log directory.
export const encode = (folder) => folder.replace(/[^A-Za-z0-9]/g, "-").toLowerCase();

export const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
};

export function writeJson(file, value) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, typeof value === "string" ? value : JSON.stringify(value));
  fs.renameSync(tmp, file);
}

// ---- Claude logs

const WANTED = /"type":"(?:assistant|ai-title|custom-title|last-prompt)"|"subtype":"away_summary"/;

// "Goal: x; y is done. Next, do z. (turn off recaps in /config)"
export function splitRecap(text) {
  const [, now, next] = /^(.*?)(?:\bNext(?:,|:)\s*(.*))?$/s.exec(String(text ?? "").replace(/\s*\(turn off recaps in \/config\)\s*$/i, "").trim());
  return { text: snippet(now || next, 300), next: snippet(now ? next : "", 200) };
}

// Folds one log line into the file's facts and the shared table of API responses.
// A response repeats over several lines, and forked sessions copy it with zeroed usage:
// one row per message id, keeping the most complete one.
export function readLine(line, file, msgs) {
  if (!WANTED.test(line)) return;
  let e;
  try { e = JSON.parse(line); } catch { return; }
  if (e.type === "ai-title") file.title = snippet(e.aiTitle, 120);
  else if (e.type === "custom-title") file.named = snippet(e.customTitle, 120);
  else if (e.type === "last-prompt") file.prompt = snippet(e.lastPrompt);
  else if (e.subtype === "away_summary") file.recap = { ...splitRecap(e.content), at: Date.parse(e.timestamp) };
  else if (e.type === "assistant" && e.message) {
    const at = Date.parse(e.timestamp);
    if (at > (file.at ?? 0)) file.at = at;
    if (!file.cwd && e.cwd && encode(e.cwd) === file.dir) file.cwd = e.cwd;
    const u = e.message.usage;
    if (!u || !e.message.id) return;
    const c1 = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    const row = [at, e.message.model, file.dir, u.input_tokens ?? 0, (u.cache_creation_input_tokens ?? 0) - c1, c1, u.cache_read_input_tokens ?? 0, u.output_tokens ?? 0, u.speed === "fast" ? 1 : 0];
    const size = (r) => r[3] + r[4] + r[5] + r[6] + r[7];
    if (size(row) && size(row) > (msgs[e.message.id] ? size(msgs[e.message.id]) : 0)) msgs[e.message.id] = row;
  }
}

// Reads what was added since last time, up to the last complete line.
export function readLog(name, file, msgs) {
  const { size } = fs.statSync(name);
  if (size === file.off) return;
  if (size < (file.off ?? 0)) file.off = 0;
  const fd = fs.openSync(name, "r");
  try {
    const chunk = Buffer.allocUnsafe(8 << 20);
    let rest = Buffer.alloc(0), pos = file.off ?? 0, n;
    while ((n = fs.readSync(fd, chunk, 0, chunk.length, pos)) > 0) {
      pos += n;
      const end = chunk.subarray(0, n).lastIndexOf(10);
      if (end < 0) { rest = Buffer.concat([rest, chunk.subarray(0, n)]); continue; }
      for (const line of Buffer.concat([rest, chunk.subarray(0, end)]).toString("utf8").split("\n")) readLine(line, file, msgs);
      rest = Buffer.from(chunk.subarray(end + 1, n));
    }
    file.off = pos - rest.length;
  } finally { fs.closeSync(fd); }
}

export function readLogs(root, cache) {
  const seen = new Set();
  const walk = (dir, top) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, top ?? e.name.toLowerCase());
      else if (top && e.name.endsWith(".jsonl")) {
        const id = path.relative(root, full);
        seen.add(id);
        // Sub-agents' logs sit deeper: their cost counts, their titles aren't the session's.
        const file = (cache.files[id] ??= { dir: top, sub: path.dirname(path.dirname(full)) !== root });
        try { readLog(full, file, cache.msgs); } catch {}
      }
    }
  };
  walk(root);
  for (const id of Object.keys(cache.files)) if (!seen.has(id)) delete cache.files[id];
  const old = Date.now() - KEEP;
  for (const [id, row] of Object.entries(cache.msgs)) if (!(row[0] > old)) delete cache.msgs[id];
}

// ---- Prices

// USD for one row, or null when the model isn't in pricing.json.
export function cost(row, models) {
  const [, model, , ...tokens] = row;
  const m = models[model] ?? models[String(model).replace(/-\d{8}$/, "")];
  if (!m) return null;
  const count = tokens.slice(0, 5);
  const prompt = count[0] + count[1] + count[2] + count[3];
  const price = m.over && prompt > m.over ? m.long : m.price;
  if (tokens[5] && !m.fast) return null;
  return (count.reduce((sum, n, i) => sum + n * price[i], 0) * (tokens[5] ? m.fast : 1)) / 1e6;
}

export function totals(rows, models, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const week = now.getTime() - 7 * DAY;
  const out = { today: 0, week: 0, month: 0, unpriced: {}, byDir: {} };
  for (const row of rows) {
    if (row[0] < Math.min(month, week)) continue;
    const usd = cost(row, models);
    if (usd === null) { out.unpriced[row[1]] = (out.unpriced[row[1]] ?? 0) + 1; continue; }
    if (row[0] >= today) out.today += usd;
    if (row[0] >= month) out.month += usd;
    if (row[0] >= week) { out.week += usd; out.byDir[row[2]] = (out.byDir[row[2]] ?? 0) + usd; }
  }
  return out;
}

// ---- Milestone

// Candidates in order of trust. The first wins unless another is clearly newer: a session goes
// on for a moment after its report, which doesn't make its title better news.
export function milestone(candidates) {
  const have = candidates.filter((c) => c?.text && c.at);
  const newest = Math.max(...have.map((c) => c.at));
  return have.find((c) => c.at >= newest - GRACE) ?? null;
}

// ---- One side: logs and git

const run = (cmd, args, options = {}) => new Promise((resolve) => {
  execFile(cmd, args, { encoding: "utf8", windowsHide: true, timeout: 8000, maxBuffer: 16 << 20, ...options }, (error, stdout) => resolve(error ? null : stdout));
});

async function git(folder) {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
  const [status, log] = await Promise.all([
    run("git", ["-C", folder, "status", "--porcelain=v2", "--branch"], { env }),
    run("git", ["-C", folder, "log", "-1", "--format=%ct%x09%s"], { env }),
  ]);
  if (status === null) return null;
  const lines = status.split("\n").filter(Boolean);
  const [at, text] = (log ?? "").split("\t");
  return {
    branch: lines.find((l) => l.startsWith("# branch.head "))?.slice(14) ?? null,
    dirty: lines.filter((l) => !l.startsWith("#")).length,
    commit: text ? { text: snippet(text, 120), at: Number(at) * 1000 } : null,
  };
}

const inside = (folder, root) => {
  const low = (s) => (/^[A-Za-z]:/.test(s) ? s.replace(/\//g, "\\").toLowerCase() : s).replace(/[\\/]+$/, "");
  const [f, r] = [low(folder), low(root)];
  return f.startsWith(r) && /[\\/]/.test(f[r.length] ?? "");
};

const accountHash = () => {
  const id = readJson(path.join(os.homedir(), ".claude.json"), {}).oauthAccount?.accountUuid;
  return id ? createHash("sha256").update(id).digest("hex") : null;
};

// { cache, roots, folders, account }: updates the cache file and returns it.
export async function scan({ cache: file, roots, folders, account }) {
  const cache = { files: {}, msgs: {}, ...readJson(file, {}) };
  readLogs(path.join(os.homedir(), ".claude", "projects"), cache);
  const since = Date.now() - RECENT;
  const active = Object.values(cache.files).filter((f) => f.cwd && f.at > since).map((f) => f.cwd);
  const committed = roots.flatMap((root) => {
    try { return fs.readdirSync(root).map((n) => path.join(root, n)); } catch { return []; }
  }).filter((f) => { try { return fs.statSync(path.join(f, ".git", "logs", "HEAD")).mtimeMs > since; } catch { return false; } });
  const wanted = new Map(folders.map((f) => [encode(f), f]));
  for (const f of [...active, ...committed]) if (roots.some((r) => inside(f, r)) && !wanted.has(encode(f)) && fs.existsSync(f)) wanted.set(encode(f), f);
  cache.folders = Object.fromEntries(await Promise.all([...wanted.values()].map(async (f) => [f, await git(f)])));
  if (account !== undefined) { const mine = accountHash(); cache.sameAccount = account && mine ? account === mine : null; }
  cache.at = Date.now();
  try { writeJson(file, cache); } catch {} // another run is writing the same thing
  return cache;
}

// ---- Both sides

export const toWsl = (p) => p.replace(/^([A-Za-z]):/, (_, d) => `/mnt/${d.toLowerCase()}`).replace(/\\/g, "/");
// The user's own WSL programs, without the slow login shell.
export const wslSh = (distro, script, ...args) => ["-d", distro, "-e", "/bin/sh", "-c", `PATH="$HOME/.local/bin:$PATH"; export PATH; ${script}`, "sh", ...args];

function wslRunning() {
  const r = spawnSync("wsl.exe", ["-l", "--running", "-q"], { windowsHide: true, timeout: 5000 });
  return (r.stdout?.toString("utf16le") ?? "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

export function limits(dir = path.join(os.homedir(), ".cache", "ccstatusline")) {
  let newest = null;
  try {
    for (const n of fs.readdirSync(dir)) if (/^usage-.*\.json$/.test(n)) {
      const at = fs.statSync(path.join(dir, n)).mtimeMs;
      if (!newest || at > newest.at) newest = { at, file: path.join(dir, n) };
    }
  } catch {}
  const u = newest && readJson(newest.file, null);
  if (!u) return null;
  const one = (used, reset) => (typeof used === "number" ? { used, resetAt: Date.parse(reset) || null } : null);
  return { at: newest.at, session: one(u.sessionUsage, u.sessionResetAt), weekly: one(u.weeklyUsage, u.weeklyResetAt) };
}

// projects: the remembered ones; ledger: its entries; wslBusy: a Dadanx agent is working in WSL now.
export async function summary({ config, ledger, state, wslBusy = false, now = Date.now() }) {
  const projects = Object.entries(config.projects).map(([key, p]) => ({ key, ...p }));
  const distros = [...new Set([...config.roots, ...projects].map((p) => p.wsl).filter(Boolean))];
  const side = (wsl) => ({
    roots: config.roots.filter((r) => (r.wsl ?? null) === wsl).map((r) => r.folder),
    folders: projects.filter((p) => (p.wsl ?? null) === wsl).map((p) => p.folder),
  });
  const cacheFile = (wsl) => path.join(state, `cache-${wsl ?? "windows"}.json`);
  const old = distros.map((d) => [d, readJson(cacheFile(d), null)]);
  // A try that brought nothing counts as well: it may take a minute and fail again.
  const triedFile = path.join(state, "wsl-tried.json"), tried = readJson(triedFile, {});
  const due = old.filter(([d, c]) => (wslBusy && (c?.at ?? 0) >= (tried[d] ?? 0)) || now - Math.max(c?.at ?? 0, tried[d] ?? 0) > WSL_EVERY).map(([d]) => d);
  const running = due.length ? wslRunning() : [];
  if (due.some((d) => running.includes(d))) try { writeJson(triedFile, { ...tried, ...Object.fromEntries(due.map((d) => [d, now])) }); } catch {}
  const [windows, ...wsl] = await Promise.all([
    scan({ cache: cacheFile(null), ...side(null) }),
    ...old.map(async ([d, cached]) => {
      if (!due.includes(d) || !running.includes(d)) return [d, cached];
      const options = JSON.stringify({ cache: toWsl(cacheFile(d)), account: accountHash(), ...side(d) });
      await run("wsl.exe", wslSh(d, 'exec node "$1" scan "$2"', toWsl(path.join(HERE, "collect.mjs")), options), { timeout: 60000 });
      return [d, readJson(cacheFile(d), cached)];
    }),
  ]);
  const sides = [[null, windows], ...wsl].filter(([, c]) => c);
  const { models } = readJson(path.join(HERE, "pricing.json"), { models: {} });
  const all = totals(sides.flatMap(([, c]) => Object.values(c.msgs)), models, new Date(now));

  const cards = [];
  for (const [distro, c] of sides) {
    const byDir = totals(Object.values(c.msgs), models, new Date(now)).byDir;
    for (const [folder, g] of Object.entries(c.folders ?? {})) {
      const known = projects.find((p) => (p.wsl ?? null) === distro && encode(p.folder) === encode(folder));
      const mine = known ? ledger.filter((e) => e.project === known.key) : [];
      const report = mine.findLast((e) => e.type === "report");
      const session = Object.values(c.files).filter((f) => f.dir === encode(folder) && !f.sub && f.at).sort((a, b) => b.at - a.at)[0];
      const marked = mine.findLast((e) => e.type === "report" && e.milestone);
      const title = session && (session.named || session.title);
      const best = milestone([
        marked && { source: "report", text: marked.milestone, next: marked.next, at: marked.at },
        session?.recap && { source: "recap", ...session.recap },
        (title || session?.prompt) && { source: "session", text: title || session.prompt, at: session.at },
        g?.commit && { source: "commit", text: g.commit.text, at: g.commit.at },
      ]);
      const answered = report && mine.some((e) => e.at > report.at && e.type !== "report");
      cards.push({
        key: known?.key ?? null, name: known?.name ?? folder.split(/[\\/]/).pop(), folder, wsl: distro, space: known?.space ?? null,
        milestone: best, next: best?.next || null,
        question: report?.status === "question" && !answered ? snippet(report.text, 300) : null,
        prompt: session?.prompt ?? null, commit: g?.commit ?? null, branch: g?.branch ?? null, dirty: g?.dirty ?? 0,
        cost7: byDir[encode(folder)] ?? 0,
        lastAt: Math.max(0, ...[report?.at, session?.at, session?.recap?.at, g?.commit?.at].filter(Boolean)),
        readAt: c.at,
      });
    }
  }
  const { byDir: _, ...money } = all;
  return {
    at: now, limits: limits(), cost: money,
    // Only true when every WSL sign-in was seen to be the Windows one.
    limitsCoverWsl: wsl.every(([, c]) => !c || c.sameAccount === true),
    projects: cards.sort((a, b) => b.lastAt - a.lastAt),
  };
}

if (process.argv[2] === "scan" && import.meta.url === pathToFileURL(process.argv[1]).href) await scan(JSON.parse(process.argv[3]));
