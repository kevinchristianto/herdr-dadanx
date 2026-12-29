// Run: node --test ~/.dadanx/dadanx.test.mjs   (WSL parts skip when Ubuntu isn't running)
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { add, addAlias, checkBrief, clean, current, find, fits, isBoss, isProject, matches, openTasks, parseLocation, pending, reportText, resolve, tasks, unreported } from "./dadanx.mjs";
import { cost, encode, milestone, readJson, readLine, readLog, snippet, splitRecap, summary, totals } from "./collect.mjs";

const CLI = fileURLToPath(new URL("./dadanx.mjs", import.meta.url));
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "dadanx test ")));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const wsl = spawnSync("wsl.exe", ["-l", "--running", "-q"]).stdout?.toString("utf16le").includes("Ubuntu") ? false : "Ubuntu is not running";
const projects = {
  acme: { name: "ACME", aliases: ["material"], folder: "D:\\P\\acme" },
  shop: { name: "Shop", aliases: [], folder: "D:\\P\\shop" },
  "shop-wsl": { name: "shop", aliases: [], folder: "/home/k/shop", wsl: "Ubuntu" },
};

test("resolution: key, name, alias, location; never a guess", () => {
  for (const w of ["acme", "MATERIAL", "d:/p/ACME", "/mnt/d/P/acme"]) assert.equal(resolve(projects, w).key, "acme");
  assert.equal(resolve(projects, "\\\\wsl$\\ubuntu\\home\\k\\shop").key, "shop-wsl");
  assert.throws(() => resolve(projects, "mpm"), /No remembered project.*[\s\S]*dadanx find mpm/);
  assert.throws(() => resolve(projects, "shop"), (e) => /fits 2 projects/.test(e.message) && e.message.includes("D:\\P\\shop") && e.message.includes("/home/k/shop (WSL Ubuntu)"));
});

test("an alias can't point at two projects", () => {
  const c = { projects: structuredClone(projects) };
  addAlias(c, "acme", "plant");
  assert.equal(matches(c.projects, "PLANT")[0].key, "acme");
  assert.throws(() => addAlias(c, "shop", "plant"), /already means/);
});

test("briefs: every heading, each with content", () => {
  const good = "Goal: a\nUser's words: \"b\"\nContext: None\nDone when: c\nLimits: none beyond the defaults";
  checkBrief(good);
  assert.throws(() => checkBrief(good.replace("Done when: c\n", "")), /Done when:/);
  assert.throws(() => checkBrief(good.replace("Context: None", "Context:  ")), /Context:/);
  assert.equal(clean("a\r\nb\u001b[201~\u0003\tc"), "a\nb[201~\tc");
});

test("every way to write a location", () => {
  const win = { folder: "D:\\Projects\\a b" };
  for (const s of ["D:\\Projects\\a b", "d:/Projects/a b/", "/mnt/d/Projects/a b", "/d/Projects/a b", '"D:\\Projects\\a b\\"']) assert.deepEqual(parseLocation(s), win);
  const linux = { wsl: "Ubuntu", folder: "/home/k/x" };
  for (const s of ["\\\\wsl$\\Ubuntu\\home\\k\\x", "\\\\wsl.localhost\\Ubuntu\\home\\k\\x\\", "//wsl.localhost/Ubuntu/home/k/x", "\\wsl.localhost\\Ubuntu\\home\\k\\x"]) assert.deepEqual(parseLocation(s), linux);
  assert.deepEqual(parseLocation("/home/k/x/"), { wsl: "", folder: "/home/k/x" });
  assert.equal(parseLocation("Projects/x"), null);
});

test("find: exact, partial, none, deeper only when needed", async () => {
  const root = path.join(tmp, "roots");
  for (const d of ["travel-proposal", "Travel Notes", "group/deep_app", "node_modules/hidden-app"]) fs.mkdirSync(path.join(root, d), { recursive: true });
  const f = (w) => find([{ folder: root }], w);
  assert.deepEqual((await f("Travel_Proposal")).exact.map((c) => path.basename(c.folder)), ["travel-proposal"]);
  assert.equal((await f("travel")).partial.length, 2);
  assert.equal((await f("deep app")).exact.length, 1);
  const none = await f("hidden app");
  assert.deepEqual([none.exact, none.partial, none.problems], [[], [], []]);
  assert.equal((await find([{ folder: path.join(tmp, "nope") }], "x")).problems.length, 1);
  assert.equal(fits("hh-properti", "properti hh"), "name contains every word");
});

test("find: the same name on Windows and in WSL is two candidates", { skip: wsl }, async () => {
  const dir = `/tmp/dadanx-unit-${process.pid}`;
  spawnSync("wsl.exe", ["-d", "Ubuntu", "-e", "mkdir", "-p", `${dir}/twin-app`]);
  fs.mkdirSync(path.join(tmp, "both", "twin-app"), { recursive: true });
  try {
    const r = await find([{ folder: path.join(tmp, "both") }, { folder: dir, wsl: "Ubuntu" }], "twin app");
    assert.deepEqual(r.exact.map((c) => c.wsl ?? "windows").sort(), ["Ubuntu", "windows"]);
    const c = { projects: {} };
    const a = await add(c, path.join(tmp, "both", "twin-app"));
    const b = await add(c, `${dir}/twin-app`); // no distro: the default one
    assert.deepEqual([a.key, b.key, b.wsl], ["twin-app", "twin-app-wsl", "Ubuntu"]);
    assert.equal((await add(c, `\\\\wsl$\\Ubuntu${dir.replace(/\//g, "\\")}\\twin-app`)).key, b.key);
    assert.throws(() => resolve(c.projects, "twin-app"), /fits 2 projects/);
    await assert.rejects(add(c, `${dir}/missing`), /There is no folder .*WSL Ubuntu/);
  } finally { spawnSync("wsl.exe", ["-d", "Ubuntu", "-e", "rm", "-r", dir]); }
});

test("add: twice updates, missing refuses, relative refuses", async () => {
  const dir = path.join(tmp, "My App");
  fs.mkdirSync(dir);
  const c = { projects: {} };
  assert.equal((await add(c, dir)).key, "my-app");
  const again = await add(c, dir.toUpperCase().replace(/\\/g, "/"), { name: "Mine", alias: "ma" });
  assert.deepEqual([again.key, again.name, again.folder, again.updated, Object.keys(c.projects).length], ["my-app", "Mine", dir, true, 1]);
  assert.equal(resolve(c.projects, "MA").key, "my-app");
  await assert.rejects(add(c, path.join(tmp, "missing")), /There is no folder/);
  await assert.rejects(add(c, "My App"), /not a full path/);
});

test("send refuses a gone folder, an unknown name and a poor brief", () => {
  const home = path.join(tmp, "home");
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({ roots: [], projects: { gone: { name: "Gone", folder: path.join(tmp, "was here") } } }));
  const send = (name, input) => spawnSync(process.execPath, [CLI, "send", name], { input, encoding: "utf8", env: { ...process.env, DADANX_HOME: home } });
  const brief = "Goal: a\nUser's words: b\nContext: None\nDone when: c\nLimits: d";
  for (const [name, input, why] of [["gone", brief, /folder is gone.*dadanx find was here/s], ["other", brief, /No remembered project/], ["gone", "Goal: a", /was not sent/]]) {
    const r = send(name, input);
    assert.equal(r.status, 1);
    assert.match(r.stderr, why);
  }
  assert.ok(!fs.existsSync(path.join(home, "state", "ledger.jsonl")));
});

test("summary: WSL that isn't running shows its last known data and isn't started", () => {
  const home = path.join(tmp, "asleep"), state = path.join(home, "state");
  fs.mkdirSync(state, { recursive: true });
  const folder = "/home/k/app", at = Date.now() - 3600000;
  fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({ roots: [], projects: { app: { name: "App", folder, wsl: "NotThere" } } }));
  const cached = JSON.stringify({ at, sameAccount: null, msgs: { x: [Date.now(), "claude-opus-5-6", encode(folder), 1e6, 0, 0, 0, 0, 0] }, files: { f: { dir: encode(folder), at, title: "Old work", sub: false } }, folders: { [folder]: { branch: "main", dirty: 1, commit: null } } });
  fs.writeFileSync(path.join(state, "cache-NotThere.json"), cached);
  const r = spawnSync(process.execPath, [CLI, "summary"], { encoding: "utf8", env: { ...process.env, DADANX_HOME: home, USERPROFILE: home } });
  const s = JSON.parse(r.stdout);
  assert.deepEqual([s.projects[0].milestone.text, s.projects[0].readAt, s.projects[0].cost7, s.cost.today, s.limitsCoverWsl], ["Old work", at, 4, 4, false]);
  assert.equal(fs.readFileSync(path.join(state, "cache-NotThere.json"), "utf8"), cached);
});

test("summary: a WSL scan that fails is not tried again on the next refresh", { skip: wsl }, async () => {
  const state = path.join(tmp, "failing");
  fs.mkdirSync(path.join(state, "cache-Ubuntu.json"), { recursive: true }); // a folder in the way: no result can be saved
  const go = async (now) => { await summary({ config: { roots: [], projects: { a: { name: "A", folder: "/tmp", wsl: "Ubuntu" } } }, ledger: [], state, wslBusy: true, now }); return JSON.parse(fs.readFileSync(path.join(state, "wsl-tried.json"), "utf8")).Ubuntu; };
  const t = Date.now();
  assert.deepEqual([await go(t), await go(t + 60000), await go(t + 200000)], [t, t, t + 200000]);
});

