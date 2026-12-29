// The `dadanx` command: hands briefs to one Claude agent per project and brings reports back.
// See DESIGN.md. Text for agents only ever travels as one argument of an argument array.
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { limits, readJson, snippet, summary, toWsl, writeJson, wslSh } from "./collect.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOME = process.env.DADANX_HOME ?? HERE; // tests use their own
const STATE = path.join(HOME, "state");
const CONFIG = path.join(HOME, "config.json");
const LEDGER = path.join(STATE, "ledger.jsonl");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Refusal extends Error {}
const refuse = (text) => { throw new Refusal(text); };

// ---- Programs

// { code, stdout, stderr }; code is null when it timed out or couldn't start.
const run = (cmd, args, timeout = 90000) => new Promise((resolve) => {
  const fake = process.env.DADANX_FAKE; // tests stand in for hc and herdr-app
  if (fake && /^(?:hc|herdr-app)$/.test(cmd)) [cmd, args] = [process.execPath, [fake, cmd, ...args]];
  execFile(cmd, args, { encoding: "utf8", windowsHide: true, timeout, cwd: os.homedir(), maxBuffer: 16 << 20 }, (error, stdout, stderr) =>
    resolve({ code: error ? (typeof error.code === "number" ? error.code : null) : 0, stdout, stderr: stderr || (error?.message ?? "") }));
});

async function hc(command, ...args) {
  const r = await run("hc", [command, "--json", ...args]);
  let out = null;
  try { out = JSON.parse(r.stdout || r.stderr); } catch {}
  return { code: r.code, out, why: out?.error?.message ?? (r.code === 0 ? "" : r.stderr.trim() || "hc did not answer") };
}

async function relabel(address, ...labels) {
  const r = await hc("label", address, ...labels);
  if (r.code !== 0) refuse(`${address} could not be relabelled, so nothing was started or sent: ${r.why}`);
}

async function app(command, args) {
  const r = await run("herdr-app", ["do", command, JSON.stringify(args)], 15000);
  return r.code === 0;
}

// ---- One at a time

// Runs `work` while no other dadanx process holds the same name. A named pipe has one owner, and
// Windows frees it when that process ends, however it ends: there is no stale lock to clean up.
export async function locked(name, wait, busy, work) {
  const pipe = `\\\\.\\pipe\\dadanx-${createHash("sha256").update(`${HOME.toLowerCase()}|${name}`).digest("hex").slice(0, 32)}`;
  const server = net.createServer((s) => s.destroy());
  const take = () => new Promise((done, fail) => {
    const error = (e) => (e.code === "EADDRINUSE" ? done(false) : fail(e));
    server.once("error", error);
    server.listen(pipe, () => { server.off("error", error); done(true); });
  });
  for (const until = Date.now() + wait; !(await take()); await sleep(150)) if (Date.now() > until) return busy();
  try { return await work(); } finally { await new Promise((done) => server.close(done)); }
}
const forConfig = (work) => locked("config", 40000, () => refuse("Another dadanx command is changing the project list. Nothing was changed. Try again."), work);
const forProject = (p, work) => locked(`project ${p.key}`, 45000, () => refuse(`Another hand-over to ${p.name} is still going on. Nothing was done. Try again in a moment.`), work);
// Starting, stopping and delivering to Dadanx itself. Never taken together with a project's, so
// a send that waits for its agent can't block that agent's report.
const forDadanx = (wait, busy, work) => locked("orchestrator", wait, busy, work);

// ---- Config and ledger

export function config() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG, "utf8").replace(/^\uFEFF/, "")); } catch (e) {
    if (e.code !== "ENOENT") refuse(`The project list could not be read, so nothing was done: ${CONFIG}: ${e.message}`);
  }
  const group = (x) => x && typeof x === "object" && !Array.isArray(x);
  if (!group(c) || !group(c.projects ?? {}) || !Array.isArray(c.roots ?? [])) refuse(`The project list is not in the expected form, so nothing was done: ${CONFIG}`);
  return { model: "sonnet", roots: [], projects: {}, ...c };
}
const save = (c) => writeJson(CONFIG, JSON.stringify(c, null, 2) + "\n");

const ledger = () => {
  let text = "";
  try { text = fs.readFileSync(LEDGER, "utf8"); } catch {}
  return text.split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
};
const log = (entry) => {
  fs.mkdirSync(STATE, { recursive: true });
  const e = { id: randomUUID(), at: Date.now(), ...entry };
  fs.appendFileSync(LEDGER, JSON.stringify(e) + "\n");
  return e;
};
export const pending = (entries) => {
  const passed = new Set(entries.filter((e) => e.type === "passed").flatMap((e) => e.ids));
  return entries.filter((e) => e.type === "report" && !passed.has(e.id));
};

// Without what belongs to a forgotten project whose key is in use again.
export const current = (entries) => {
  const until = new Map(entries.flatMap((e, i) => (e.type === "forgot" ? [[e.key, i]] : [])));
  return entries.filter((e, i) => !(i < until.get(e.project)));
};

