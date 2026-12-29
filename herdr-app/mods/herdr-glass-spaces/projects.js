// One list instead of two (layout props { projects: true }): each space with its live agents
// and their helpers under it. The space part (order, dragging, menu, git, machines) is main.js's.
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { PICKED, icon as sign, inks, mark as badge, tile } from "./mac.js";
import { agents, focused, layout, openOverlay, panes, run, setAgentOrder, setShared, shared, spaces, props, terminals, updates, window } from "herdr";

// Liquid Glass is roomier: [liquid, else].
const big = (a, b) => (props()?.liquid ? a : b);
// Liquid Dock's sidebar and lists look like the Mac's.
const mac = () => Boolean(props()?.sidebar || props()?.popup);

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
export const top = (list) => list.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);

// Light on a panel's top edge, strongest in the middle, clear of its round corners.
export const sheen = () => h_flex().absolute().top(0).left(18).right(18).h(1).children(Array.from({ length: 24 }, (_, i) => div().flex_1().h(1).bg("#ffffff" + Math.round(80 * Math.sin(Math.PI * (i + 0.5) / 24)).toString(16).padStart(2, "0"))));

// As in herdr-glass-agents: an agent's title without its status glyph, a tab's name if someone gave one.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();
function title(a, tab, alone) {
  const program = a.program?.name, live = clean(a.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((a.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== a.address && live !== program && !path && !live.includes("@") && live.toLowerCase() !== a.program?.key;
  if (alone && tab?.named && tab.name !== program) return tab.name;
  return telling ? live : program || a.address;
}

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  return m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

const icon = (p, size, color) => (!p?.icon ? null : p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none());

// What the list needs of the agents, read once per render.
export function read() {
  const all = terminals(), byAddress = new Map(all.map((x) => [x.address, x]));
  // The same proof as in dadanx.mjs: a label alone may sit on a shell Herdr brought back.
  const is = (x, label, file) => x?.state === "live" && x.labels?.[label] && x.argv?.some((v) => v.toLowerCase().replace(/\\/g, "/").endsWith(`/.dadanx/${file}`));
  const boss = all.find((x) => is(x, "dadanx.role", "system-prompt.md"));
  const list = agents().filter((a) => a.address !== boss?.address);
  const status = new Map(list.map((a) => [a.address, a.status]));
  // Live helpers of an agent, depth first. One without a pane isn't in agents(): its error means
  // it needs someone, and its done is its parent's news.
  const helpers = (address, depth = 1) => all.filter((k) => k.parent === address && k.state === "live").flatMap((k) => [
    { t: k, depth, status: status.get(k.address) ?? ({ error: "blocked", done: "idle" })[k.status] ?? k.status }, ...helpers(k.address, depth + 1)]);
  const kids = new Map(list.map((a) => [a.address, helpers(a.address)]));
  const nested = new Set([...kids.values()].flat().map((k) => k.t.address));
  const rows = list.filter((a) => a.pinned || !nested.has(a.address));
  const tabs = new Map(spaces().flatMap((s) => s.tabs).map((x) => [x.id, x]));
  const inTab = (id) => rows.filter((a) => a.tab === id).length;
  return {
    boss, kids, status, now: Date.now(), shown: focused()?.agent,
    pinned: rows.filter((a) => a.pinned), of: (space) => rows.filter((a) => a.space === space && !a.pinned),
    name: (a) => title(a, tabs.get(a.tab), inTab(a.tab) === 1),
    ours: (a) => Boolean(boss && is(byAddress.get(a.address), "dadanx.project", "project-agent.md")),
  };
}

// Shape first, color second: a spinner, "!", a dot, a ring.
export function mark(t, status) {
  const box = (el) => h_flex().size(16).flex_none().items_center().justify_center().child(el);
  if (status === "working") return box(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
  if (status === "blocked") return div().size(16).flex_none().rounded(5).bg(t.blocked).text_size(11).font_bold().text_color("#1a0d10").flex().items_center().justify_center().child("!");
  if (status === "done") return box(div().size(8).rounded(4).bg(t.done));
  return box(div().size(8).rounded(4).border(1.5).border_color(t.idle));
}
export const WORDS = { working: "Working", blocked: "Needs you", done: "Finished", idle: "Idle" };

// A tile's list closes on any release over it, but not on these small buttons'.
const still = (el) => (props()?.popup ? h_flex().flex_none().on_mouse_up("left", (_e, cx) => cx.stop_propagation()).child(el) : el);
const chevron = (t, id, open, count, toggle) => h_flex().id(id).h(26).min_w(26).px(4).mr(-5).gap(2).flex_none().items_center().justify_center().rounded(6).text_size(11).text_color(t.dim).cursor_pointer()
  .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(open ? "Fold" : "Unfold")
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); toggle(cx); })
  .when(!open, (el) => el.child(String(count))).child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11));