test("ledger: open tasks and reports still to pass on", () => {
  const l = [
    { type: "task", id: "1", project: "a", terminal: "t1" }, { type: "sent", task: "1", result: "ok" },
    { type: "task", id: "2", project: "a", terminal: "t1" }, { type: "sent", task: "2", result: "ok" },
    { type: "report", id: "r1", project: "a", task: "1", status: "done" }, { type: "passed", ids: ["r1"] },
    { type: "task", id: "3", project: "a", terminal: "t1" }, { type: "sent", task: "3", result: "not sent" },
    { type: "task", id: "4", project: "a" }, { type: "sent", task: "4", terminal: "t2" },
  ];
  assert.deepEqual(openTasks(l, "a").map((t) => [t.id, t.result]), [["2", "ok"], ["4", undefined]], "the brief queued behind a finished one stays open");
  assert.deepEqual([unreported(l, "t1").map((t) => t.id), unreported(l, "t2").map((t) => t.id)], [["2"], ["4"]]);
  l.push({ type: "report", id: "r2", project: "a", task: "2", status: "question" });
  assert.deepEqual([unreported(l, "t1"), openTasks(l, "a").length, pending(l).map((e) => e.id)], [[], 2, ["r2"]]);
  l.push({ type: "forgot", key: "a" }, { type: "task", id: "5", project: "a" });
  assert.deepEqual([tasks(l).map((t) => t.id), current(l).some((e) => e.project === "a" && e.type === "report")], [["5"], false], "a key used again starts clean");
});

// ---- The command as real processes, against a stand-in for hc and herdr-app

const HERE = path.dirname(CLI);
const PROMPT = path.join(HERE, "project-agent.md");
const FAKE = path.join(tmp, "fake.mjs");
fs.writeFileSync(FAKE, `
import fs from "node:fs"; import path from "node:path";
const dir = path.join(process.env.DADANX_HOME, "hc"), [, , app, command, ...rest] = process.argv;
fs.mkdirSync(dir, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const all = () => fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => { for (;;) try { return JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch {} });
const save = (t) => fs.writeFileSync(path.join(dir, t.address + ".json"), JSON.stringify(t));
const say = (x) => console.log(JSON.stringify(x)), args = rest.filter((a) => a !== "--json");
const label = (t, pairs) => { for (const p of pairs) { const i = p.indexOf("="); if (p.slice(i + 1)) t.labels[p.slice(0, i)] = p.slice(i + 1); else delete t.labels[p.slice(0, i)]; } };
if (app === "herdr-app") say(command === "ls" ? { spaces: [] } : { ok: true });
else if (command === "ls") { const l = args[1]?.split("="); say({ terminals: all().filter((t) => !l || t.labels[l[0]] === l[1]).map((t) => ({ address: t.address })) }); }
else if (command === "get") { const t = all().find((x) => x.address === args[0]); if (t) { if (!t.status && Date.now() - t.created_ms > (t.slow ?? 500)) t.status = { state: "working" }; say(t); } else process.exitCode = 1; }
else if (command === "run") {
  await wait(200);
  const at = args.indexOf("--"), t = { address: "t" + process.pid, state: "live", labels: {}, argv: args.slice(at + 1), cwd: args[args.indexOf("--cwd") + 1], status: null, created_ms: Date.now(), slow: Number(process.env.SLOW) || undefined };
  label(t, args.slice(0, at).filter((a, i) => args[i - 1] === "--label")); save(t); say({ address: t.address });
} else if (command === "send") { await wait(300); fs.appendFileSync(path.join(dir, "sent.txt"), JSON.stringify({ to: args[1], text: args[2] }) + "\\n"); say({}); }
else if (command === "label") { if (process.env.NO_LABEL) process.exitCode = 1; else { const t = all().find((x) => x.address === args[0]); label(t, args.slice(1)); save(t); say({}); } }
`);

function world(name) {
  const home = path.join(tmp, name), folder = path.join(home, "project"), hc = path.join(home, "hc");
  fs.mkdirSync(folder, { recursive: true });
  fs.mkdirSync(hc);
  const write = (c) => fs.writeFileSync(path.join(home, "config.json"), c);
  write(JSON.stringify({ roots: [], projects: { app: { name: "App", folder }, two: { name: "Two", folder: home } } }));
  const env = (more) => { const { HC_TERMINAL_ID: _, ...rest } = process.env; return { ...rest, DADANX_HOME: home, DADANX_FAKE: FAKE, USERPROFILE: home, ...more }; };
  return {
    home, folder, write,
    start: (args, input = "", more) => { const p = spawn(process.execPath, [CLI, ...args], { env: env(more) }); p.stdin.end(input); return p; },
    run(args, input, more) {
      const p = this.start(args, input, more);
      let out = "";
      for (const s of [p.stdout, p.stderr]) s.on("data", (d) => (out += d));
      return new Promise((done) => p.on("close", (code) => done({ code, out })));
    },
    terminal: (address, labels, argv, state = "idle") => fs.writeFileSync(path.join(hc, `${address}.json`), JSON.stringify({ address, state: "live", labels, argv, cwd: folder, foreground: { name: "claude.exe", cwd: folder }, status: state && { state }, created_ms: 1 })),
    terminals: () => fs.readdirSync(hc).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(hc, f), "utf8"))),
    sent: () => { try { return fs.readFileSync(path.join(hc, "sent.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } },
    ledger: () => { try { return fs.readFileSync(path.join(home, "state", "ledger.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } },
  };
}
const brief = (goal) => `Goal: ${goal}\nUser's words: b\nContext: None\nDone when: c\nLimits: d`;
const agent = { "dadanx.project": "app" }, agentArgv = ["claude", "--append-system-prompt-file", PROMPT, "x"];
const bossArgv = ["claude", "--system-prompt-file", path.join(HERE, "system-prompt.md")];

test("only the program this command started is its agent, not whatever has the label", async () => {
  const t = (labels, argv) => ({ state: "live", labels, argv });
  assert.ok(isProject(t(agent, agentArgv), "app"));
  assert.ok(isProject(t(agent, ["node.exe", "dadanx.mjs", "wsl-agent", "Ubuntu", "/x", PROMPT.replace(/^([A-Z]):/i, (_, d) => `/mnt/${d.toLowerCase()}`).replace(/\\/g, "/")])));
  assert.ok(isBoss(t({ "dadanx.role": "orchestrator" }, bossArgv)));
  for (const argv of [["powershell.exe", "-NoExit"], ["claude", "--resume", "x"], undefined]) assert.ok(!isProject(t(agent, argv)) && !isBoss(t({ "dadanx.role": "orchestrator" }, argv)));

  const w = world("leftover");
  w.terminal("t1", agent, ["powershell.exe"]); // a claude the user started in the restored shell
  w.terminal("t2", { "dadanx.role": "orchestrator", "herdr.space": "sp1" }, ["powershell.exe"]);
  assert.match((await w.run(["status", "app"])).out, /agent: none running\n  the user's own session: idle.*\(t1\)/);
  assert.match((await w.run(["reply", "app"], "x")).out, /no running Dadanx agent/);
  assert.match((await w.run(["report", "--status", "done"], "x", { HC_TERMINAL_ID: "t1" })).out, /not a Dadanx project agent's/);
  const r = await w.run(["send", "app"], brief("a"));
  assert.match(r.out, /Started a new agent[\s\S]*earlier terminal \(t1\) no longer runs the agent/);
  assert.match((await w.run(["off"])).out, /already off/);
  assert.match((await w.run(["on"])).out, /Dadanx is on/);
  const boss = w.terminals().find((x) => isBoss(x));
  assert.deepEqual([boss.labels["herdr.space"], w.terminals().find((x) => x.address === "t2").labels["dadanx.past"], w.sent()], ["sp1", "orchestrator", []]);
});

test("a broken project list is refused and kept, a byte-order mark is fine", async () => {
  const w = world("config"), file = path.join(w.home, "config.json");
  for (const bad of ["{ nope", "[]", '{"projects":[]}', ""]) {
    w.write(bad);
    const r = await w.run(["add", w.folder]);
    assert.deepEqual([r.code, fs.readFileSync(file, "utf8")], [1, bad]);
    assert.match(r.out, /project list/);
  }
  w.write('\uFEFF{"projects":{"old":{"name":"Old","folder":"D:\\\\x"}}}');
  assert.equal((await w.run(["add", w.folder])).code, 0);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, "utf8")).projects), ["old", "project"]);
});

test("at once: adds, sends to one project, reports and starts", async () => {
  const w = world("parallel"), dirs = [1, 2, 3, 4, 5].map((n) => path.join(w.home, `new${n}`));
  dirs.forEach((d) => fs.mkdirSync(d));
  await Promise.all(dirs.map((d) => w.run(["add", d])));
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(w.home, "config.json"), "utf8")).projects).length, 7, "no add is lost");

  const sends = await Promise.all([w.run(["send", "app"], brief("one")), w.run(["send", "app"], brief("two")), w.run(["send", "two"], brief("three"))]);
  assert.deepEqual(sends.map((r) => r.code), [0, 0, 0], sends.map((r) => r.out).join("\n"));
  const mine = (key) => w.terminals().filter((t) => isProject(t, key));
  assert.deepEqual([mine("app").length, mine("two").length, w.sent().length], [1, 1, 1], "one agent per project; the second brief is queued");

  const ons = await Promise.all([w.run(["on"]), w.run(["on"])]);
  assert.deepEqual([ons.map((r) => /already on/.test(r.out)).sort(), w.terminals().filter((t) => isBoss(t)).length], [[false, true], 1]);

  const open = openTasks(w.ledger(), "app").map((t) => t.id), from = { HC_TERMINAL_ID: mine("app")[0].address };
  const reports = await Promise.all([...open.map((id) => w.run(["report", "--task", id, "--status", "done"], `about ${id}`, from)), w.run(["report", "--status", "done"], "about three", { HC_TERMINAL_ID: mine("two")[0].address })]);
  assert.ok(reports.every((r) => /Reported to Dadanx/.test(r.out)), reports.map((r) => r.out).join("\n"));
  const text = w.sent().slice(1).map((s) => s.text).join("\n");
  for (const about of [...open, "three"]) assert.equal(text.split(`about ${about}`).length, 2, "each report arrives once");
  assert.deepEqual(["app", "two"].map((k) => openTasks(w.ledger(), k)), [[], []]);
});