// Every brief with what became of it. `result`: "ok", "waits" (for the user to answer a question on
// its screen), "unsure", "not sent", "dropped"; none: being handed over, or the sender was stopped.
export function tasks(entries) {
  const byId = new Map();
  for (const e of current(entries)) {
    if (e.type === "task") byId.set(e.id, { ...e, reports: 0 });
    const t = byId.get(e.task);
    if (t && e.type === "sent") Object.assign(t, { terminal: e.terminal ?? t.terminal, result: e.result, why: e.why });
    if (t && e.type === "report") { t.reports++; t.result = "ok"; if (e.status === "done") t.closed = true; }
    if (t && /^(?:not sent|dropped)$/.test(t.result ?? "")) t.closed = true;
  }
  return [...byId.values()];
}
export const openTasks = (entries, key) => tasks(entries).filter((t) => t.project === key && !t.closed);
const goal = (t) => snippet(/^Goal:\s*(.*)/m.exec(t.brief)?.[1], 160);

// ---- Locations: { folder, wsl? }

const same = (a, b) => (a.wsl ?? "").toLowerCase() === (b.wsl ?? "").toLowerCase()
  && (a.wsl ? a.folder === b.folder : a.folder.toLowerCase() === b.folder.toLowerCase());
export const where = (p) => (p.wsl ? `${p.folder} (WSL ${p.wsl})` : p.folder);
const baseName = (folder) => folder.split(/[\\/]/).filter(Boolean).pop() ?? folder;

