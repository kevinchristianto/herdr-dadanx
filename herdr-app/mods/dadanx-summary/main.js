// Summary: what runs now, limits, cost, and where each project stands.
// Statuses are live from Herdr; the rest comes from `dadanx summary`, read once a minute
// while this is on screen and shortly after an agent changes state.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, exec, home, layout, panes, props, run, spaces, terminals, theme, window } from "herdr";
import { glass } from "./glass.js";
import { panel } from "./dock.js";
import { widgets } from "./widgets.js";
import { onGlass } from "./liquid-glass.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const DAY = 86400000;
// The same proof as in dadanx.mjs: a label alone may sit on a shell Herdr brought back.
const started = (x, file) => x.argv?.some((v) => v.toLowerCase().replace(/\\/g, "/").endsWith(`/.dadanx/${file}`));
const FROM = { report: "last report", recap: "session recap", session: "last session", commit: "last commit" };
const SOURCE = { report: "reported", recap: "session recap", session: "last session", commit: "last commit" };
const low = (s) => (s ?? "").replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
const short = (s, n) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, "").replace(/[\s,;:.]+$/, "")}…` : s);
const usd = (n) => (n >= 100 ? `$${Math.round(n)}` : `$${n.toFixed(2)}`);

function age(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  return m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`;
}
function left(ms) {
  const m = Math.ceil(ms / 60000);
  if (m <= 0) return "has reset";
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return `resets in ${d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`}`;
}

export default class Summary extends View {
  init(_props, cx) {
    this.data = null;
    this.error = null;
    this.open = new Set();
    this.scrolled = 0;
    this.old = false; // the projects idle for over 30 days
    if (checking()) return;
    cx.timer.every(3000, (cx) => {
      const node = find(layout(), "summary");
      if (this.loading || !window()?.visible || !node || node.hidden) return;
      const now = agents().map((a) => `${a.address}${a.status === "done" ? "idle" : a.status}`).join();
      if (now !== this.seen || Date.now() - (this.asked ?? 0) > 60000) { this.seen = now; this.refresh(cx); }
    });
    this.refresh(cx);
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    this.asked = Date.now();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("node", [`${home()}/.dadanx/dadanx.mjs`, "summary"], { timeout: 90000 });
        if (r.code !== 0) throw new Error(r.stderr.trim() || "dadanx summary failed");
        this.data = JSON.parse(r.stdout);
        this.error = null;
      } catch (e) { this.error = String(e.message ?? e).slice(0, 200); }
      this.loading = false;
      cx.notify();
    });
  }

  mark(t, status) {
    if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    if (status === "done") return div().size(7).mx(3).flex_none().rounded(4).bg(t.done);
    return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
  }

  card(t, title, note) {
    return v_flex().flex_none().p(12).gap(8).rounded(10).bg(t.raised)
      .child(h_flex().justify_between().gap(8).text_size(11.5).text_color(t.dim)
        .child(div().flex_none().child(title)).when(Boolean(note), (el) => el.child(div().min_w(0).truncate().child(note))));
  }

  now(t, list, cards) {
    const count = (...s) => list.filter((a) => s.includes(a.status)).length;
    const stat = (n, label, color) => v_flex().flex_1()
      .child(div().text_size(18).font_semibold().text_color(n ? color : t.dim).child(String(n)))
      .child(div().text_size(11).text_color(t.dim).child(label));
    // An agent that asked a question through its report is idle, but waits for the user.
    const asking = cards.filter((c) => c.status === "blocked" && !c.agents.some((a) => a.status === "blocked"));
    const active = cards.filter((c) => c.agents.length).length;
    return this.card(t, "Now", `${active} active ${active === 1 ? "project" : "projects"}`)
      .child(h_flex().gap(8)
        .child(stat(count("working"), "Working", t.working))
        .child(stat(count("blocked") + asking.length, "Needs you", t.blocked))
        .child(stat(count("idle", "done") - asking.filter((c) => c.agents.length).length, "Idle", t.foreground)));
  }

  limits(t, limits, now) {
    const stale = limits && now - limits.at > 600000;
    const card = this.card(t, this.data.limitsCoverWsl ? "Limits" : "Limits · Windows account", limits ? (stale ? `last known, ${age(now - limits.at)}` : null) : null);
    if (!limits) return card.child(div().text_size(12).text_color(t.muted).child("No data yet. It appears after a Claude session has shown its status line."));
    const bar = (label, l) => {
      const over = l.resetAt && l.resetAt <= now;
      const used = Math.max(0, Math.min(100, l.used));
      return v_flex().gap(5)
        .child(h_flex().justify_between().text_size(12)
          .child(div().text_color(t.foreground).child(over ? label : `${label} ${Math.round(l.used)}%`))
          .child(div().text_color(t.dim).child(l.resetAt ? left(l.resetAt - now) : "")))
        .child(div().h(5).w_full().rounded(3).bg(t.hover)
          .when(!over && used > 0, (el) => el.child(div().h(5).rounded(3).w(`${used}%`).bg(used >= 90 ? t.blocked : used >= 70 ? t.working : t.accent))));
    };
    return card.when(Boolean(limits.session), (el) => el.child(bar("Session", limits.session)))
      .when(Boolean(limits.weekly), (el) => el.child(bar("Weekly", limits.weekly)));
  }

  cost(t, cost) {
    const stat = (n, label) => v_flex().flex_1()
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child(usd(n)))
      .child(div().text_size(11).text_color(t.dim).child(label));
    const unknown = Object.entries(cost.unpriced);
    return this.card(t, "Cost", "estimate at API prices, not a bill")
      .child(h_flex().gap(8).child(stat(cost.today, "Today")).child(stat(cost.week, "7 days")).child(stat(cost.month, "This month")))
      .when(unknown.length > 0, (el) => el.child(div().text_size(11).text_color(t.blocked).child(`Not counted, no known price: ${unknown.map(([m, n]) => `${m} (${n} replies)`).join(", ")}`)));
  }

  // Each project with its live agents and the space it is in now.
  cards(list) {
    const labels = new Map(terminals().map((x) => [x.address, started(x, "project-agent.md") ? x.labels ?? {} : {}]));
    const ps = panes(), sp = spaces();
    return this.data.projects.map((p) => {
      const here = (pane) => !p.wsl && pane?.cwd && low(pane.cwd) === low(p.folder);
      const mine = list.filter((a) => {
        const l = labels.get(a.address);
        return l?.["dadanx.project"] ? l["dadanx.project"] === p.key : here(ps.find((x) => x.pane === a.pane));
      });
      const spaceOf = (tab) => sp.find((s) => s.tabs.some((x) => x.id === tab));
      const space = mine[0]?.space ?? spaceOf(ps.find(here)?.tab)?.id ?? sp.find((s) => p.space && s.name.toLowerCase() === p.space.toLowerCase())?.id ?? null;
      const status = mine.reduce((top, a) => ((RANK[a.status] ?? 0) > (RANK[top] ?? 0) ? a.status : top), null);
      return { ...p, agents: mine, space, status: p.question && status !== "working" ? "blocked" : status };
    }).sort((a, b) => (b.status === "blocked") - (a.status === "blocked") || b.lastAt - a.lastAt);
  }

  project(t, p, now) {
    const id = `${p.wsl ?? ""}${p.folder}`;
    const open = this.open.has(id);
    const m = p.milestone;
    const git = [p.branch, p.dirty ? `${p.dirty} uncommitted` : null].filter(Boolean).join(" · ");
    const more = (label, text, color = t.muted) => v_flex().gap(1)
      .child(div().text_size(11).text_color(t.dim).child(label)).child(div().text_size(12).text_color(color).child(text));
    // WSL is read only while it runs.
    const stale = p.wsl && now - p.readAt > 600000;
    return v_flex().id(`project-${id}`).flex_none().p(12).gap(6).rounded(10).bg(t.raised)
      .when(Boolean(p.space), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => run("space.select", { id: p.space })))
      .when(!p.space, (el) => el.tooltip("No open space"))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(p.name))
        .when(Boolean(p.status), (el) => el.child(this.mark(t, p.status)))
        .child(div().id(`more-${id}`).size(20).flex_none().flex().items_center().justify_center().rounded(5).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(open ? "Show less" : "Show last prompt and commit")
          .on_click((_e, cx) => { cx.stop_propagation(); open ? this.open.delete(id) : this.open.add(id); cx.notify(); })
          .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(12))))
      .child(m ? div().text_size(12).text_color(t.foreground).child(open ? m.text : short(m.text, 120)) : div().text_size(12).text_color(t.dim).child("No milestone yet"))
      .when(Boolean(p.next), (el) => el.child(div().text_size(12).text_color(t.muted).child(`Next: ${open ? p.next : short(p.next, 90)}`)))
      .when(open && Boolean(p.question), (el) => el.child(more("Open question", p.question, t.blocked)))
      .when(open && Boolean(p.prompt), (el) => el.child(more("Last prompt", p.prompt)))
      .when(open && Boolean(p.commit), (el) => el.child(more(`Last commit, ${age(now - (p.commit?.at ?? 0))}`, p.commit?.text ?? "")))
      .child(h_flex().gap(8).justify_between().text_size(11).text_color(t.dim)
        .child(div().min_w(0).truncate().child([m ? `${SOURCE[m.source]} ${age(now - m.at)}` : null, git].filter(Boolean).join(" · ")))
        .child(div().flex_none().child(`${usd(p.cost7)} / 7d`)))
      .when(stale, (el) => el.child(div().text_size(11).text_color(t.dim).child(`WSL is off: read ${age(now - p.readAt)}`)));
  }

  render() {
    const t = theme();
    const now = Date.now();
    const boss = terminals().find((x) => x.state === "live" && x.labels?.["dadanx.role"] === "orchestrator" && started(x, "system-prompt.md"))?.address;
    const list = agents().filter((a) => a.address !== boss);
    const cards = this.data ? this.cards(list) : [];
    if (props()?.dock) return panel(this, { data: this.data, error: this.error, list, cards, now, age, left, usd, short, source: FROM });
    if (props()?.liquid) return widgets(this, onGlass(t), { data: this.data, error: this.error, list, cards, now, age, left, usd, short, source: FROM });
    if (props()?.glass) return glass(this, t, { data: this.data, error: this.error, list, cards, now, age, left, usd, short, source: FROM });
    const fresh = cards.filter((c) => c.agents.length || now - c.lastAt < 30 * DAY), old = cards.filter((c) => !fresh.includes(c));
    return v_flex().size_full().min_h(0).bg(t.chrome)
      .child(h_flex().h(42).pl(16).pr(8).flex_none().items_center().gap(8)
        .child(div().flex_1().text_size(13).font_semibold().text_color(t.foreground).child("Summary"))
        .child(div().id("summary-close").size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Hide Summary").on_click(() => run("layout.hide", { id: "summary" }))
          .child(svg("mods/herdr-glass-chrome/x.svg").size(14))))
      .child(v_flex().id("summary-list").flex_1().min_h(0).px(8).pb(8).gap(8).overflow_y_scrollbar()
        .when(Boolean(this.error), (el) => el.child(div().p(12).rounded(10).bg(t.raised).text_size(12).text_color(t.blocked).child(`Could not refresh: ${this.error}`)))
        .when(!this.data && !this.error, (el) => el.child(div().p(12).text_size(12).text_color(t.dim).child("Reading your sessions…")))
        .when(Boolean(this.data), (el) => el
          .child(this.now(t, list, cards))
          .child(this.limits(t, this.data.limits, now))
          .child(this.cost(t, this.data.cost))
          .children(fresh.map((p) => this.project(t, p, now)))
          .when(old.length > 0, (el) => el.child(h_flex().id("summary-old").h(28).px(12).gap(6).flex_none().items_center().text_size(11.5).text_color(t.dim).cursor_pointer()
            .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.old = !this.old; cx.notify(); })
            .child(`Idle for over 30 days (${old.length})`).child(svg(`mods/workspace-chrome/chevron-${this.old ? "down" : "right"}.svg`).size(11))))
          .children(this.old ? old.map((p) => this.project(t, p, now)) : [])));
  }
}