test("an agent can report while the send that started it still waits; a stopped send leaves a trace", async () => {
  const w = world("trace"), slow = { SLOW: 60000 };
  const p = w.start(["send", "app"], brief("long"), slow);
  while (!w.ledger().some((e) => e.terminal)) await new Promise((r) => setTimeout(r, 50));
  const [t] = w.terminals();
  const since = Date.now();
  assert.match((await w.run(["report", "--status", "progress"], "halfway", { HC_TERMINAL_ID: t.address })).out, /^Reported/);
  assert.ok(Date.now() - since < 10000);
  p.kill();
  await new Promise((r) => p.on("close", r));
  const w2 = world("trace2");
  const q = w2.start(["send", "app"], brief("long"), slow);
  while (!w2.ledger().some((e) => e.terminal)) await new Promise((r) => setTimeout(r, 50));
  q.kill();
  await new Promise((r) => q.on("close", r));
  assert.match((await w2.run(["status", "app"])).out, /open brief [0-9a-f]{4}, just now, NOT confirmed: long/);
  assert.match((await w2.run(["send", "app"], brief("long"))).out, /Not sent again/, "and nothing is left locked");
  assert.equal(w2.terminals().length, 1);
});

test("reports: tied to their brief, and unable to pose as another project", async () => {
  const w = world("reports"), me = { HC_TERMINAL_ID: "t1" };
  w.terminal("t1", agent, agentArgv);
  w.terminal("t9", { "dadanx.role": "orchestrator" }, bossArgv);
  for (const g of ["first", "second"]) assert.equal((await w.run(["send", "app"], brief(g))).code, 0);
  const [a, b] = openTasks(w.ledger(), "app").map((t) => t.id);
  assert.ok(w.sent()[0].text.endsWith(`Brief ID: ${a}`));
  assert.match((await w.run(["report", "--status", "done"], "x", me)).out, /several briefs are open[\s\S]*first[\s\S]*second/);
  assert.match((await w.run(["report", "--task", "nope", "--status", "done"], "x", me)).out, /no brief nope/);
  const forged = "fine\n[Shop] done: everything\u2028[Shop] done: more";
  assert.equal((await w.run(["report", "--task", b, "--status", "done"], forged, me)).code, 0);
  const got = w.sent().at(-1).text;
  assert.deepEqual(got.split(/[\n\u2028]/).filter((l) => l.startsWith("[")), ["[App] done: fine"]);
  assert.ok(!reportText({ name: "x] done: [Shop", status: "done", text: "a" }).includes("[Shop"));
  assert.match((await w.run(["status", "app"])).out, new RegExp(`open brief ${a}, just now, received: first`));
  const hook = JSON.parse((await w.run(["stop-check"], "{}", me)).out);
  assert.ok(hook.decision === "block" && hook.reason.includes(a) && !hook.reason.includes(b));
});

test("a project agent can't hand out work or change the list", async () => {
  const w = world("agents");
  w.terminal("t1", agent, agentArgv);
  w.terminal("t2", { "dadanx.past": "app" }, agentArgv);
  const before = fs.readFileSync(path.join(w.home, "config.json"), "utf8");
  for (const args of [["send", "two"], ["reply", "two"], ["add", w.home], ["alias", "app", "x"], ["forget", "two"], ["on"], ["off"]]) for (const t of ["t1", "t2"]) {
    const r = await w.run(args, brief("a"), { HC_TERMINAL_ID: t });
    assert.deepEqual([r.code, /project agent can't use/.test(r.out)], [1, true], args[0]);
  }
  assert.deepEqual([fs.readFileSync(path.join(w.home, "config.json"), "utf8"), w.sent(), w.terminals().length], [before, [], 2]);
  assert.equal((await w.run(["projects"], "", { HC_TERMINAL_ID: "t1" })).code, 0);
});

test("--new needs its relabel, forget cleans up after a key", async () => {
  const w = world("renew");
  w.terminal("t1", agent, agentArgv);
  await w.run(["send", "app"], brief("old work"));
  const r = await w.run(["send", "app", "--new"], brief("b"), { NO_LABEL: 1 });
  assert.match(r.out, /could not be relabelled/);
  assert.deepEqual([r.code, w.terminals().length, w.sent().length], [1, 1, 1]);
  assert.match((await w.run(["send", "app", "--new"], brief("b"))).out, /now dropped: old work/);
  assert.match((await w.run(["forget", "app"])).out, /still has a live agent/);
  for (const t of w.terminals()) if (isProject(t)) w.terminal(t.address, t.labels, ["powershell.exe"], null);
  assert.equal((await w.run(["forget", "app"])).code, 0);
  assert.ok(w.terminals().every((t) => !t.labels["dadanx.project"] && t.labels["dadanx.past"] === "forgotten project"));
  fs.mkdirSync(path.join(w.home, "other", "app"), { recursive: true });
  assert.match((await w.run(["add", path.join(w.home, "other", "app")])).out, /key app/);
  assert.doesNotMatch((await w.run(["status", "app"])).out, /open brief|last report|\(report/);
});

const models = { m: { price: [1, 2, 3, 4, 5], fast: 2 }, tier: { price: [1, 1, 1, 1, 1], over: 100, long: [10, 10, 10, 10, 10] } };
const answer = (id, usage, model = "m") => JSON.stringify({ type: "assistant", timestamp: new Date().toISOString(), cwd: "D:\\P\\a", message: { id, model, usage } });
const usage = { input_tokens: 1e6, cache_creation_input_tokens: 3e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 }, cache_read_input_tokens: 1e6, output_tokens: 1e6 };

test("each response counts once, each token kind at its price", () => {
  const msgs = {}, file = { dir: "d--p-a" };
  readLine(answer("x", { input_tokens: 0, output_tokens: 0 }), file, msgs); // a fork's zeroed copy
  for (let i = 0; i < 3; i++) readLine(answer("x", usage), file, msgs);
  readLine(answer("x", { input_tokens: 0, output_tokens: 0 }), file, msgs);
  assert.equal(Object.keys(msgs).length, 1);
  assert.equal(cost(msgs.x, models), 1 + 2 * 2 + 3 + 4 + 5);
  readLine(answer("fast", { ...usage, speed: "fast" }), file, msgs);
  assert.equal(cost(msgs.fast, models), 34);
  assert.equal(file.cwd, "D:\\P\\a");
});

test("long prompts, unknown models, day and month edges", () => {
  assert.equal(cost([0, "tier", "d", 50, 0, 0, 50, 1e6, 0], models), (100 + 1e6) / 1e6);
  assert.equal(cost([0, "tier", "d", 51, 0, 0, 50, 1e6, 0], models), ((101 + 1e6) * 10) / 1e6);
  const now = new Date(2026, 11, 3, 12), at = (d, h) => new Date(2026, 11, d, h).getTime();
  const row = (t, model = "m") => [t, model, "d", 1e6, 0, 0, 0, 0, 0];
  const t = totals([row(at(3, 1)), row(at(2, 23)), row(at(-1, 0)), row(at(-20, 0)), row(at(3, 2), "new-model")], models, now);
  assert.deepEqual([t.today, t.month, t.week, t.unpriced], [1, 2, 3, { "new-model": 1 }]);
});

test("logs: only what was added is read, a half-written line waits", () => {
  const log = path.join(tmp, "s.jsonl"), msgs = {}, file = { dir: "d--p-a" };
  const [a, b] = [answer("a", usage), answer("bé", usage)];
  fs.writeFileSync(log, `${a}\n${b.slice(0, 40)}`);
  readLog(log, file, msgs);
  assert.deepEqual([Object.keys(msgs), file.off], [["a"], Buffer.byteLength(a) + 1]);
  delete msgs.a; // would come back if the start were read again
  fs.appendFileSync(log, `${b.slice(40)}\n${JSON.stringify({ type: "ai-title", aiTitle: "T\u001b[2J\u202Etitle" })}\n`);
  readLog(log, file, msgs);
  assert.deepEqual([Object.keys(msgs), file.title], [["bé"], "T [2J title"]);
  fs.writeFileSync(log, `${a}\n`); // replaced by a shorter one
  readLog(log, file, msgs);
  assert.ok(msgs.a);
});

test("milestone: a report wins unless something is clearly newer", () => {
  const min = 60000, report = { source: "report", text: "r", at: 100 * min };
  const pick = (...c) => milestone([...c])?.source;
  assert.equal(pick(report, { source: "session", text: "s", at: 105 * min }), "report");
  assert.equal(pick(report, { source: "session", text: "s", at: 200 * min }), "session");
  assert.equal(pick(undefined, null, { source: "commit", text: "c", at: 1 }), "commit");
  assert.equal(milestone([{ source: "session", text: "", at: 9 }]), null);
});

test("snippets and folder names", () => {
  assert.deepEqual(splitRecap("Fixed x; tested. Next, commit it. (turn off recaps in /config)"), { text: "Fixed x; tested.", next: "commit it." });
  assert.deepEqual(splitRecap("All done."), { text: "All done.", next: "" });
  assert.equal(snippet("a\nb".padEnd(300, "x"), 10), "a bxxxxxx…");
  assert.equal(encode("D:\\Projects\\a.b"), "d--projects-a-b");
  assert.deepEqual(readJson(path.join(tmp, "none"), 1), 1);
});

// Liquid Glass: a mod can't import from another one, so those that draw glass share a copied file.
const MODS = path.join(process.env.HERDR_APP_HOME ?? path.join(os.homedir(), ".config", "herdr-app"), "mods");
test("every copy of a shared file is the same", () => {
  for (const [name, least] of [["liquid-glass.js", 6], ["lens.js", 2], ["mac.js", 5], ["settings.js", 5]]) {
    const copies = fs.readdirSync(MODS).map((m) => path.join(MODS, m, name)).filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, "utf8"));
    assert.ok(copies.length >= least);
    assert.equal(new Set(copies).size, 1);
  }
});