// Any way of writing a folder. wsl "" is the default distro; null: not a full path.
export function parseLocation(text) {
  const s = text.trim().replace(/^(["'])(.*)\1$/, "$2");
  const trim = (p) => p.replace(/\/+/g, "/").replace(/(.)\/$/, "$1");
  const unc = /^[\\/]{1,2}wsl(?:\.localhost|\$)[\\/]+([^\\/]+)(.*)$/i.exec(s);
  if (unc) return { wsl: unc[1], folder: trim(unc[2].replace(/\\/g, "/") || "/") };
  const drive = /^(?:([A-Za-z]):|\/mnt\/([A-Za-z])(?=\/|$)|\/([A-Za-z])(?=\/|$))(.*)$/.exec(s);
  if (drive) return { folder: path.win32.normalize(`${(drive[1] ?? drive[2] ?? drive[3]).toUpperCase()}:\\${drive[4].replace(/^[\\/]+/, "")}`).replace(/(.[^:])\\$/, "$1") };
  if (s.startsWith("/")) return { wsl: "", folder: trim(s) };
  return null;
}

// The folder as the file system spells it, or null when it isn't there. Throws when WSL can't say.
async function realFolder(loc) {
  if (loc.wsl === undefined) {
    try { return fs.statSync(loc.folder).isDirectory() ? { folder: fs.realpathSync.native(loc.folder) } : null; } catch { return null; }
  }
  const script = 'if cd "$1" 2>/dev/null; then printf "yes\\n%s\\n%s\\n" "$WSL_DISTRO_NAME" "$(pwd -P)"; else printf "no\\n%s\\n" "$WSL_DISTRO_NAME"; fi';
  const args = wslSh(loc.wsl, script, loc.folder);
  const r = await run("wsl.exe", loc.wsl ? args : args.slice(2), 30000);
  const [yes, distro, folder] = r.stdout.split("\n");
  if (yes === "yes") return { wsl: distro, folder };
  if (yes === "no") { loc.wsl ||= distro; return null; }
  return refuse(`WSL ${loc.wsl || "(default distro)"} did not answer, so ${loc.folder} could not be checked. Is that distro installed?`);
}

// ---- Which project

// Exact key, name, alias or location, ignoring case. All that fit, never a pick.
export function matches(projects, word) {
  const w = word.trim().toLowerCase();
  const loc = parseLocation(word);
  return Object.entries(projects).map(([key, p]) => ({ key, ...p })).filter((p) =>
    [p.key, p.name, ...(p.aliases ?? [])].some((n) => n.toLowerCase() === w)
    || (loc && same(loc.wsl === "" ? { ...loc, wsl: p.wsl } : loc, p)));
}

const line = (p) => `  ${p.name}  key ${p.key}${p.aliases?.length ? `, also ${p.aliases.join(", ")}` : ""}  ${where(p)}`;

export function resolve(projects, word) {
  const found = matches(projects, word ?? "");
  if (found.length === 1) return found[0];
  if (found.length) refuse(`"${word}" fits ${found.length} projects. Ask the user which one, then use its key or location:\n${found.map(line).join("\n")}`);
  const known = Object.entries(projects).map(([key, p]) => line({ key, ...p }));
  return refuse(`No remembered project is called "${word ?? ""}". Run: dadanx find ${word ?? "<words>"}\nRemembered:\n${known.join("\n") || "  none"}`);
}

async function checkFolder(p) {
  if (!(await realFolder(p))) refuse(`${p.name}'s folder is gone: ${where(p)}. Nothing was sent. Run dadanx find ${baseName(p.folder)}, or ask the user where it is now, then dadanx add <location>.`);
}

// ---- Find

const SKIP = /^(?:\..*|\$.*|node_modules|vendor|dist|build|target|bin|obj|venv|__pycache__|System Volume Information)$/i;
const squash = (s) => s.toLowerCase().replace(/[\s_-]+/g, "");

// Why a folder name fits the words, or null.
export function fits(name, words) {
  const n = squash(name), w = squash(words);
  if (!w) return null;
  if (n === w) return "exact name";
  if (n.includes(w)) return `name contains "${words}"`;
  const parts = words.toLowerCase().split(/[\s_-]+/).filter(Boolean);
  if (parts.length > 1 && parts.every((x) => n.includes(x))) return "name contains every word";
  return null;
}

async function windowsFolders(root, depth, until) {
  const out = [];
  let level = [root];
  for (let d = 0; d < depth && level.length; d++) {
    const next = [];
    for (const dir of level) {
      if (Date.now() > until) return { out, why: "ran out of time" };
      let entries;
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { if (dir === root) return { out, why: e.message }; continue; }
      for (const e of entries) if (e.isDirectory() && !SKIP.test(e.name)) next.push(path.join(dir, e.name));
    }
    out.push(...next);
    level = next;
  }
  return { out };
}

async function wslFolders(root, distro, depth, ms) {
  const script = 'cd "$1" && exec find . -mindepth 1 -maxdepth "$2" -type d \\( -name node_modules -o -name vendor -o -name dist -o -name build -o -name target -o -name venv -o -name ".*" \\) -prune -o -type d -print';
  const r = await run("wsl.exe", wslSh(distro, script, root, String(depth)), ms);
  const out = r.stdout.split("\n").filter((l) => l.startsWith("./")).map((l) => `${root}/${l.slice(2)}`);
  // find exits 1 for one unreadable folder; what it listed still counts.
  return { out, why: r.code === null ? "ran out of time or WSL did not answer" : r.code && !out.length ? r.stderr.trim() || "could not be read" : null };
}

export async function find(roots, words, ms = 4000) {
  let candidates = [], problems = [];
  for (const depth of [1, 3]) {
    const until = Date.now() + ms;
    const sides = await Promise.all(roots.map(async (r) => ({ r, ...(r.wsl ? await wslFolders(r.folder, r.wsl, depth, ms) : await windowsFolders(r.folder, depth, until)) })));
    problems = sides.filter((s) => s.why).map((s) => `${where(s.r)}: ${s.why}`);
    candidates = sides.flatMap((s) => s.out.map((folder) => ({ folder, ...(s.r.wsl && { wsl: s.r.wsl }), why: fits(baseName(folder), words) }))).filter((c) => c.why);
    if (candidates.length) break;
  }
  const exact = candidates.filter((c) => c.why === "exact name");
  return { exact, partial: candidates.filter((c) => c.why !== "exact name"), problems };
}

// ---- Add, alias, forget

export async function add(c, text, { name, alias } = {}) {
  const loc = parseLocation(text ?? "") ?? refuse(`"${text ?? ""}" is not a full path. Give a Windows path (D:\\Projects\\x), a Linux path (/home/me/x) or \\\\wsl.localhost\\Distro\\home\\me\\x.`);
  const real = (await realFolder(loc)) ?? refuse(`There is no folder ${where(loc)}. Nothing was remembered. Ask the user to check the location.`);
  const known = Object.entries(c.projects).find(([, p]) => same(p, real));
  const base = baseName(real.folder);
  let key = known?.[0];
  if (!key) {
    key = base.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, "-").replace(/^-+|-+$/g, "") || "project";
    if (c.projects[key] && real.wsl) key += "-wsl";
    for (let n = 2, k = key; c.projects[key]; n++) key = `${k}-${n}`;
  }
  const p = (c.projects[key] = { name: base, aliases: [], ...known?.[1], ...real });
  if (name) p.name = snippet(name, 40);
  if (alias) addAlias(c, key, alias);
  return { key, ...p, updated: Boolean(known) };
}

export function addAlias(c, key, alias) {
  const a = snippet(alias, 40) || refuse("The alias is empty.");
  const taken = matches(c.projects, a).filter((p) => p.key !== key);
  if (taken.length) refuse(`"${a}" already means another project:\n${taken.map(line).join("\n")}`);
  const list = (c.projects[key].aliases ??= []);
  if (!matches({ [key]: c.projects[key] }, a).length) list.push(a);
}

// ---- Briefs and reports

const HEADINGS = ["Goal", "User's words", "Context", "Done when", "Limits"];
// Keeps line breaks and tabs. Escape sequences could end a paste early and type keys.
export const clean = (text) => text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "").replace(/^\uFEFF/, "").trim();

export function checkBrief(text) {
  const missing = HEADINGS.filter((h, i) => {
    const at = new RegExp(`^${h.replace("'", "['’]")}:`, "m").exec(text);
    if (!at) return true;
    const rest = text.slice(at.index + at[0].length);
    const others = HEADINGS.filter((_, j) => j !== i).map((o) => o.replace("'", "['’]")).join("|");
    return !rest.split(new RegExp(`^(?:${others}):`, "m"))[0].trim();
  });
  if (missing.length) refuse(`The brief was not sent. Missing or empty: ${missing.map((h) => `${h}:`).join(", ")}`);
  if (text.length > 20000) refuse("The brief was not sent: over 20,000 characters. Leave out what the agent can look up itself.");
}

async function stdin() {
  if (process.stdin.isTTY) refuse("Pass the text on stdin, for example with <<'EOF'.");
  const parts = [];
  for await (const part of process.stdin) parts.push(part);
  return clean(Buffer.concat(parts).toString("utf8")) || refuse("The text on stdin is empty.");
}

// ---- Terminals

const live = (t) => t && t.state === "live";
const statusOf = (t) => t?.status?.state ?? null;
// Any agent: a session the user opened counts too.
const isAgent = (t) => live(t) && statusOf(t) && !/^(?:powershell|pwsh|cmd|bash|sh)(?:\.exe)?$/i.test(t.foreground?.name ?? "");
// Whether it is still the program this command started. Herdr brings a terminal back after a crash
// or reboot with its labels, but with a shell (and that in `argv`): a brief must never go there.
const launched = (t, file) => {
  const f = path.join(HERE, file), names = [f, toWsl(f)].map((n) => n.toLowerCase());
  return live(t) && (t.argv ?? []).some((a) => names.includes(a.toLowerCase()));
};
export const isBoss = (t) => t?.labels?.["dadanx.role"] === "orchestrator" && launched(t, "system-prompt.md");
export const isProject = (t, key = t?.labels?.["dadanx.project"]) => Boolean(key) && t?.labels?.["dadanx.project"] === key && launched(t, "project-agent.md");
const wasProject = (t) => Boolean(t?.labels?.["dadanx.past"]) && launched(t, "project-agent.md");
const starting = (t) => !t.status && Date.now() - t.created_ms < 60000;

const details = async (address) => { const r = await hc("get", address); return r.code === 0 ? r.out : null; };
async function terminals(label) {
  const r = await hc("ls", ...(label ? ["--label", label] : []));
  if (r.code !== 0) refuse(`herdr-core did not answer: ${r.why}`);
  return (await Promise.all(r.out.terminals.map((t) => details(t.address)))).filter(live);
}
const pick = (all, ours) => { const mine = all.filter((t) => ours(t)); return mine.find(statusOf) ?? mine.find(starting) ?? null; };
const boss = async () => pick(await terminals(ORCHESTRATOR), isBoss);

// Waits until a started agent has taken its first message, or can't.
async function settled(address, taken) {
  let t = null;
  for (const until = Date.now() + 60000; Date.now() < until; await sleep(700)) {
    t = await details(address);
    if (!live(t)) return { ok: false, why: `Claude ended right after starting: ${snippet((await run("hc", ["read", address, "--lines", "10"])).stdout, 300)}` };
    if (statusOf(t) === "blocked") return { ok: false, waits: true, why: `it waits for the user: ${t.status.msg ?? "a question on its screen"}` };
    if (statusOf(t) === "error") return { ok: false, why: `it reports an error: ${t.status.msg ?? "see its tab"}` };
    if (taken(t)) return { ok: true };
  }
  return { ok: false, why: "it showed no sign of having received the message within 60 seconds" };
}

const newId = (kind) => kind + randomBytes(16).toString("hex");

async function start(argv, { cwd, labels, space, spaceName }) {
  const id = space ?? newId("sp");
  const all = { ...labels, "herdr.space": id, "herdr.tab": newId("tb") };
  const r = await hc("run", "--bg", "--no-parent", "--cwd", cwd, ...Object.entries(all).flatMap(([k, v]) => ["--label", `${k}=${v}`]), "--", ...argv);
  if (r.code !== 0 || !r.out?.address) refuse(`The agent could not be started: ${r.why}`);
  if (!space) for (let i = 0; i < 10 && !(await app("space.rename", { id, name: spaceName })); i++) await sleep(300);
  return r.out.address;
}

const SESSIONS = path.join(os.homedir(), ".claude", "projects");
const ORCHESTRATOR = "dadanx.role=orchestrator";

function dadanxArgv(first) {
  const file = path.join(STATE, "session.json");
  const id = readJson(file, null)?.id ?? randomUUID();
  writeJson(file, { id });
  // Nothing to resume until the first message was saved.
  const exists = fs.existsSync(path.join(SESSIONS, HERE.replace(/[^A-Za-z0-9]/g, "-"), `${id}.jsonl`));
  return ["claude", "--setting-sources", "project,local", "--strict-mcp-config", "--tools", "Bash,Read,AskUserQuestion",
    "--permission-mode", "manual", "--model", config().model, "--system-prompt-file", path.join(HERE, "system-prompt.md"),
    "--system-prompt-snapshot", "off", "-n", "Dadanx", exists ? "--resume" : "--session-id", id, ...(first ? [first] : [])];
}

// Only this command starts a line with a project's tag: whatever an agent wrote is indented.
export const reportText = (e) => [`[${e.name.replace(/[[\]]/g, "")}] ${e.status}: ${e.text}`, e.milestone && `Milestone: ${e.milestone}`, e.next && `Next: ${e.next}`]
  .filter(Boolean).join("\n").split(/[\n\u2028\u2029]/).join("\n  ");
const passed = (entries) => entries.length && log({ type: "passed", ids: entries.map((e) => e.id) });

// ---- Commands

// Hands Dadanx every report it hasn't had. Only with its lock held.
async function passOn(to) {
  for (let waiting; (waiting = pending(ledger())).length;) {
    const r = await deliver(to, waiting.map(reportText).join("\n\n"), isBoss);
    if (!r.ok) return false;
    passed(waiting);
  }
  return true;
}

const turning = (work) => forDadanx(75000, () => refuse("Dadanx is being started or stopped right now. Try again in a moment."), work);

async function on() {
  await app("layout.show", { id: "summary" });
  const all = await terminals(ORCHESTRATOR);
  if (pick(all, isBoss)) return "Dadanx is already on.";
  // What Herdr brought back in its place stays as it is, beside the new one.
  const left = all.filter((t) => !isBoss(t));
  for (const t of left) await relabel(t.address, "dadanx.role=", "dadanx.past=orchestrator");
  fs.mkdirSync(STATE, { recursive: true });
  const waiting = pending(ledger());
  const first = waiting.length ? `Reports that arrived while you were off:\n\n${waiting.map(reportText).join("\n\n")}` : null;
  const address = await start(dadanxArgv(first), { cwd: HERE, labels: { "dadanx.role": "orchestrator" }, space: left[0]?.labels["herdr.space"], spaceName: "Dadanx" });
  const r = await settled(address, (t) => (first ? ["working", "done"].includes(statusOf(t)) : Boolean(statusOf(t))));
  if (!r.ok) refuse(`Dadanx started in ${address}, but ${r.why}.`);
  passed(waiting);
  if (pending(ledger()).length) await passOn({ address });
  return `Dadanx is on (${address})${waiting.length ? `, with ${waiting.length} waiting report(s)` : ""}.`;
}

async function off() {
  const all = (await terminals(ORCHESTRATOR)).filter(isBoss);
  if (all.some((t) => statusOf(t) === "working")) refuse("Dadanx is working. Wait until it is done, or interrupt it, then turn it off.");
  for (const t of all) {
    const r = await hc("kill", t.address);
    if (r.code !== 0) refuse(`Dadanx could not be stopped: ${r.why}`);
  }
  await app("layout.hide", { id: "summary" });
  return all.length ? "Dadanx is off. Project agents keep running." : "Dadanx is already off.";
}

// The space to put a project's agent in: its own by config, one that has its agents, or one
// whose first terminal is in the folder now.
async function spaceFor(p, all) {
  const r = await run("herdr-app", ["ls"], 15000);
  let spaces;
  try { spaces = JSON.parse(r.stdout).spaces.filter((s) => !s.machine); } catch { refuse(`The Herdr window did not answer, so there is nowhere to show the agent: ${r.stderr.trim()}`); }
  const byId = new Map(all.map((t) => [t.address, t]));
  const of = (s) => s.tabs.flatMap((t) => t.terminals).map((t) => byId.get(t.terminal)).filter(Boolean);
  const here = (t) => t && !p.wsl && same({ folder: t.foreground?.cwd ?? t.cwd }, p);
  return (p.space && spaces.find((s) => s.name.toLowerCase() === p.space.toLowerCase()))
    || spaces.find((s) => of(s).some((t) => (t.labels["dadanx.project"] ?? t.labels["dadanx.past"]) === p.key))
    || spaces.find((s) => here(of(s)[0])) || null;
}

// Added to the user's own settings: an agent that forgets its report is asked for it once.
const HOOK = JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "dadanx stop-check", timeout: 20 }] }] } });