function fold(view, id, cx) {
  view.closed.has(id) ? view.closed.delete(id) : view.closed.add(id);
  if (mac()) return setShared("dock.closed", [...view.closed].slice(-200)); // a popup is a new copy each time
  try { localStorage.setItem("projects.closed", JSON.stringify([...view.closed].slice(-200))); } catch {}
  cx.notify();
}

// Small text on the selected row needs the lighter gray to stay readable (4.5:1).
const onSelected = (t, on) => (mac() ? inks(t, on) : on ? { ...t, dim: big(t.foreground, t.muted) } : t);

function agentRow(view, theme, data, a, space) {
  const t = onSelected(theme, a.focused);
  const kids = data.kids.get(a.address) ?? [], open = !view.closed.has(a.address);
  const waiting = kids.some((k) => k.status === "blocked");
  const pin = div().id(`pin-${a.address}`).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim)
    .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(a.pinned ? "Unpin" : "Pin to the top")
    .on_click((_e, cx) => { cx.stop_propagation(); run("terminal.pin", { terminal: a.address, pinned: !a.pinned }); view.over_agent = null; cx.notify(); })
    .child(svg(`mods/workspace-chrome/${a.pinned ? "pin-off" : "pin"}.svg`).size(13));
  // A folded helper that needs someone still shows.
  const seen = open ? kids : waiting ? kids.filter((k) => k.status === "blocked") : [];
  if (mac()) return macRows(view, theme, data, a, space, { t, kids, open, seen, pin });
  const row = h_flex().id(`agent-${a.address}`).h(big(32, 28)).pl(space ? big(10, 8) : big(22, 20)).pr(big(10, 8)).gap(8).flex_none().items_center().rounded(big(16, 10)).cursor_pointer()
    .when(a.focused, (el) => el.bg(t.selected)).hover((s) => s.bg(a.focused ? t.selected : t.hover)).active((s) => s.bg(t.selected))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_hover((on, cx) => { view.over_agent = on ? a.address : view.over_agent === a.address ? null : view.over_agent; cx.notify(); })
    .on_click(() => run("pane.focus", { pane: a.pane }))
    .child(icon(a.program, 14, t.muted) ?? div().size(14))
    .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(a.focused ? t.foreground : t.muted).child(space ? `${a.space_name} · ${data.name(a)}` : data.name(a)))
    .when(data.ours(a), (el) => el.child(div().id(`ours-${a.address}`).flex_none().tooltip("Run by Dadanx").child(svg("mods/dadanx/hub.svg").size(12).text_color(t.dim))))
    .when(a.address.includes("/"), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(a.address.split("/")[0])))
    .when(kids.length > 0, (el) => el.child(still(chevron(t, `kids-${a.address}`, open, kids.length, (cx) => fold(view, a.address, cx)))))
    .child(view.over_agent === a.address ? still(pin) : div().flex_none().text_size(11).text_color(t.dim).child(a.since ? duration(data.now - a.since) : ""))
    .child(div().id(`state-${a.address}`).tooltip(WORDS[a.status] ?? "").child(mark(t, a.status)));
  return [row, ...seen.map((k) => h_flex().id(`helper-${k.t.address}`).h(26).pl(20 + 22 * Math.min(k.depth, 3)).pr(8).gap(8).flex_none().items_center().rounded(10).cursor_pointer().text_size(12)
    .when(k.t.address === data.shown, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => run(data.status.has(k.t.address) ? "pane.focus" : "terminal.peek", { terminal: k.t.address }))
    .child(icon(k.t.program, 13, t.dim) ?? div().size(13))
    .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(k.t.name || k.t.template || k.t.program?.name || k.t.address))
    .child(mark(t, k.status)))];
}