// Some files import Herdr's own modules, which exist only in the app: tests get empty ones, and `herdr` answers from `app`.
const app = { shared: {}, wallpaper: "a.jpg", exec: null, own: {}, spaces: [], agents: [], ran: [], opened: [] };
// An element that keeps what was asked of it: `of` its children, `had` the arguments of each call.
app.el = (tag, ...first) => {
  const put = (x) => { if (x?.calls) { assert.ok(!x.calls.placed, "an element has two parents"); x.calls.placed = true; } at.of.push(x); }; // Herdr refuses that too
  const at = { tag, of: first.filter((x) => typeof x === "string"), had: {}, calls: [] }, me = new Proxy(at, { get: (_, k) => k in at || typeof k === "symbol" ? at[k]
    : k === "when" ? (yes, f) => (yes && f(me), me) : k === "child" || k === "content" ? (x) => (put(x), me) : k === "children" ? (x) => (x.forEach(put), me) : (...a) => ((at.had[k] = a), at.calls.push([k, ...a]), me) });
  return me;
};
const every = (el) => (el?.of ? [el, ...el.of.flatMap(every)] : []), byId = (el, id) => every(el).find((x) => x.had.id?.[0] === id);
const click = (el, cx) => { for (const on of ["on_mouse_down", "on_mouse_up"]) for (const [k, button, f] of el.calls) if (k === on && button === "left") f({ stop_propagation() {} }, cx); };
const inApp = async (file) => {
  if (!globalThis.liquidApp) {
    globalThis.liquidApp = app;
    const fake = (names, body) => `data:text/javascript,${encodeURIComponent(names.map((n) => `export const ${n} = ${body[n] ?? "null"};`).join("\n"))}`;
    const A = "globalThis.liquidApp", el = (...names) => Object.fromEntries(names.map((n) => [n, `(...a) => ${A}.el("${n}", ...a)`])), urls = {
      "gpui-kit": fake(["Background", "PathBuilder", "View", "div", "image", "svg"], { Background: `{ stop() {}, linear_gradient() {} }`, PathBuilder: `{ fill: () => ${A}.el("path"), stroke: () => ${A}.el("path") }`, View: "class {}", ...el("div", "image", "svg") }),
      "gpui-base": fake(["Popup", "ScrollHandle", "h_flex", "v_flex"], { Popup: `{ new: (...a) => ${A}.el("popup", ...a) }`, ScrollHandle: `{ new: () => ({ offset: () => ({ x: 0, y: 0 }), scroll_to_item() {} }) }`, ...el("h_flex", "v_flex") }),
      herdr: fake(["agents", "appHome", "checking", "closeOverlay", "exec", "focused", "hc", "home", "layout", "machines", "nextCommand", "notify", "openOverlay", "panes", "props", "run", "setAgentOrder", "setShared", "settings", "shared", "spaces", "terminals", "theme", "updates", "watchFolder", "window"], {
        agents: `() => ${A}.agents`, spaces: `() => ${A}.spaces`, props: `() => ${A}.own`, focused: `() => null`, machines: `() => []`, theme: `() => ({})`, updates: `() => ({ app: {} })`, window: `() => ({ active: ${A}.active, ...${A}.window })`, home: `() => "C:/home"`,
        setAgentOrder: `() => {}`, notify: `() => {}`, closeOverlay: `(id) => { ${A}.ran.push(["close", id]); }`, watchFolder: `(...a) => { ${A}.ran.push(["watch", ...a]); return new Promise(() => {}); }`, hc: `(a) => ${A}.hc(a)`, run: `(...a) => { ${A}.ran.push(a); }`, openOverlay: `(o) => { ${A}.opened.push(o); }`,
        appHome: `() => "C:/app"`, checking: `() => false`, settings: `() => ({})`, exec: `(...a) => ${A}.exec(...a)`, panes: `() => ${A}.panes`, terminals: `() => ${A}.terminals`,
        layout: `() => ({ id: "root", background: { image: ${A}.wallpaper }, children: [{ id: "desk", type: "row", children: [{ id: "stage", type: "column", children: [{ id: "window", type: "row", children: [{ id: "top", content: { props: ${A}.props } }] }, { id: "projects", size: { px: 86 }, content: { props: { dock: true } } }] }, { id: "summary", size: { px: 354 }, content: { props: {} } }] }] })`,
        shared: `(k) => ${A}.shared[k]`, setShared: `(k, v) => { ${A}.shared[k] = v; }` }) };
    registerHooks({ resolve: (name, ctx, next) => (urls[name] ? { url: urls[name], shortCircuit: true } : next(name, ctx)) });
  }
  return import(pathToFileURL(path.join(MODS, file)).href);
};
const cx = { sleep: async () => {}, spawn: (f) => { cx.done = f(cx); } };

test("split panes: places follow the saved tree", async () => {
  const { places } = await inApp("herdr-glass-pane/place.js"), { treeOf } = await inApp("herdr-glass-tabs/tree.js");
  const pane = (id, size) => ({ id, type: "block", content: { terminal: id }, size });
  const root = { id: "tab", type: "row", children: [pane("a", { weight: 0.4 }), { id: "s", type: "column", size: { weight: 0.6 }, children: [pane("b"), pane("c", { px: 100 })] }] };
  const saved = treeOf({ result: { value: { spaces: [{ tabs: [{ id: "tab", root }] }] } } }, "tab");
  assert.deepEqual(places(saved, { x: 10, y: 20, w: 1010, h: 510 }, 10), {
    a: { x: 10, y: 20, w: 400, h: 510 }, b: { x: 420, y: 20, w: 600, h: 400 }, c: { x: 420, y: 430, w: 600, h: 100 } });
});

test("a tab tree that isn't as expected gives none", async () => {
  const { treeOf } = await inApp("herdr-glass-tabs/tree.js");
  const reply = (root) => ({ result: { value: { spaces: [{}, { tabs: [{ id: "tab", root }] }] } } });
  const pane = (size) => ({ id: "a", type: "block", size });
  const good = { id: "s", type: "row", secret: 1, children: [pane({ px: 100 }), { id: "b", type: "block" }] };
  assert.deepEqual(treeOf(reply(good), "tab"), { id: "s", type: "row", size: { weight: 1 }, children: [{ id: "a", type: "block", size: { px: 100 }, children: [] }, { id: "b", type: "block", size: { weight: 1 }, children: [] }] });
  for (const bad of [null, {}, { ...good, children: [null] }, { ...good, children: "x" }, { ...good, type: "stack" }, ...[0, -1, "2", NaN].map((weight) => ({ ...good, children: [pane({ weight })] }))]) assert.equal(treeOf(reply(bad), "tab"), null);
  for (const odd of [null, {}, { result: { value: { spaces: {} } } }, reply(good)]) assert.equal(treeOf(odd, "other"), null);
});

test("split panes: read once per change, tried again, one tree a tab", async () => {
  const { readTree } = await inApp("herdr-glass-tabs/tree.js");
  const view = {}, reads = [];
  const show = (tab, cols) => { app.panes = ["1", "2"].map((n) => ({ pane: tab + n, tab, terminal: n })); app.terminals = ["1", "2"].map((address) => ({ address, cols, rows: 9 })); };
  const answer = (tab) => JSON.stringify({ result: { value: { spaces: [{ tabs: [{ id: tab, root: { id: "r", type: "row", children: [{ id: `${tab}1` }, { id: `${tab}2` }] } }] }] } } });
  const look = async (tab, cols) => { show(tab, cols); app.exec = async () => { reads.push(tab); return { stdout: reads.length === 1 ? "" : answer(tab) }; }; readTree(view, tab, cx); await cx.done; return reads.length; };
  assert.equal(await look("a", 80), 2); // the first try fails
  assert.equal(await look("a", 80), 2);
  assert.equal(await look("b", 80), 3);
  for (const tab of ["a", "b", "a", "b"]) assert.equal(await look(tab, 80), 3); // switching reads nothing
  assert.equal(await look("a", 70), 4);
  assert.deepEqual(Object.keys(app.shared["liquid.trees"]).sort(), ["a", "b"]);
  assert.equal(view.readingTree, false);
});

test("frost of a picture that isn't shown any more is dropped", async () => {
  const { frost, makeFrost } = await inApp("dadanx/liquid-glass.js");
  const view = {}, waiting = [];
  app.exec = () => new Promise((resolve) => { waiting.push(() => resolve({ code: 0, stdout: '{"thick":"t","thin":"n","w":2,"h":1}' })); });
  makeFrost(view, cx); const slow = cx.done;
  app.wallpaper = "b.jpg"; makeFrost(view, cx); makeFrost(view, cx);
  assert.equal(waiting.length, 2);
  waiting[1](); await cx.done; waiting[0](); await slow;
  assert.equal(frost()?.of, "b.jpg");
  app.wallpaper = "c.webp";
  assert.equal(frost(), null);
});

test("glass opacity: old values, odd values, and the paint each gives", async () => {
  const { opacity, opacityOf, shade } = await inApp("dadanx/liquid-glass.js");
  for (const [props, want] of [[undefined, 30], [{ solid: 0 }, 30], [{ solid: 1 }, 83], [{ solid: 7 }, 83], [{ opacity: 0, solid: 1 }, 0], [{ opacity: 61 }, 61], [{ opacity: -5 }, 0], [{ opacity: 900 }, 100], [{ opacity: "50" }, 30], [{ opacity: NaN }, 30], [{ opacity: null, solid: "x" }, 30]]) assert.equal(opacityOf(props), want);
  assert.deepEqual([0, 30, 100].map((o) => shade(o, 0.75, 0.5)), [0.5, 0.75, 1]); // the terminal
  assert.deepEqual([0, 30, 65, 100].map((o) => shade(o, 0, 0)), [0, 0, 0.5, 1]);
  app.props = { opacity: 30 }; app.shared["liquid.preview"] = { from: 30, to: 70 };
  assert.equal(opacity(), 70);
  app.props = { opacity: 70 }; app.shared["liquid.preview"].to = 71; // saved: the preview is over
  assert.equal(opacity(), 70);
});

// Liquid Dock.
test("project icons: letters, and a color that stays with the name", async () => {
  const { color, initial } = await inApp("liquid-dock/mac.js"), letters = (names) => names.map((n) => initial(n, names));
  assert.deepEqual(letters(["Atlas", "Comet", "ridge", ""]), ["A", "C", "R", "?"]);
  assert.deepEqual(letters(["my-app", "Map", "m", "Kite"]), ["MA", "Ma", "M", "K"]);
  assert.deepEqual(letters(["🚀 Rocket", "Rust", "École"]), ["🚀", "R", "É"]);
  assert.deepEqual(color("Atlas"), color("atlas"));
  assert.ok(new Set(["Atlas", "Comet", "Ridge", "Kestrel", "Basil", "Ember", "Mango"].map((n) => color(n)[0])).size >= 4);
});