const agentArgv = (p, brief) => {
  const prompt = path.join(HERE, "project-agent.md");
  if (!p.wsl) return ["claude", "--settings", HOOK, "--append-system-prompt-file", prompt, brief];
  return [process.execPath, path.join(HERE, "dadanx.mjs"), "wsl-agent", p.wsl, p.folder, toWsl(prompt), brief];
};

// Runs inside the agent's terminal: Claude in WSL, still knowing which terminal it is in.
function wslAgent([distro, folder, prompt, brief]) {
  const env = { ...process.env, WSLENV: "HC_TERMINAL_ID:HC_TERMINAL_SOCKET:TERM_PROGRAM:TERM_PROGRAM_VERSION:COLORTERM" };
  process.on("SIGINT", () => {});
  const [d, name, ...rest] = wslSh(distro, 'CLAUDE_CODE_SHELL="$1" exec claude --settings "$2" --append-system-prompt-file "$3" "$4"', toWsl(path.join(HERE, "wsl", "bash")), HOOK, prompt, brief);
  spawn("wsl.exe", [d, name, "--cd", folder, ...rest], { stdio: "inherit", env }).on("exit", (code) => process.exit(code ?? 1));
}

const others = (p, all) => all.filter((t) => isAgent(t) && !isProject(t) && !isBoss(t) && !p.wsl && same({ folder: t.foreground?.cwd ?? t.cwd }, p));