// The same rows as the Mac draws them: the open one is blue, its state and time at the right.
const line = (id, on, pad) => h_flex().id(id).h(30).pl(pad).pr(10).gap(8).flex_none().items_center().rounded(8).cursor_pointer().bg(on ? PICKED : "#ffffff00").when(!on, (el) => el.hover((s) => s.bg("#ffffff17")));
const words = (s, on, bold) => div().flex_1().min_w(0).truncate().text_size(13).text_color("#ffffff").when(on || bold, (el) => el.font_weight(500)).child(s);
function macRows(view, theme, data, a, space, { t, kids, open, seen, pin }) {
  const hot = view.over_agent === a.address, face = (p, size) => icon(p, size, t.muted) ?? sign("terminal", size + 2, t.muted);
  const row = line(`agent-${a.address}`, a.focused, space ? 10 : 32)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_hover((on, cx) => { view.over_agent = on ? a.address : view.over_agent === a.address ? null : view.over_agent; cx.notify(); })
    .on_click(() => run("pane.focus", { pane: a.pane }))
    .child(face(a.program, 14)).child(words(space ? `${a.space_name}, ${data.name(a)}` : data.name(a), a.focused))
    .when(data.ours(a), (el) => el.child(div().id(`ours-${a.address}`).flex_none().tooltip("Run by Dadanx").child(sign("hub", 14, t.dim))))
    .when(a.address.includes("/"), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(a.address.split("/")[0])))
    .when(kids.length > 0 && (hot || !open), (el) => el.child(still(chevron(t, `kids-${a.address}`, open, kids.length, (cx) => fold(view, a.address, cx)))))
    .child(hot ? still(pin) : div().flex_none().text_size(11).text_color(t.dim).child(a.since ? duration(data.now - a.since) : ""))
    .children([badge(a.status)].filter(Boolean).map((el) => div().id(`state-${a.address}`).flex_none().tooltip(WORDS[a.status]).child(el)));
  return [row, ...seen.map((k) => line(`helper-${k.t.address}`, k.t.address === data.shown, 32 + 22 * Math.min(k.depth, 3))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click(() => run(data.status.has(k.t.address) ? "pane.focus" : "terminal.peek", { terminal: k.t.address }))
    .child(face(k.t.program, 13)).child(words(k.t.name || k.t.template || k.t.program?.name || k.t.address)).children([badge(k.status)].filter(Boolean)))];
}

// A space's line with its agents under it. `base` is main.js's draggable, right-clickable box.
export function project(view, base, { w, g, tree }, theme, data) {
  const mine = data.of(w.id), open = !view.closed.has(w.id);
  // One selection: the agent that has the keyboard, else its space.
  const on = w.active && !(open && mine.some((a) => a.focused)), t = onSelected(theme, on);
  if (mac()) {
    const hot = view.over_space === w.id, states = mine.flatMap((a) => [a.status, ...(data.kids.get(a.address) ?? []).map((k) => k.status)]);
    return base.flex_none().child(line(`row-${w.id}`, on, tree ? 26 : 10).on_hover((is, cx) => { view.over_space = is ? w.id : view.over_space === w.id ? null : view.over_space; cx.notify(); })
      .child(tile(w.name, 20, data.names)).child(div().flex_initial().min_w(48).truncate().text_size(13).text_color("#ffffff").when(on, (el) => el.font_weight(500)).child(w.name))
      .child(g ? view.gitTail(g, tree, w.name, t) : div().flex_1())
      .when(mine.length > 0 && hot, (el) => el.child(still(chevron(t, `fold-${w.id}`, open, mine.length, (cx) => fold(view, w.id, cx)))))
      .children(open ? [] : [badge(top(states), states.filter((s) => s === "blocked").length)].filter(Boolean)))
      .children(open ? mine.flatMap((a) => agentRow(view, theme, data, a)) : []);
  }
  return base.flex_none().rounded(10).pb(mine.length && open ? 4 : 0)
    .child(h_flex().h(big(36, 30)).pl(tree ? 22 : big(10, 8)).pr(big(10, 8)).gap(8).items_center().rounded(big(16, 10)).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(on ? t.selected : t.hover))
      .when(Boolean(tree), (el) => el.child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
      .child(div().flex_initial().min_w(48).truncate().text_size(big(14, 13)).when(w.active || big(true, false), (el) => el.font_semibold()).when(!w.active && !big(true, false), (el) => el.font_medium()).text_color(t.foreground).child(w.name))
      .child(g ? view.gitTail(g, tree, w.name, t) : div().flex_1())
      .when(mine.length > 0, (el) => el.child(still(chevron(t, `fold-${w.id}`, open, mine.length, (cx) => fold(view, w.id, cx)))))
      .when(mine.length > 0 && !open, (el) => el.child(mark(t, top(mine.map((a) => a.status))))))
    .children(open ? mine.flatMap((a) => agentRow(view, theme, data, a)) : []);
}