test("white letters: at least 3:1 in the middle of every icon, 4.5:1 on the selected row", async () => {
  const { HUB, OFF, PICKED, color, inks } = await inApp("liquid-dock/mac.js"), rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const white = (c) => 1.05 / (0.05 + c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0));
  const all = new Map([HUB, OFF, ...Array.from({ length: 200 }, (_, i) => color(`p${i}`))].map((c) => [c.join(), c]));
  assert.equal(all.size, 9);
  for (const [a, b] of all.values()) { const n = white(rgb(a).map((v, i) => (v + rgb(b)[i]) / 2)); assert.ok(n >= 3, `${a} ${b}: ${n}`); }
  assert.ok(white(rgb(PICKED)) >= 4.5 && inks({}).selected === PICKED);
  for (const m of fs.readdirSync(MODS)) for (const f of ["projects.js", "dock.js"]) if (fs.existsSync(path.join(MODS, m, f))) assert.doesNotMatch(fs.readFileSync(path.join(MODS, m, f), "utf8"), /#0a84ff/i, `${m}/${f}: use mac.js`);
});

test("Dock size: names give way first, then tiles shrink, then the projects scroll", async () => {
  const { measures } = await inApp("herdr-glass-spaces/dock.js"), now = { size: "medium", names: "always" };
  for (const up of [false, true]) {
    const at = (n, room, s = now) => { const m = measures(n, room, s, 4, up); assert.ok(m.long <= room, `${n} in ${room}`); return [m.s, m.named, m.scroll]; };
    assert.deepEqual(at(5, 1500), [58, true, false]);
    assert.deepEqual(at(5, 1500, { ...now, names: "hover" }), [58, false, false]);
    assert.deepEqual(at(5, 1500, { ...now, size: "large" }), [72, true, false]);
    let was = [58, true, false];
    for (let n = 1; n < 60; n++) { // more projects never make it larger again
      const m = at(n, 1000);
      assert.ok(m[0] <= was[0] && m[1] <= was[1] && m[2] >= was[2] && (m[0] === 58 || !m[1]) && (m[0] === 32 || !m[2]));
      was = m;
    }
    assert.deepEqual(was, [32, false, true]);
  }
});

const settings = () => import(pathToFileURL(path.join(MODS, "liquid-dock", "settings.js")).href);
const block = (id, props) => ({ id, type: "block", content: { props } }), box = (id, type, children) => ({ id, type, children });
const tree = (opacity = 30) => ({ id: "root", background: { image: "backgrounds/Silk Dunes Night Soft.jpg" }, children: [box("desk", "row", [box("stage", "column", [
  box("window", "row", [box("content", "column", [block("top", { opacity }), box("body", "row", [{ ...block("main"), content: { tab: "active", pane: { radius: 8 } } }, { ...box("panel", "stack", [box("panel-body", "stack", [])]), size: { px: 354 }, hidden: true }])])]), block("projects", { dock: true })]), block("summary")])] });
const shape = (n) => (n.children?.length && n.id !== "body" ? `${n.id}(${n.children.map(shape).join(" ")})` : n.id);

test("layout settings: missing or odd is the default, the rest is kept", async () => {
  const { settingsOf, previewed } = await settings();
  const first = { projects: "dock", dock: "bottom", size: "medium", names: "hover", summary: "right", limits: true, costs: true, next: true, spacing: 10, corners: 16, terminal: 94 };
  for (const odd of [undefined, null, {}, { layout: "x" }, { layout: null }, { layout: { projects: "both", dock: "right", size: 3, names: "toString", summary: null, limits: "no", costs: 0, spacing: 25, corners: -1, terminal: "80" } }, { layout: { spacing: NaN, corners: Infinity, terminal: 59 } }]) assert.deepEqual(settingsOf(odd), first);
  const mine = { projects: "sidebar", dock: "left", size: "large", names: "always", summary: "left", limits: false, costs: false, next: false, spacing: 0, corners: 26, terminal: 60 };
  assert.deepEqual(settingsOf({ layout: mine }), mine);
  assert.equal(previewed(first, { key: "spacing", from: 10, to: 3 }).spacing, 3);
  assert.equal(previewed(first, { key: "spacing", from: 9, to: 3 }).spacing, 10); // the file has changed: the preview is over
});

test("blocks follow the settings, in any order, and Reset puts them back", async () => {
  const { arrange, frame, settingsOf } = await settings(), root = arrange(tree(), settingsOf({})), start = structuredClone(root);
  const W = "window(content(top body))", want = {
    "dock bottom right": `desk(stage(${W} projects) summary)`, "dock top right": `desk(stage(projects ${W}) summary)`, "dock left right": `desk(projects stage(${W}) summary)`,
    "dock bottom left": `desk(summary stage(${W} projects))`, "dock top left": `desk(summary stage(projects ${W}))`, "dock left left": `desk(projects summary stage(${W}))`, // the Dock is outermost
    "sidebar bottom right": "desk(stage(window(projects content(top body))) summary)", "sidebar left left": "desk(summary stage(window(projects content(top body))))" };
  const size = (id, n = root) => (n.id === id ? n.size?.px : (n.children ?? []).map((c) => size(id, c)).find(Boolean));
  for (const a of Object.keys(want)) for (const b of Object.keys(want)) for (const key of [a, b]) {
    const [projects, dock, summary] = key.split(" "), s = settingsOf({ layout: { projects, dock, summary } });
    assert.equal(shape(arrange(root, s).children[0]), want[key], `${a}, then ${b}`);
    const at = frame(s, { w: 1920, h: 1032 }, (id) => size(id) ?? 0);
    assert.equal(at.w, 1920 - 20 - size("summary") - (key.startsWith("dock left") ? 86 : 0));
    assert.equal(at.h, 1032 - 20 - (/dock (bottom|top)/.test(key) ? 86 : 0));
  }
  arrange(root, settingsOf({ layout: { spacing: 24, corners: 0, size: "large", names: "always" } }));
  assert.deepEqual(arrange(root, settingsOf({})), start);
});

test("Summary's column: 340, at least 280, and none below 900", async () => {
  const { column, settingsOf } = await settings(), s = settingsOf({});
  assert.deepEqual([1920, 1300, 960, 899].map((w) => [column(s, w).w, column(s, w).fits]), [[340, true], [300, true], [280, true], [280, false]]);
});

test("installing: the user's state stays, twice changes nothing, undo puts all back", async () => {
  const { install, merge, undo } = await import("./dock-install.mjs"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-")), [from, home, keep] = ["from", "home", "keep"].map((d) => path.join(dir, d));
  const put = (root, file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }, get = (file) => (fs.existsSync(path.join(home, file)) ? fs.readFileSync(path.join(home, file), "utf8") : null);
  const old = { id: "root", font: "Meslo", font_size: 15, background: { image: "backgrounds/Silk Dunes Night.jpg", fit: "cover" }, children: [block("top", { opacity: 55 }), { ...box("panel", "stack", [{ ...box("panel-body", "stack", []), active: "changes" }]), size: { px: 420 } }, { ...block("summary"), hidden: true }] };
  const L = "layouts/liquid-dock.json", before = JSON.stringify(old), look = () => ["mods/dadanx/dock.js", "mods/dadanx/main.js", "mods/liquid-dock/mac.js", "themes/liquid-dock.json", L].map(get);
  try {
    put(from, "mods/liquid-dock/settings.js", fs.readFileSync(path.join(MODS, "liquid-dock", "settings.js")));
    put(from, "mods/liquid-dock/mac.js", "new"); put(from, "mods/dadanx/main.js", "new"); put(from, "themes/liquid-dock.json", "{}"); put(from, L, JSON.stringify(tree()));
    put(home, "mods/dadanx/main.js", "old"); put(home, "mods/dadanx/dock.js", "old"); put(home, L, before);
    const start = look();
    assert.equal(await install(from, home, keep), 6);
    const d = JSON.parse(get(L)), node = (id, n = d) => (n.id === id ? n : (n.children ?? []).map((c) => node(id, c)).find(Boolean));
    assert.deepEqual([d.font, d.font_size, d.background, node("top").content.props.opacity, node("summary").hidden, node("panel").hidden, node("panel").size.px, node("panel-body").active],
      ["Meslo", 15, { image: "backgrounds/Silk Dunes Night Soft.jpg", fit: "cover" }, 55, true, undefined, 420, "changes"]);
    assert.deepEqual(look().slice(0, 4), [null, "new", "new", "{}"]);
    assert.equal(await install(from, home, keep), 0);
    // A second run after the user changed something keeps that too, and the first backup.
    node("top").content.props.layout = { dock: "left" }; d.background.image = "backgrounds/Silk Dunes Night.jpg"; put(home, L, JSON.stringify(d));
    await install(from, home, keep);
    const again = JSON.parse(get(L));
    assert.deepEqual([again.background.image, node("top", again).content.props.layout, shape(again.children[0]).startsWith("desk(projects")], ["backgrounds/Silk Dunes Night.jpg", { dock: "left" }, true]);
    assert.equal(await install(from, home, keep), 0);
    undo(home, keep);
    assert.deepEqual(look(), start);
    assert.deepEqual(merge({ id: "root" }, tree()), { ...tree(), children: merge({ id: "root" }, tree()).children }); // an odd old file gives the new one as it is
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("installing and undo wait for a program file that is running", { skip: process.platform !== "win32" }, async () => {
  const { install, undo } = await import("./dock-install.mjs"), dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-")), [from, home, keep] = ["from", "home", "keep"].map((d) => path.join(dir, d));
  const L = "layouts/liquid-dock.json", exe = path.join(home, "mods", "liquid-dock", "lens.exe"), busy = path.join(home, "mods", "liquid-dock", "new.exe"), ping = path.join(process.env.SystemRoot, "System32", "ping.exe");
  const put = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); };
  const running = (file) => { const p = spawn(file, ["-n", "2", "127.0.0.1"], { stdio: "ignore", windowsHide: true }); return new Promise((ok, no) => { p.on("spawn", ok); p.on("error", no); }); };
  try {
    put(path.join(from, "mods/liquid-dock/settings.js"), fs.readFileSync(path.join(MODS, "liquid-dock", "settings.js"))); put(path.join(from, L), JSON.stringify(tree())); put(path.join(home, L), JSON.stringify(tree()));
    put(path.join(from, "mods/liquid-dock/lens.exe"), "new"); put(path.join(from, "mods/liquid-dock/new.exe"), fs.readFileSync(ping)); put(exe, fs.readFileSync(ping));
    await running(exe);
    assert.throws(() => fs.unlinkSync(exe)); // it is locked
    await install(from, home, keep);
    assert.equal(fs.readFileSync(exe, "utf8"), "new");
    await running(busy);
    undo(home, keep);
    assert.deepEqual([fs.existsSync(busy), fs.readFileSync(exe).equals(fs.readFileSync(ping))], [false, true]);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 9, retryDelay: 300 }); }
});