const send = async (word, fresh) => {
  const text = await stdin();
  checkBrief(text);
  const p = resolve(config().projects, word);
  await checkFolder(p);
  return forProject(p, () => handOver(resolve(config().projects, p.key), text, fresh));
};

async function handOver(p, text, fresh) {
  const all = await terminals();
  const entries = ledger(), open = openTasks(entries, p.key);
  const mine = all.filter((t) => isProject(t, p.key));
  let agent = mine.find(statusOf) ?? mine.find(starting);
  // The sender may have been stopped before it could say what happened, and tries again.
  const twin = open.find((t) => t.brief === text && mine.some((m) => m.address === t.terminal || m.labels["dadanx.task"] === t.id));
  if (twin) refuse(`Not sent again: ${p.name}'s agent was already given exactly this brief ${ago(twin.at)} (${twin.id}, ${told(twin)}). Look at its tab. If the brief isn't there, say so under Context and send that.`);

  const notes = [];
  const busy = others(p, all).filter((t) => statusOf(t) === "working").map((t) => t.address);
  if (busy.length) notes.push(`Warning: a session the user opened (${busy.join(", ")}) is working in the same folder. They may edit the same files.`);
  if (p.wsl) notes.push(UNSEEN);
  const leftover = all.filter((t) => t.labels["dadanx.project"] === p.key && !isProject(t)).map((t) => t.address);
  if (leftover.length) notes.push(`Its earlier terminal (${leftover.join(", ")}) no longer runs the agent and was left alone.`);
  const say = (line) => [line, ...notes].join("\n");

  if (agent && fresh) {
    if (["working", "blocked", null].includes(statusOf(agent))) refuse(`${p.name}'s agent is still busy (${agent.address}), and two agents in one folder would get in each other's way. Not sent. Wait for its report, or send without --new to queue this after its current work.`);
    await relabel(agent.address, "dadanx.project=", `dadanx.past=${p.key}`);
    agent = null;
  }
  // Nobody works on these any more: their agent ended, or was just replaced.
  const lost = open.filter((t) => !agent || (t.terminal !== agent.address && agent.labels["dadanx.task"] !== t.id));
  for (const t of lost) log({ type: "sent", task: t.id, result: "dropped" });
  if (lost.length) notes.push(`Never reported as finished by the earlier agent, and now dropped: ${lost.map(goal).join("; ")}`);

  const used = new Set(entries.map((e) => e.id));
  let id;
  do id = randomBytes(2).toString("hex"); while (used.has(id));
  const brief = `${text}\n\nBrief ID: ${id}`;
  log({ type: "task", id, project: p.key, name: p.name, brief: text, terminal: agent?.address });
  const sent = (result, more) => log({ type: "sent", task: id, result, ...more });
  if (agent) {
    const r = await deliver(agent, brief, (t) => isProject(t, p.key));
    sent(r.ok ? "ok" : r.nothing ? "not sent" : "unsure", { why: r.why });
    if (!r.ok) refuse(say(`NOT confirmed for ${p.name}: ${r.why}`));
    return say(`Sent to ${p.name}'s running agent (${agent.address}) in ${where(p)}. Brief ${id}.`);
  }
  let address;
  try {
    const space = await spaceFor(p, all);
    const cwd = p.wsl ? config().roots.find((r) => !r.wsl && fs.existsSync(r.folder))?.folder ?? os.homedir() : p.folder;
    address = await start(agentArgv(p, brief), { cwd, labels: { "dadanx.project": p.key, "dadanx.task": id }, space: space?.id, spaceName: p.space ?? p.name });
  } catch (e) { sent("not sent", { why: e.message }); throw e; }
  sent(undefined, { terminal: address });
  const r = await settled(address, (t) => ["working", "done"].includes(statusOf(t)));
  sent(r.ok ? "ok" : r.waits ? "waits" : "unsure", { why: r.why });
  if (r.waits) return say(`Started a new agent for ${p.name} (${address}) in ${where(p)}, but it has NOT begun: ${r.why}. The user must answer that in ${p.name}'s tab. It then starts on the brief by itself, so don't send it again.`);
  if (!r.ok) refuse(say(`NOT confirmed for ${p.name}: ${r.why} (${address}). Look at its tab before sending again.`));
  return say(`Started a new agent for ${p.name} (${address}) in ${where(p)}. It has the brief (${id}).`);
}