// On the rail: the space's number (alt-1 … 9), then its agents' icons with their status.
export function railProject(view, { w, i }, t, data) {
  const cell = (id, on, tip, go) => div().id(id).relative().w(32).h(28).flex_none().flex().items_center().justify_center().rounded(10).cursor_pointer()
    .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).tooltip(tip).on_click(go);
  return v_flex().items_center().gap(2).pb(6).flex_none()
    .child(cell(`rail-${w.id}`, w.active && !data.of(w.id).some((a) => a.focused), w.name, () => run("space.select", { id: w.id }))
      .on_mouse_down("right", () => view.menu(w))
      .text_size(12.5).text_color(w.active ? t.foreground : t.muted).when(w.active, (el) => el.font_semibold()).child(String(i + 1)))
    .children(data.of(w.id).map((a) => cell(`rail-${a.address}`, a.focused, `${w.name} · ${data.name(a)} · ${WORDS[a.status] ?? ""}`, () => run("pane.focus", { pane: a.pane }))
      .child(icon(a.program, 14, t.muted) ?? div().size(14)).child(mark(t, a.status))));
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const found = find(child, id); if (found) return found; }
  return null;
}
function foldSidebar(rail) {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!rail) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !rail);
  run("layout.resize", { id: "sidebar", px: rail ? shared("sidebar.width") ?? 268 : window()?.platform === "macos" ? 76 : big(76, 48) });
}

export const openAppearance = () => openOverlay({ mod: "herdr-glass-bg", kind: "window", key: "appearance", width: 580 });
export function panel(view, t, rail, list, data) {
  const button = (id, art, tip, go) => div().id(id).size(28).flex_none().flex().items_center().justify_center().rounded(10).text_color(t.muted).cursor_pointer()
    .hover((s) => s.bg(t.hover).text_color(t.foreground)).active((s) => s.bg(t.selected)).tooltip(tip).on_click(go)
    .child(svg(`mods/herdr-glass-chrome/${art}.svg`).size(15));
  const fresh = Boolean(updates().app.ready);
  const buttons = [
    div().relative().child(button("settings", "settings", fresh ? "Settings: an update is ready" : "Settings", () => run("app.settings"))).when(fresh, (el) => el.child(div().absolute().top(4).right(4).size(6).rounded(3).bg(t.accent))),
    button("appearance", "palette", "Appearance", () => (big(true, false) ? openAppearance() : run("mod.open", { name: "herdr-glass-bg" }))),
    button("machine", "server", "Add machine", () => run("mod.open", { name: "machine-add" })),
  ];
  const pinned = rail ? [] : data.pinned.flatMap((a) => agentRow(view, t, data, a, true));
  const order = [...data.pinned, ...spaces().flatMap((s) => data.of(s.id))];
  if (!props()?.popup) setAgentOrder(order.map((a) => a.address));
  const add = button("space-new", "plus", "New space", () => run("space.new"));
  const side = button("sidebar-toggle", "sidebar", rail ? "Widen the sidebar" : "Narrow the sidebar", () => foldSidebar(rail));
  const go = button("search", "search", "Go to a space or tab", () => run("mod.open", { name: "picker" }));
  const head = rail
    ? v_flex().pt(8).pb(4).gap(2).items_center().flex_none().child(side).child(add)
    : h_flex().h(big(38, 44)).pl(big(18, 16)).pr(big(10, 8)).gap(2).flex_none().items_center().child(div().flex_1().text_size(big(12.5, 15)).font_semibold().text_color(big(t.muted, t.foreground)).child("Projects")).child(go).child(add).when(!props()?.popup, (el) => el.child(side));
  const foot = rail ? v_flex().py(8).gap(2).items_center().flex_none().children(buttons) : h_flex().h(big(52, 44)).px(big(12, 8)).gap(4).flex_none().items_center().children(buttons);
  return {
    head, foot, before: pinned,
    // Pinned agents come first in the list, under their own small heading.
    pinned: pinned.length ? [h_flex().h(24).px(8).flex_none().items_center().text_size(11).font_medium().text_color(t.dim).child("Pinned"), ...pinned, div().h(8).flex_none()] : [],
  };
}