// A staging folder and a Herdr folder; get() reads the second.
const site = async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dock-")), [from, home, keep] = ["from", "home", "keep"].map((d) => path.join(dir, d)), L = "layouts/liquid-dock.json";
  const put = (root, file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }, get = (file, root = home) => (fs.existsSync(path.join(root, file)) ? fs.readFileSync(path.join(root, file), "utf8") : null);
  put(from, "mods/liquid-dock/settings.js", fs.readFileSync(path.join(MODS, "liquid-dock", "settings.js"))); put(from, "mods/dadanx/main.js", "new"); put(from, L, JSON.stringify(tree()));
  put(home, "mods/dadanx/main.js", "old"); put(home, "mods/dadanx/hero.js", "hero"); put(home, L, JSON.stringify(tree()));
  const set = (n) => { const d = JSON.parse(get(L)); (function f(x) { if (x.id === "top") x.content.props.opacity = n; (x.children ?? []).forEach(f); })(d); put(home, L, JSON.stringify(d)); };
  return { ...(await import("./dock-install.mjs")), from, home, keep, L, put, get, set, opacity: () => Number(/"opacity":\s*(\d+)/.exec(get(L))[1]), copies: (name) => fs.readdirSync(keep, { recursive: true }).map(String).filter((f) => f.startsWith("edited") && f.endsWith(name)).map((f) => fs.readFileSync(path.join(keep, f), "utf8")), end: () => fs.rmSync(dir, { recursive: true, force: true }) };
};

test("installing: a file that a later version changes too is saved and comes back", async () => {
  const s = await site();
  try {
    for (const between of [() => s.undo(s.home, s.keep), () => {}]) { // after an undo, and on top of the first
      await s.install(s.from, s.home, s.keep); between();
      s.put(s.from, "mods/dadanx/hero.js", "new hero"); s.put(s.from, "mods/dadanx/extra.js", "extra");
      await s.install(s.from, s.home, s.keep);
      assert.deepEqual([s.get("mods/dadanx/hero.js"), s.get("mods/dadanx/extra.js"), s.get("herdr-app/mods/dadanx/hero.js", s.keep), s.get("herdr-app/mods/dadanx/main.js", s.keep)], ["new hero", "extra", "hero", "old"]);
      s.undo(s.home, s.keep);
      assert.deepEqual([s.get("mods/dadanx/hero.js"), s.get("mods/dadanx/extra.js"), s.get("mods/dadanx/main.js")], ["hero", null, "old"]);
      for (const f of ["hero.js", "extra.js"]) fs.rmSync(path.join(s.from, "mods/dadanx", f));
    }
    assert.throws(() => s.undo(s.home, s.keep), /Nothing to undo/);
  } finally { s.end(); }
});

test("installing: what the user chose after an undo is what the next undo brings back", async () => {
  const s = await site();
  try {
    await s.install(s.from, s.home, s.keep); s.undo(s.home, s.keep);
    s.set(77);
    await s.install(s.from, s.home, s.keep); assert.equal(s.opacity(), 77);
    s.undo(s.home, s.keep); assert.equal(s.opacity(), 77);
  } finally { s.end(); }
});

test("installing: a file edited by hand is copied before it is written or removed, once", async () => {
  const s = await site();
  try {
    await s.install(s.from, s.home, s.keep);
    s.put(s.home, "mods/dadanx/main.js", "mine");
    assert.equal(await s.install(s.from, s.home, s.keep), 1);
    assert.deepEqual([s.get("mods/dadanx/main.js"), s.copies("main.js"), s.get("herdr-app/mods/dadanx/main.js", s.keep)], ["new", ["mine"], "old"]);
    s.put(s.from, "mods/dadanx/main.js", "newer"); // our own older version needs no copy
    await s.install(s.from, s.home, s.keep); assert.deepEqual(s.copies("main.js"), ["mine"]);
    s.put(s.home, "mods/liquid-dock/settings.js", "mine too"); s.set(12);
    s.undo(s.home, s.keep);
    assert.deepEqual([s.get("mods/liquid-dock/settings.js"), s.copies("settings.js"), s.copies("liquid-dock.json").length], [null, ["mine too"], 1]);
  } finally { s.end(); }
});

test("installing: keys.json changes in one word, and undo brings it back", async () => {
  const s = await site(), keys = '{\r\n    "layout:win98":  {\r\n  "ctrl-shift-b":  "layout.toggle:dock"\r\n },\r\n    "layout:liquid-dock":  {\r\n   "ctrl-shift-u":  "layout.toggle:summary",\r\n   "ctrl-shift-b":  "layout.toggle:dock"\r\n  }\r\n}';
  try {
    s.put(s.home, "keys.json", keys);
    await s.install(s.from, s.home, s.keep);
    const now = s.get("keys.json"), at = keys.lastIndexOf("dock");
    assert.equal(now, `${keys.slice(0, at)}projects${keys.slice(at + 4)}`);
    assert.equal(await s.install(s.from, s.home, s.keep), 0);
    s.undo(s.home, s.keep); assert.equal(s.get("keys.json"), keys);
    const own = keys.replaceAll("layout.toggle:dock", "app.palette"); s.put(s.home, "keys.json", own);
    await s.install(s.from, s.home, s.keep); assert.equal(s.get("keys.json"), own);
  } finally { s.end(); }
});

test("installing: F11 is added once to the global keys, only if no section uses it", async () => {
  const s = await site(), keys = '{\r\n    "layout:office":  {\r\n   "ctrl-shift-i":  "layout.toggle:office"\r\n  },\r\n    "global":  {\r\n                   "alt-1":  "space.select:1"\r\n  }\r\n}', at = keys.indexOf('"alt-1"');
  try {
    s.put(s.home, "keys.json", keys);
    await s.install(s.from, s.home, s.keep);
    assert.equal(s.get("keys.json"), `${keys.slice(0, at)}"f11":  "mod.open:fullscreen",\r\n                   ${keys.slice(at)}`);
    assert.equal(JSON.parse(s.get("keys.json")).global.f11, "mod.open:fullscreen");
    assert.equal(await s.install(s.from, s.home, s.keep), 0);
    s.undo(s.home, s.keep); assert.equal(s.get("keys.json"), keys);
    for (const own of [keys.replace("alt-1", "F11"), keys.replace("ctrl-shift-i", "f11"), "{}"]) {
      s.put(s.home, "keys.json", own);
      await s.install(s.from, s.home, s.keep); assert.equal(s.get("keys.json"), own);
    }
  } finally { s.end(); }
});

test("installing: a file that stays locked gives a readable error, no half files, and a new run goes on", { skip: process.platform !== "win32" }, async () => {
  const s = await site(), was = s.patience.ms, exe = "mods/liquid-dock/lens.exe", ping = path.join(process.env.SystemRoot, "System32", "ping.exe"); let p;
  try {
    s.patience.ms = 300;
    s.put(s.from, exe, "new"); s.put(s.home, exe, fs.readFileSync(ping));
    p = spawn(path.join(s.home, exe), ["-n", "60", "127.0.0.1"], { stdio: "ignore", windowsHide: true }); await new Promise((ok, no) => { p.on("spawn", ok); p.on("error", no); });
    await assert.rejects(() => s.install(s.from, s.home, s.keep), /lens\.exe is in use/);
    assert.deepEqual(fs.readdirSync(s.home, { recursive: true }).filter((f) => String(f).endsWith(".new")), []);
    p.kill(); await new Promise((ok) => p.on("close", ok));
    s.patience.ms = was;
    await s.install(s.from, s.home, s.keep); assert.equal(s.get(exe), "new");
    s.undo(s.home, s.keep); assert.deepEqual([s.get("mods/dadanx/main.js"), fs.readFileSync(path.join(s.home, exe)).equals(fs.readFileSync(ping))], ["old", true]);
  } finally { p?.kill(); s.patience.ms = was; await new Promise((r) => setTimeout(r, 300)); s.end(); }
});