const UNSEEN = "Sessions the user opened inside WSL themselves can't be seen from here.";
const told = (t) => (t.result === "ok" ? "received" : t.result === "waits" ? "waiting for the user to answer a question in its tab" : "NOT confirmed");

// `ours`: whether the terminal still runs the agent this is meant for.
async function deliver(agent, text, ours) {
  if (!agent.status) await settled(agent.address, (t) => Boolean(statusOf(t)));
  const t = await details(agent.address);
  if (!ours(t) || !statusOf(t)) return { ok: false, nothing: true, why: "its agent is no longer running. Nothing was sent." };
  if (statusOf(t) === "blocked") return { ok: false, nothing: true, why: `its agent waits for the user (${t.status.msg ?? t.status.kind ?? "a question on its screen"}). Nothing was sent. The user must answer that in its tab first.` };
  const r = await hc("send", "--", agent.address, text);
  if (r.code === 0) return { ok: true };
  return { ok: false, why: `hc said: ${r.why}. ${r.code === null ? "It may still have arrived: look at its tab before sending again." : "Look at its tab before sending again."}` };
}

async function reply(word) {
  const text = await stdin();
  const p = resolve(config().projects, word);
  const agent = pick(await terminals(`dadanx.project=${p.key}`), (t) => isProject(t, p.key));
  if (!agent) refuse(`${p.name} has no running Dadanx agent, so there is nobody to reply to. For new work use: dadanx send ${p.key}`);
  const r = await deliver(agent, text, (t) => isProject(t, p.key));
  if (!r.ok) refuse(`Not delivered to ${p.name}: ${r.why}`);
  log({ type: "reply", project: p.key, name: p.name, terminal: agent.address, text });
  return `Passed on to ${p.name} (${agent.address}).`;
}

// Briefs this terminal got that no report followed.
export const unreported = (entries, address) => tasks(entries).filter((t) => t.terminal === address && !t.closed && !t.reports);

async function stopCheck() {
  let due;
  try {
    if (JSON.parse(await stdin()).stop_hook_active) return;
    due = unreported(ledger(), process.env.HC_TERMINAL_ID);
  } catch { return; }
  if (due.length) return JSON.stringify({ decision: "block", reason: `You have not reported on ${due.length > 1 ? "these briefs" : "this brief"} from Dadanx: ${due.map((t) => `${t.id} (${goal(t)})`).join("; ")}. Run \`dadanx report --task <id>\` now, as your instructions describe, then stop. If you are waiting for a sub-agent or a background task, report progress. If a brief has not reached you yet, just stop: it comes next.` });
}

const STATUSES = ["done", "question", "blocked", "progress"];

async function report({ status, milestone, next, task }) {
  if (!STATUSES.includes(status)) refuse(`--status must be one of: ${STATUSES.join(", ")}`);
  const text = await stdin();
  if (text.length > 4000) refuse("Not reported: over 4,000 characters. Two or three sentences are enough; details stay in this tab.");
  const me = process.env.HC_TERMINAL_ID && (await details(process.env.HC_TERMINAL_ID));
  if (!isProject(me)) refuse("Not reported: this terminal is not a Dadanx project agent's.");
  const key = me.labels["dadanx.project"];
  const all = tasks(ledger()).filter((t) => t.project === key), open = all.filter((t) => !t.closed);
  const list = open.map((t) => `  ${t.id}  ${goal(t)}`).join("\n") || "  none";
  const about = task ? all.find((t) => t.id === task.toLowerCase()) ?? refuse(`Not reported: there is no brief ${task}. Open briefs:\n${list}`)
    : open.length > 1 ? refuse(`Not reported: several briefs are open. Say which one with --task:\n${list}`) : open[0];
  const name = config().projects[key]?.name ?? key;
  if (/^(?:none|n\/a|nothing)\.?$/i.test(next?.trim() ?? "")) next = "";
  log({ type: "report", project: key, task: about?.id, name, terminal: me.address, status, text, milestone: snippet(milestone, 80), next: snippet(next, 80) });
  // Whoever holds the lock passes this one on too before letting go.
  return forDadanx(20000, () => "Reported and saved. Dadanx is busy with others and gets it next.", async () => {
    const to = await boss();
    if (!to) return "Reported. Dadanx is off and gets it when it starts.";
    return (await passOn(to)) ? "Reported to Dadanx." : "Reported and saved. Dadanx could not take it right now, and gets it with the next report.";
  });
}