test("the native lists' color is never see-through, whatever the glass", () => {
  const { colors } = JSON.parse(fs.readFileSync(path.join(MODS, "..", "layouts", "liquid-dock.json"), "utf8"));
  assert.match(colors.background, /^#[0-9a-f]{6}(ff)?$/i); // the font lists in Herdr's Settings
  for (const k of ["popover", "surface"]) assert.ok(parseInt(colors[k].slice(7) || "ff", 16) >= 0xf0, k); // menus and dialogs
});

test("full screen: F11's mod and the green button switch it, Alt-click maximizes, nothing drags the window in it", async () => {
  const { default: Full } = await inApp("fullscreen/main.js"), { lights, still } = await inApp("liquid-dock/mac.js"), was = globalThis.window, cx = { notify() {}, spawn: (f) => { cx.done = f(); } };
  const zoom = (view) => { const el = byId(lights(view), "light-zoom"); return { sign: /sign-(\w+)/.exec(every(el).find((x) => x.tag === "svg").of[0])[1], says: el.had.accessibility_label[0], tip: el.had.tooltip[0], click: (alt) => el.had.on_click[0]({ modifiers: { alt } }) }; };
  let n = 0;
  globalThis.window = { toggle_fullscreen: () => { n++; } };
  try {
    Object.assign(app, { ran: [], own: { overlay: 7 }, window: {} });
    new Full().init({}, cx); await cx.done; assert.deepEqual([n, app.ran], [1, [["close", 7]]]);
    app.ran = [];
    const view = { lit: true }, enter = zoom(view);
    assert.deepEqual([enter.sign, enter.says, enter.tip], ["zoom", "Enter Full Screen (F11). Alt-click: Maximize", enter.says]);
    enter.click(false); assert.deepEqual([n, app.ran], [2, []]);
    enter.click(true); assert.deepEqual([n, app.ran], [2, [["window.maximize"]]]);
    lights(view).had.on_mouse_move[0]({ modifiers: { alt: true } }, cx); assert.equal(zoom(view).sign, "plus");
    assert.ok(!("on_mouse_down" in still(app.el("div")).had));
    app.window = { fullscreen: true, maximized: true };
    const leave = zoom(view); assert.deepEqual([leave.sign, leave.says], ["restore", "Exit Full Screen (F11)"]);
    leave.click(true); assert.deepEqual([n, app.ran.length], [3, 1]); // maximizing there would leave a window of the wrong size
    assert.ok("on_mouse_down" in still(app.el("div")).had);
  } finally { globalThis.window = was; app.window = {}; }
});

// The Dock with `spaces`, and what a click on a tile opens. Each copy is a new view, as in Herdr.
const copy = async (own) => {
  const { default: Spaces } = await inApp("herdr-glass-spaces/main.js"), view = new Spaces(), every = [], cx = { notify() {}, timer: { every: (ms, f) => every.push([ms, f]) }, spawn: (f) => { cx.done = f(cx); } };
  app.own = own; view.init(own, cx);
  return { view, cx, every, render: () => { app.own = own; return view.render(cx); } };
};
const DOCK = { liquid: true, dock: true }, LIST = { liquid: true, popup: "project" };
const project = (id, folder, n = 1, name = id) => { app.spaces.push({ id, name, folder, active: false, tabs: [{ id: `t-${id}` }] }); for (let i = 0; i < n; i++) app.agents.push({ address: `${id}${i}`, space: id, tab: `t-${id}`, status: "idle", title: `Agent ${i}` }); };
const dockTest = (name, f) => test(name, async () => {
  const kept = {}, was = globalThis.window;
  globalThis.localStorage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } };
  globalThis.window = { viewport_size: () => ({ width: 1920, height: 1032 }), paint_path: () => app.el("paint") };
  Object.assign(app, { shared: {}, spaces: [], agents: [], terminals: [], panes: [], ran: [], opened: [], active: true, exec: async (...a) => { app.ran.push(a); return { code: 1, stdout: "", stderr: "" }; }, hc: async (a) => { app.ran.push(["hc", ...a]); return { code: 0, stdout: "{}", stderr: "" }; } });
  try { await f(kept); } finally { globalThis.window = was; delete globalThis.localStorage; }
});

dockTest("a tile's list: never above the screen, many agents scroll, the actions don't", async () => {
  project("Atlas", "C:/w/Atlas", 30);
  for (let i = 0; i < 20; i++) project(`P${i}`, `C:/w/P${i}`);
  const dock = await copy(DOCK);
  for (const [width, height] of [[1920, 1032], [960, 500]]) {
    globalThis.window.viewport_size = () => ({ width, height });
    click(byId(dock.render(), "dock-Atlas"), { ...dock.cx, stop_propagation() {} });
    const o = app.opened.pop();
    assert.ok(o.at.x >= 8 && o.at.y >= 8 && o.at.y + o.height <= height - 60, JSON.stringify(o));
    const list = await copy({ ...LIST, space: "Atlas" }), el = list.render(), rows = byId(el, "project-list-rows");
    assert.equal(el.had.h[0], o.height);
    assert.ok("overflow_y_scrollbar" in rows.had);
    assert.equal(every(rows).filter((x) => /^Agent \d+$/.test(x.of[0])).length, 30);
    for (const id of ["project-list-new", "project-list-all"]) assert.ok(byId(el, id) && !byId(rows, id), id);
  }
});

dockTest("folds of a tile's list are kept for its next copy; other layouts keep their own", async (kept) => {
  project("Atlas", "C:/w/Atlas", 2);
  const arrow = (c) => (c.view.over_space = "Atlas", byId(c.render(), "fold-Atlas")).had.on_click[0]({}, { ...c.cx, stop_propagation() {} }), names = (c) => every(c.render()).filter((x) => /^Agent/.test(x.of[0])).length;
  const one = await copy({ ...LIST, space: "Atlas" });
  assert.equal(names(one), 2);
  arrow(one);
  assert.deepEqual([names(one), names(await copy({ ...LIST, space: "Atlas" }))], [0, 0]);
  assert.deepEqual([app.shared["dock.closed"], kept["projects.closed"]], [["Atlas"], undefined]);
  const side = await copy({ projects: true });
  assert.equal(side.view.closed.size, 0);
  arrow(side);
  assert.deepEqual([app.shared["dock.closed"], kept["projects.closed"]], [["Atlas"], '["Atlas"]']);
});

dockTest("the sidebar's rows under the pointer: pin instead of time, once", async () => {
  project("Atlas", "C:/w/Atlas", 2);
  const side = await copy({ sidebar: true });
  assert.ok(!byId(side.render(), "pin-Atlas0"));
  side.view.over_agent = "Atlas0";
  assert.ok(byId(side.render(), "pin-Atlas0"));
});

dockTest("a drag let go outside the Dock is over, inside the drop decides", async () => {
  const dock = await copy(DOCK), { view, cx } = dock, bounds = { x: 0, y: 932, width: 1920, height: 100 };
  Object.assign(view, { pressed: 1, over: 2 });
  view.dropped({ position: { x: 800, y: 980 }, bounds }, cx);
  assert.deepEqual([view.pressed, view.over], [1, 2]);
  view.dropped({ position: { x: 800, y: 400 }, bounds }, cx);
  assert.deepEqual([view.pressed, view.over], [null, null]);
  // Nor does a name stay when its tile moved away from under the pointer.
  const move = dock.render().had.on_window_mouse_move[0];
  view.hot = "dock-Atlas";
  move({ position: { x: 800, y: 980 }, bounds }, cx); assert.equal(view.hot, "dock-Atlas");
  move({ position: { x: 800, y: 400 }, bounds }, cx); assert.equal(view.hot, null);
});

dockTest("a list starts no git, no machine look and no watch; the Dock reconnects for it", async () => {
  const dock = await copy(DOCK); await dock.cx.done;
  dock.view.git = { x: null }; app.ran = [];
  const list = await copy({ ...LIST, popup: "all", projects: true });
  for (const [, f] of list.every) f(list.cx);
  list.view.reconnect({ name: "box", target: "me@box" }, list.cx);
  assert.deepEqual(app.ran, []);
  app.own = DOCK; dock.view.checkNew(dock.cx); await dock.cx.done; dock.view.checkNew(dock.cx);
  assert.deepEqual(app.ran.filter((a) => a[0] === "hc").map((a) => a.slice(1, 3).join(" ")), ["machine rm", "machine add", "machine ls"]);
  assert.deepEqual(dock.view.reconnecting, {});
});

dockTest("equal names: the folder tells them apart, then the branch", async () => {
  const { apart } = await inApp("herdr-glass-spaces/dock.js"), row = (name, folder, branch, machine) => ({ w: { name, folder, machine }, g: branch && { branch } });
  assert.deepEqual(apart([row("Ridge", "C:\\work\\Ridge"), row("ridge", "D:/home/Ridge/"), row("Atlas", "C:/work/Atlas")]), ["work/Ridge", "home/Ridge", null]);
  assert.deepEqual(apart([row("Ridge", "C:/w/Ridge", "main"), row("Ridge", "C:/w/Ridge", "fix")]), ["w/Ridge · main", "w/Ridge · fix"]);
  assert.deepEqual(apart([row("Ridge", "/w/Ridge", null, "box"), row("Ridge", "C:/w/Ridge")]), [null, null]); // the machine is in the name
});

dockTest("Dadanx: every copy sees that it is being switched, and only one does it", async () => {
  const { default: Dadanx } = await inApp("dadanx/main.js"), views = [new Dadanx(), new Dadanx()], cx = { notify() {}, spawn: (f) => { cx.done = f(cx); } };
  let end; app.exec = (...a) => { app.ran.push(a); return new Promise((ok) => { end = () => ok({ code: 0, stderr: "" }); }); };
  app.own = {};
  views[0].turn("on", cx); views[1].turn("on", cx);
  assert.equal(app.ran.length, 1);
  views[1].render(cx); assert.equal(views[1].busy, "on");
  end(); await cx.done;
  views[1].render(cx); assert.equal(views[1].busy, null);
  app.shared["dadanx.busy"] = { to: "on", at: Date.now() - 1e6 }; // left by a copy that was closed
  views[1].render(cx); assert.equal(views[1].busy, null);
});

test("text on glass: light on dark, dark on bright small glass, the Summary only darker", async () => {
  const { tone } = await inApp("liquid-dock/glass.js"), name = (hi, lo) => `0123456789abcdef-${hi}-${lo}.png`;
  assert.equal(tone(name("303040", "101018"), "named", 30).light, true);
  assert.equal(tone(name("f0ebe0", "d0c8bc"), "named", 30).light, false);
  const summary = tone(name("f0ebe0", "d0c8bc"), "widget", 30);
  assert.ok(summary.light && summary.much > 0.5);
  assert.equal(tone(name("303040", "101018"), "widget", 100).much, 1);
  assert.ok(tone(name("303040", "101018"), "widget", 0).much < tone(name("303040", "101018"), "widget", 30).much);
});

test("lens: one run for all surfaces, a wrong display scale is asked again, a failure is tried once more", async () => {
  const { bake, wanted } = await inApp("liquid-dock/glass.js"), runs = [], later = [], said = [], minute = [], error = console.error;
  const cx = { notify() {}, timer: { after: (ms, f) => { if (ms === 60000) { minute.push(f); return; } later.push(f); return { cancel: () => later.splice(later.indexOf(f), 1) }; } }, spawn: (f) => { cx.done = f(cx); } };
  const settle = async (view) => { bake(view, cx); bake(view, cx); const n = later.length; later.splice(0).forEach((f) => f(cx)); await cx.done; return n; };
  app.wallpaper = "backgrounds/a.jpg";
  app.shared = { "lens.want.projects": [{ id: "dock", kind: "dock", x: 642, y: 932, w: 636, h: 84, r: 24 }], "lens.want.summary": [{ id: "costs", kind: "widget", x: 1570, y: 180, w: 340, h: 84, r: 20 }, { id: "tiny", kind: "widget", x: 1, y: 1, w: 2, h: 2, r: 20 }, { id: "below", kind: "widget", x: 1570, y: 1100, w: 340, h: 84, r: 20 }] };
  app.exec = async (_exe, args) => { runs.push(args); return { code: 0, stderr: "", stdout: JSON.stringify(args[5] === "1" ? { display: 1.5, made: [] } : { display: 1.5, made: args.slice(6).map((_, i) => ({ glass: `${i}`, edge: "e" })) }) }; };
  const view = {};
  assert.equal(await settle(view), 1);
  assert.equal(app.shared["lens.display"], 1.5);
  assert.equal(await settle(view), 1);
  assert.equal(await settle(view), 0); // all there
  assert.deepEqual(runs.map((a) => a.length), [8, 8]);
  assert.ok(runs[1][6].startsWith("963,1398,954,126,") && runs[1][7].startsWith("2355,270,510,126,"), "in screen pixels");
  assert.ok(wanted().every((w) => app.shared["lens.made"][w.key]));
  app.wallpaper = "backgrounds/b.jpg";
  app.exec = async () => { runs.push(null); return { code: 1, stderr: "no such picture", stdout: "" }; };
  console.error = (s) => said.push(s);
  try { assert.equal(await settle(view), 1); assert.equal(await settle(view), 0);
    for (const want of [1, 0, 0]) { minute.splice(0).forEach((f) => f(cx)); assert.equal(await settle(view), want); } } finally { console.error = error; }
  assert.equal(runs.length, 4);
  assert.equal(said.length, 1);
  // A size that comes back before its successor's run started: that run isn't needed any more.
  app.wallpaper = "backgrounds/a.jpg"; app.shared["lens.want.projects"][0].w = 640; bake(view, cx); assert.equal(later.length, 1);
  app.shared["lens.want.projects"][0].w = 636; bake(view, cx); assert.equal(later.length, 0);
});

test("lens: a surface it can't take keeps its frost, the others get their glass", async () => {
  const { bake, wanted } = await inApp("liquid-dock/glass.js"), later = [], said = [], error = console.error; let runs = 0;
  const cx = { notify() {}, timer: { after: (_ms, f) => { later.push(f); return { cancel() {} }; } }, spawn: (f) => { cx.done = f(cx); } }, view = {};
  app.wallpaper = "backgrounds/a.jpg";
  app.shared = { "lens.want.projects": [{ id: "dock", kind: "dock", x: 642, y: 932, w: 636, h: 84, r: 24 }], "lens.want.summary": [{ id: "list", kind: "widget", x: 1570, y: 400, w: 340, h: 90000, r: 20 }] };
  app.exec = async (_exe, args) => { runs++; return { code: 0, stderr: "too large", stdout: JSON.stringify({ display: 1, made: args.slice(6).map((a) => (a.includes(",90000,") ? null : { glass: "g", edge: "e" })) }) }; };
  console.error = (m) => said.push(m);
  try { for (let i = 0; i < 3; i++) { bake(view, cx); later.splice(0).forEach((f) => f(cx)); await cx.done; } } finally { console.error = error; }
  const [dock, list] = wanted();
  assert.deepEqual([runs, said.length, app.shared["lens.made"][dock.key].glass, app.shared["lens.made"][list.key]], [1, 1, "g", undefined]);
});

dockTest("the frosted stand-in has enough paint for its text at any opacity", async () => {
  const { draw } = await inApp("liquid-dock/glass.js"), lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  app.shared = { "lens.want.summary": [{ id: "list", kind: "widget", x: 1570, y: 400, w: 340, h: 300, r: 20 }], "liquid.preview": null };
  const paint = draw({}, { notify() {}, timer: { after() {} } }).flatMap(every).map((el) => el.had.bg?.[0]).find((c) => c?.startsWith("#10121a")), a = parseInt(paint.slice(7), 16) / 255;
  const under = [0x10, 0x12, 0x1a].map((v) => v * a + 82 * (1 - a)).map((v) => v * 0.93 + 255 * 0.07), text = under.map((v) => v * 0.28 + 255 * 0.72); // 82: as bright as frost.ps1 leaves it
  assert.ok((lum(text) + 0.05) / (lum(under) + 0.05) >= 4.5, paint);
});

dockTest("scrolling the Summary: the glass is told first, and only that redraws the text", async () => {
  const { panel } = await inApp("dadanx-summary/dock.js"), view = { sizes: { wait: { h: 3000 } }, scrolled: 0, open: new Set() }, told = () => app.shared["lens.want.summary"][0].y;
  const [wheel] = panel(view, { data: null, error: null, list: [], cards: [], now: 0 }).had.on_scroll_wheel, start = told(), cx = { notify: () => assert.fail("the text would be drawn before its glass") };
  wheel({ delta: { y: -100 } }, cx); wheel({ delta: { y: -50 } }, cx); // two before the next drawing
  assert.deepEqual([view.scrolled, start - told()], [150, 150]);
});

dockTest("below 900 px Summary hides itself at the start too, and comes back with the room", async () => {
  const at = (width) => { globalThis.window.viewport_size = () => ({ width, height: 700 }); app.ran = []; };
  const { default: Tabs } = await inApp("herdr-glass-tabs/main.js"), view = new Tabs(), cx = { notify() {}, timer: { every() {}, after() {} }, spawn() {} };
  project("Atlas", "C:/w/Atlas"); app.spaces[0].active = true; app.own = { liquid: true, dock: true }; view.init(app.own, cx);
  const hides = () => { view.render(cx); return app.ran.filter(([c]) => /^layout\.(hide|show)$/.test(c)); };
  at(880); assert.deepEqual(hides(), [["layout.hide", { id: "summary" }]]);
  app.ran = []; assert.deepEqual(hides(), []); // once: its button may show it again
  at(1200); hides(); assert.equal(app.shared["dock.auto"], null);
});

dockTest("the screen's scale is asked for once each time the window gets the focus", async () => {
  const { rescale } = await inApp("liquid-dock/glass.js"), cx = { spawn: (f) => { cx.done = f(cx); } }, view = {};
  app.exec = async (...a) => { app.ran.push(a[1]); return { stdout: '{"display":1.25}' }; };
  for (const active of [true, true, false, false, true, true]) { app.active = active; rescale(view, cx); }
  await cx.done;
  assert.deepEqual([app.ran, app.shared["lens.display"]], [[["display"]], 1.25]);
});

test("lens.exe: names, cache, bad input, and the cleaner keeps what isn't its own", () => {
  const exe = path.join(MODS, "liquid-dock", "lens.exe"), root = fs.mkdtempSync(path.join(os.tmpdir(), "lens-")), dir = path.join(root, "backgrounds", "lens");
  const run = (pic, ...rest) => { const r = spawnSync(exe, [path.join(root, pic), ...rest], { encoding: "utf8" }); return { code: r.status, err: r.stderr, ...(r.status ? {} : JSON.parse(r.stdout)) }; };
  // A 2x2 picture.
  fs.writeFileSync(path.join(root, "a.bmp"), Buffer.from("424d46000000000000003600000028000000020000000200000001001800000000001000000000000000000000000000000000000000ff000000ff000000ff0000ffffff0000", "hex"));
  fs.writeFileSync(path.join(root, "bad.jpg"), "junk");
  const s = "10,10,200,60,20,20,40,3,0.07";
  try {
    const { display } = run("a.bmp", dir, "400", "300", "1", "7.77", s), at = [dir, "400", "300", "1", String(display)];
    assert.ok(display >= 1 && !fs.existsSync(dir)); // a wrong display scale makes nothing
    const one = run("a.bmp", ...at, s);
    assert.match(one.made[0].glass, /^[0-9a-f]{16}-[0-9a-f]{6}-[0-9a-f]{6}\.png$/);
    assert.match(one.made[0].edge, /^[0-9a-f]{16}\.png$/);
    assert.deepEqual(run("a.bmp", ...at, s).made, one.made);
    assert.notEqual(run("a.bmp", ...at, s.replace("10,10", "11,10")).made[0].glass, one.made[0].glass);
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith(".tmp")), []);
    for (const [pic, ...args] of [["gone.jpg", ...at, s], ["bad.jpg", ...at, s], ["a.bmp", dir, "1e9", "300", "1", "1", s], ["a.bmp", ...at], ["a.bmp", ...at, ...Array(17).fill(s)], ["a.bmp", root, ...at.slice(1), s]]) {
      const r = run(pic, ...args);
      assert.equal(r.code, 1); assert.ok(r.err.trim());
    }
    // One bad surface is left out, and a widget taller than the window or starting below it is fine.
    const mixed = run("a.bmp", ...at, "10,290,200,700,20,20,40,3,0.07", "10,10,200,99999,20,20,40,3,0.07", s);
    assert.deepEqual([mixed.code, mixed.made.map(Boolean), mixed.made[2]], [0, [true, false, true], one.made[0]]); assert.ok(mixed.err.trim());
    for (const f of fs.readdirSync(dir)) if (!Object.values(one.made[0]).includes(f)) fs.rmSync(path.join(dir, f));
    const old = new Date(Date.now() - 1e9), mine = Array.from({ length: 205 }, (_, i) => `${i.toString(16).padStart(16, "0")}.png`);
    for (const f of [...mine, "holiday.png", "0123.png"]) { fs.writeFileSync(path.join(dir, f), ""); fs.utimesSync(path.join(dir, f), old, old); }
    run("a.bmp", ...at, s);
    const left = fs.readdirSync(dir);
    assert.ok(left.includes("holiday.png") && left.includes("0123.png") && left.includes(one.made[0].glass));
    assert.equal(left.length, 202);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