const ago = (at) => {
  const m = Math.round((Date.now() - at) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

async function status(word) {
  const c = config();
  const only = word && resolve(c.projects, word);
  const [all, data] = await Promise.all([terminals(), collect()]);
  const raw = ledger(), entries = current(raw);
  const chief = pick(all, isBoss);
  const out = only ? [] : [`Dadanx: ${chief ? statusOf(chief) ?? "starting" : "off"}`];
  for (const [key, q] of Object.entries(c.projects)) {
    if (only && only.key !== key) continue;
    const p = { key, ...q };
    const agent = pick(all, (t) => isProject(t, key));
    const card = data.projects.find((d) => d.key === key);
    const last = entries.findLast((e) => e.type === "report" && e.project === key);
    out.push("", `${p.name} (${key}) ${where(p)}`);
    out.push(`  agent: ${agent ? `${statusOf(agent) ?? "starting"}${agent.status?.msg ? `, ${snippet(agent.status.msg, 100)}` : ""} (${agent.address})` : "none running"}`);
    for (const t of others(p, all)) out.push(`  ${t.labels["dadanx.past"] ? "an earlier Dadanx agent" : "the user's own session"}: ${statusOf(t)}, "${snippet(t.title, 60)}" (${t.address})`);
    if (p.wsl) out.push(`  ${UNSEEN}`);
    for (const t of openTasks(entries, key)) {
      const gone = t.terminal && !all.some((x) => x.address === t.terminal && isProject(x, key));
      out.push(`  open brief ${t.id}, ${ago(t.at)}, ${gone ? "its agent is gone" : told(t)}: ${goal(t)}`);
    }
    if (last) out.push(`  last report, ${ago(last.at)}: ${last.status}: ${snippet(last.text, 300)}`);
    if (card?.milestone) out.push(`  milestone (${card.milestone.source}, ${ago(card.milestone.at)}): ${card.milestone.text}`);
    if (card?.next) out.push(`  next: ${card.next}`);
  }
  // Read by Dadanx itself, they count as passed on, unless they are on their way to it right now.
  const show = () => {
    const waiting = pending(ledger()).filter((e) => !only || e.project === only.key);
    if (waiting.length) out.push("", "Reports not passed on yet:", ...waiting.map(reportText));
    return waiting;
  };
  if (chief && chief.address === process.env.HC_TERMINAL_ID) await forDadanx(5000, () => {}, () => passed(show()));
  else show();
  return out.join("\n").trim();
}

async function collect() {
  fs.mkdirSync(STATE, { recursive: true });
  const c = config();
  const busy = await Promise.all(Object.entries(c.projects).filter(([, p]) => p.wsl).map(async ([key]) => (await terminals(`dadanx.project=${key}`).catch(() => [])).some((t) => isProject(t, key))));
  return summary({ config: c, ledger: current(ledger()), state: STATE, wslBusy: busy.includes(true) });
}

async function findCommand(words) {
  if (!words) refuse("Say what to look for: dadanx find <words>");
  const c = config();
  const known = matches(c.projects, words);
  const { exact, partial, problems } = await find(c.roots, words);
  const show = (f) => {
    const k = Object.entries(c.projects).find(([, p]) => same(p, f));
    return `  ${where(f)}  ${f.why}${k ? `, remembered as ${k[1].name}` : ""}`;
  };
  const out = [];
  if (known.length) out.push("Already remembered:", ...known.map(line));
  if (exact.length) out.push(`Exact folder name (${exact.length}):`, ...exact.map(show));
  if (partial.length) out.push(`Partly matching (${partial.length}${partial.length > 20 ? ", first 20" : ""}):`, ...partial.slice(0, 20).map(show));
  if (!out.length) out.push(`Nothing called "${words}" was found under: ${c.roots.map(where).join(", ")}.`);
  if (problems.length) out.push(`Not fully searched: ${problems.join("; ")}`);
  if (!known.length) {
    out.push(exact.length === 1 ? `One exact match: remember it with dadanx add '${exact[0].wsl ? `\\\\wsl.localhost\\${exact[0].wsl}${exact[0].folder.replace(/\//g, "\\")}` : exact[0].folder}', then send, and name the folder to the user.`
      : exact.length || partial.length ? "Ask the user which one, showing the locations. Don't pick." : "Ask the user where the project is. Don't guess a path.");
  }
  return out.join("\n");
}

const forget = (word) => forProject(resolve(config().projects, word), () => forConfig(async () => {
  const c = config();
  const p = resolve(c.projects, word);
  const all = await terminals();
  if (all.some((t) => isProject(t, p.key))) refuse(`${p.name} still has a live agent. Not forgotten. Close its tab first.`);
  // The key may be used again: nothing of this project may stick to it.
  for (const t of all) {
    if (t.labels["dadanx.project"] === p.key) await relabel(t.address, "dadanx.project=", "dadanx.past=forgotten project");
    else if (t.labels["dadanx.past"] === p.key) await relabel(t.address, "dadanx.past=forgotten project");
  }
  delete c.projects[p.key];
  save(c);
  log({ type: "forgot", key: p.key });
  return `Forgot ${p.name}. Its files in ${where(p)} are untouched.`;
}));

function options(args, names) {
  const out = { rest: [] };
  for (let i = 0; i < args.length; i++) {
    const name = names.find((n) => args[i] === `--${n}` || args[i].startsWith(`--${n}=`));
    if (name) out[name] = args[i].includes("=") ? args[i].slice(name.length + 3) : args[++i] ?? refuse(`--${name} needs a value.`);
    else if (args[i].startsWith("--") && args[i] !== "--new") refuse(`Unknown option ${args[i]}`);
    else out.rest.push(args[i]);
  }
  return out;
}

const USAGE = `dadanx projects | find <words> | add <location> [--name N] [--alias A] | alias <project> <alias> | forget <project>
dadanx status [project] | send <project> [--new] < brief | reply <project> < text
dadanx report --status ${STATUSES.join("|")} [--task ID] [--milestone M] [--next N] < text   (project agents)
dadanx on | off | summary | limits`;

// Project agents only report. Handing out work and changing the list are Dadanx's and the user's.
async function notAnAgent(command) {
  const id = process.env.HC_TERMINAL_ID;
  if (!id) return;
  const me = await details(id) ?? refuse("herdr-core did not answer, so it is unclear who is asking. Nothing was done.");
  if (isProject(me) || wasProject(me)) refuse(`A project agent can't use dadanx ${command}. Tell Dadanx what is needed: dadanx report --status question`);
}

async function main([command, ...args]) {
  if (["send", "reply", "add", "alias", "forget", "on", "off"].includes(command)) await notAnAgent(command);
  const one = () => args.filter((a) => a !== "--new").join(" ") || refuse(USAGE);
  switch (command) {
    case "projects": return Object.entries(config().projects).map(([key, p]) => line({ key, ...p })).join("\n") || "None remembered yet. Use dadanx find or dadanx add.";
    case "find": return findCommand(args.join(" "));
    case "add": return forConfig(async () => {
      const o = options(args, ["name", "alias"]);
      const c = config();
      const p = await add(c, o.rest.join(" "), o);
      save(c);
      return `${p.updated ? "Updated" : "Remembered"}:\n${line(p)}`;
    });
    case "alias": return forConfig(() => {
      const c = config();
      const p = resolve(c.projects, args[0]);
      addAlias(c, p.key, args.slice(1).join(" "));
      save(c);
      return line({ key: p.key, ...c.projects[p.key] });
    });
    case "forget": return forget(one());
    case "status": return status(args.join(" "));
    case "send": return send(one(), args.includes("--new"));
    case "reply": return reply(one());
    case "report": return report(options(args, ["status", "milestone", "next", "task"]));
    case "on": return turning(on);
    case "off": return turning(off);
    case "summary": return JSON.stringify(await collect());
    case "limits": return JSON.stringify(limits());
    case "stop-check": return stopCheck();
    case "wsl-agent": return wslAgent(args);
    default: return refuse(USAGE);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const text = await main(process.argv.slice(2));
    if (text !== undefined) console.log(text);
  } catch (e) {
    console.error(e instanceof Refusal ? e.message : `dadanx failed: ${e.stack ?? e}`);
    process.exitCode = 1;
  }
}
