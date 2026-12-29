// Liquid Dock's projects. As a Dock (layout props { dock: true }): Dadanx, a tile per project and the app's own
// buttons on one piece of glass, at the bottom, the top or the left. As a Mac sidebar (props { sidebar: true }).
// The reading, order, dragging and git are main.js's; the sidebar, the list a tile opens (props { popup: "project" })
// and the whole list (props { popup: "all" }) draw projects.js's rows.
import { div } from "gpui-kit";
import { Popup, h_flex, v_flex } from "gpui-base";
import { agents, closeOverlay, openOverlay, props, run, setAgentOrder, shared, spaces, updates } from "herdr";
import { px, screen, zoom } from "./liquid-glass.js";
import { surfaces } from "./lens.js";
import { BLUE, FAINT, GREEN, PICKED, badge, chosen, hub, icon, lights, names, spinner, still, stop, text, tile, toggle } from "./mac.js";
import { outside } from "./main.js";
import { WORDS, openAppearance, project, top } from "./projects.js";
import { EDGE, NAME, PAD, TILES } from "./settings.js";

const SMALL = 32, ENDS = 14, GAP = 10, RULE = 12, BUTTON = 40, WIDER = 14; // a name may be WIDER than its tile
/** The Dock's measures for `n` projects in `room` px along it; `up`: a column. If they don't fit, names give way first, then tiles shrink, then the projects scroll. */
export function measures(n, room, { size, names }, buttons = 4, up = false) {
  const fit = (s, named) => {
    // Along the Dock a named tile takes its name's width, or down a column its name's height.
    const cell = s + (named ? (up ? NAME : WIDER) : 0), gap = named && !up ? 4 : GAP, all = n ? n * cell + (n - 1) * gap : 0;
    const rest = ENDS + cell + 2 * RULE + 1 + (n ? 2 * RULE + 1 : 0) + buttons * BUTTON + 4;
    return { s, named, cell, gap, rest, strip: all, long: rest + all, scroll: false };
  };
  const ways = names === "always" ? [fit(TILES[size], true)] : [];
  for (let s = TILES[size]; s >= SMALL; s -= 2) ways.push(fit(s, false));
  const m = ways.find((x) => x.long <= room);
  if (m) return m;
  // A half tile at the end tells that there are more.
  const last = ways.at(-1), step = last.cell + GAP, strip = Math.max(1.5, Math.floor((room - last.rest) / step - 0.5) + 0.5) * step - GAP / 2;
  return { ...last, strip, long: last.rest + strip, scroll: true };
}

/** What tells projects with the same name apart: their folder, or the branch where that is the same too. */
export function apart(rows) {
  const same = (a, b) => a.w.name.toLowerCase() === b.w.name.toLowerCase() && (a.w.machine ?? null) === (b.w.machine ?? null);
  const folder = (r) => (r.w.folder ?? "").split(/[\\/]/).filter(Boolean).slice(-2).join("/");
  return rows.map((r) => {
    const twins = rows.filter((x) => x !== r && same(x, r));
    if (!twins.length) return null;
    return twins.some((x) => folder(x) === folder(r)) ? [folder(r), r.g?.branch].filter(Boolean).join(" · ") : folder(r);
  });
}

// On a tile's corner. A number for what waits, a spinner, a check: shape first, color second.
function corners(status, n) {
  const at = (el, off) => div().absolute().top(-off).right(-off).child(el), round = (bg) => div().size(17).rounded(9).bg(bg).flex().items_center().justify_center();
  if (status === "working") return at(round("#2a2a2ee6").child(spinner(13, "#ffffff")), 4);
  if (status === "blocked") return at(badge(n, 19), 5);
  if (status === "done") return at(round(GREEN).child(icon("check", 13)), 4);
  return null;
}
/** Who is in a project, its state, and how many wait for an answer. */
function crew(data, id) {
  const mine = [...data.pinned.filter((a) => a.space === id), ...data.of(id)], states = mine.flatMap((a) => [a.status, ...(data.kids.get(a.address) ?? []).map((k) => (k.status === "blocked" ? "blocked" : null))]);
  return { mine, status: top(states), waits: states.filter((s) => s === "blocked").length };
}
const spot = (x, y) => ({ x: x * zoom(), y: y * zoom() }); // overlays are placed in window pixels
/** Where the Dock is: its corner, and the point its lists stand at for a tile whose middle is `mid` along it. */
function place(s, m, wide, high) {
  const full = screen(), sum = px("summary");
  if (s.dock === "left") return { x: EDGE, y: Math.round((full.h - m.long) / 2), list: (mid, h) => spot(EDGE + wide + 10, Math.max(8, Math.min(full.h - h - 8, mid - 60))) };
  const x = Math.round((s.summary === "left" ? sum : 0) + (full.w - sum - m.long) / 2), y = s.dock === "top" ? EDGE : full.h - EDGE - high;
  return { x, y, list: (mid, h, w = LIST) => spot(Math.max(8, Math.min(full.w - w - 8, mid - w / 2)), s.dock === "top" ? y + high + 10 : y - 10 - h) };
}
const LIST = 320, MENU_W = 220, MENU_H = 143;
/** A tile's menu, at the Dock where `at` is given (over it, the menu stands on the room's lower end), else at the pointer. */
export const openMenu = (tab, target, at) => openOverlay({ mod: "liquid-dock", kind: "popup", frame: "none", width: MENU_W, ...(at && { height: MENU_H, at }), props: { tab, target, ...(at && { room: MENU_H, low: chosen().dock === "bottom" }) } });

export function dock(view, rows, data) {
  setAgentOrder([...data.pinned, ...spaces().flatMap((s) => data.of(s.id))].map((a) => a.address));
  const s = chosen(), up = s.dock === "left", full = screen(), which = apart(rows), others = view.machines.length + Object.keys(view.reconnecting).length > 0;
  const m = measures(rows.length, (up ? full.h : full.w - px("summary")) - 2 * EDGE, s, others ? 5 : 4, up), t = m.s, thick = t + 2 * PAD + (m.named ? NAME : 0);
  const [w, h] = up ? [t + 2 * PAD, m.long] : [m.long, thick], at = place(s, m, w, h), r = Math.round((t + 2 * PAD) * 0.31);
  const light = surfaces("projects", [{ id: "dock", kind: m.named ? "named" : "dock", x: at.x, y: at.y, w, h, r }])("dock"), ink = light ? "#ffffff" : "#10121a", rule = `${ink}40`;
  view.upright = up;
  // Opening a tile's list or menu makes the tile report the pointer again, but not when it leaves: that report doesn't count.
  const quiet = (cx) => { view.quiet = Date.now(); view.hot = null; cx.notify(); };
  const hover = (key) => (on, cx) => { view.hot = on && !(Date.now() - view.quiet < 500) ? key : view.hot === key ? null : view.hot; cx.notify(); };
  const above = []; // the name of the tile under the pointer; a Popup is drawn over the terminal too
  const label = (say, mid) => above.push((up ? Popup.new("dock-name", div().size(1)).absolute().top(mid).left(w + 8).anchor("left_center")
    : s.dock === "top" ? Popup.new("dock-name", div().size(1)).absolute().left(mid).top(h + 8).anchor("top_center") : Popup.new("dock-name", div().size(1)).absolute().left(mid).top(-9).anchor("bottom_center"))
    .content(div().h(26).px(11).max_w(320).rounded(8).bg("#2a2a2ef5").border(0.5).border_color("#ffffff33").shadow_md().flex().items_center().child(text(say, 13).truncate())));
  const [cw, ch] = up ? [t, m.cell] : [m.cell, t + (m.named ? NAME : 0)];
  const box = (key, face, name, { live, status, waits = 1, say }) => div().id(key).role("button").accessibility_label(say).relative().w(cw).h(ch).flex_none().cursor_pointer()
    .on_hover(hover(key)).on_mouse_down("left", stop)
    .child(div().absolute().left((cw - t) / 2).top(0).size(t).active((e) => e.opacity(0.75)).child(face).children([corners(status, waits)].filter(Boolean)))
    .when(m.named, (el) => el.child(div().absolute().left(up ? -PAD + 2 : 0).top(t + 1).w(up ? cw + 2 * PAD - 4 : cw).flex().justify_center().child(text(name, 11, ink).max_w(up ? cw + 2 * PAD - 4 : cw).truncate().line_height("14px"))))
    // A dot at the edge of the screen's side: agents run here.
    .when(live, (el) => el.child(div().absolute().size(4).rounded(2).bg(ink).when(up, (d) => d.left(-7).top(t / 2 - 2)).when(!up, (d) => d.left(cw / 2 - 2).top(s.dock === "top" ? -7 : ch + 3))));
  const line = () => div().flex_none().bg(rule).when(up, (el) => el.h(1).w(t - 12).my(RULE)).when(!up, (el) => el.w(1).h(t - 12).mx(RULE));
  const button = (id, art, tip, go) => div().id(id).role("button").accessibility_label(tip).relative().size(BUTTON).flex_none().flex().items_center().justify_center().rounded(BUTTON / 2).cursor_pointer()
    .hover((e) => e.bg(`${ink}1f`)).active((e) => e.opacity(0.7)).tooltip(tip).on_mouse_down("left", stop).on_click(go).child(icon(art, 23, ink));

  const me = data.boss && agents().find((a) => a.address === data.boss.address), first = ENDS + m.cell + 2 * RULE + 1; // where the projects start
  const mid = (i) => first + i * (m.cell + m.gap) + (up ? t : m.cell) / 2 - (m.scroll ? view.scroll.offset()[up ? "y" : "x"] : 0);
  if (view.hot === "dock-dadanx") label(`Dadanx, ${(me ? WORDS[me.status] ?? "Starting" : data.boss ? "Starting" : "off").toLowerCase()}`, ENDS + (up ? t : m.cell) / 2);
  const start = up ? at.y : at.x;
  view.atDock = (id) => at.list(start + mid(rows.findIndex((x) => x.w.id === id)), MENU_H, MENU_W);
  const all = names();
  const tiles = rows.map((row, i) => {
    const { w: p } = row, key = `dock-${p.id}`, { mine, status, waits } = crew(data, p.id);
    const say = [p.name, which[i], p.machine, status && status !== "idle" ? WORDS[status] : null].filter(Boolean).join(" · ");
    if (view.hot === key && view.pressed === null) label(say, mid(i));
    const el = box(key, tile(p.name, t, all), p.name, { live: mine.length > 0, status, waits, say });
    return view.draggable(el.on_mouse_down("right", (_e, cx) => quiet(cx)).on_mouse_up("left", (_e, cx) => quiet(cx)), p, row.i, { accent: ink },
      () => openOverlay({ mod: "herdr-glass-spaces", kind: "popup", frame: "none", width: LIST, height: allHigh(), at: at.list(start + mid(i), allHigh()), props: { popup: "project", space: p.id } }));
  });
  // Bring the shown project into view when it, or its place, changes.
  const shown = rows.findIndex((x) => x.w.active), key = `${rows[shown]?.w.id} ${shown} ${m.scroll}`;
  if (m.scroll && shown >= 0 && view.revealed !== key) view.scroll.scroll_to_item(shown);
  view.revealed = key;
  const lane = (el) => (up ? el.flex_col() : el).flex().items_center();
  // The strip is as thick as the Dock, so badges and dots aren't cut.
  const strip = lane(div().id("dock-projects").relative().flex_none().gap(m.gap)).when(!m.scroll, (el) => el.when(up, (e) => e.h(m.strip)).when(!up, (e) => e.w(m.strip)))
    .when(m.scroll && !up, (el) => el.w(m.strip).h(h).overflow_x_scroll().track_scroll(view.scroll)).when(m.scroll && up, (el) => el.h(m.strip).w(w).overflow_y_scroll().track_scroll(view.scroll)).children(tiles);
  const boss = box("dock-dadanx", hub(t, Boolean(data.boss)), "Dadanx", { live: Boolean(data.boss), status: me?.status, say: "Dadanx" }).on_click(() => run("dadanx.open"))
    .on_mouse_down("right", (_e, cx) => { quiet(cx); openMenu("dadanx", { on: Boolean(data.boss) }, at.list(start + ENDS + (up ? t : m.cell) / 2, MENU_H, MENU_W)); });
  const update = Boolean(updates().app.ready);
  // The glass seen from this block's own corner.
  const left = at.x - (!up && s.summary === "left" ? px("summary") : 0), under = !up && s.dock === "bottom" ? px("projects") - EDGE - h : at.y;
  return still(div().relative().size_full()).on_mouse_up("left", (_e, cx) => { view.pressed = null; cx.notify(); }).on_window_mouse_up("left", (e, cx) => view.dropped(e, cx))
    // A tile that moved away from under the pointer (a new project, a resize) doesn't report that it left.
    .on_window_mouse_move((e, cx) => { if (view.hot && outside(e)) { view.hot = null; cx.notify(); } })
    .child(lane(div().absolute().left(left).top(under).w(w).h(h).when(up, (el) => el.pt(ENDS)).when(!up, (el) => el.pl(ENDS)))
      .child(boss).child(line()).when(rows.length > 0, (el) => el.child(strip).child(line()))
      .child(button("dock-new", "plus", "New Project", () => run("space.new")))
      .child(button("dock-search", "search", "Go to a project or tab", () => run("mod.open", { name: "picker" })))
      .when(others, (el) => el.child(button("dock-machines", "terminal", "All Projects and Machines", everything)))
      .child(button("dock-look", "look", "Appearance", openAppearance))
      .child(button("dock-settings", "gear", update ? "Settings: an update is ready" : "Settings", () => run("app.settings"))
        .when(update, (el) => el.child(div().absolute().top(6).right(6).size(8).rounded(4).bg(BLUE))))
      .children(above));
}
// The whole list, in the middle of the window.
const everything = () => openOverlay({ mod: "herdr-glass-spaces", kind: "popup", frame: "none", width: LIST, height: allHigh(), at: spot(screen().w / 2 - LIST / 2, (screen().h - allHigh()) / 2), props: { popup: "all", projects: true } });
// The most a list may be.
export const allHigh = () => Math.min(560, screen().h - 140);

/** A line in the Mac sidebar and in its lists that does one thing. */
const action = (id, art, say, go, tint = "#ffffffd9") => h_flex().id(id).role("button").accessibility_label(say).h(30).px(10).gap(8).flex_none().items_center().rounded(8).cursor_pointer()
  .hover((e) => e.bg("#ffffff17")).active((e) => e.bg("#ffffff26")).on_mouse_down("left", stop).on_click(go).child(icon(art, 18, tint)).child(text(say, 13));

/** One project's agents and helpers, at its tile. */
export function popover(view, t, rows, data) {
  const r = rows.find((x) => x.w.id === props().space), done = () => closeOverlay(props().overlay), below = chosen().dock !== "bottom";
  // Pinned agents have their own part in the whole list; here they lead their project's.
  const all = { ...data, of: (id) => [...data.pinned.filter((a) => a.space === id), ...data.of(id)] }, none = r && !all.of(r.w.id).length;
  const rest = div().id("project-list-rest").flex_1().min_h(0).on_mouse_down("left", done);
  // Any click but on an arrow or a pin (projects.js stops it) has gone somewhere: the list closes.
  // It is as high as its rows, and stands at the Dock. Too many rows scroll, the actions stay.
  const list = v_flex().id("project-list").flex_initial().min_h(0).w_full().p(6).rounded(12).border(1).border_color("#ffffff26").shadow_lg().bg(t.popover).on_mouse_up("left", done)
    .child(v_flex().id("project-list-rows").flex_initial().min_h(0).overflow_y_scrollbar().child(r ? project(view, v_flex().relative().id("project-list-space").on_click(() => run("space.select", { id: r.w.id })).on_mouse_down("right", () => view.menu(r.w)), { ...r, tree: null }, t, all)
      : text("This project is closed.", 13, FAINT).px(10).py(8))
    .when(Boolean(none), (el) => el.child(text("No agent is running here.", 12, FAINT).px(10).pb(6))))
    .child(div().h(1).mx(10).my(5).flex_none().bg(t.border))
    .child(action("project-list-new", "plus", "New Tab or Agent", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
    .child(action("project-list-all", "sidebar", "All Projects and Machines", everything));
  return v_flex().h(allHigh()).w_full().when(!below, (el) => el.child(rest)).child(list).when(below, (el) => el.child(rest));
}

/** The Mac sidebar: window buttons, Dadanx with its switch, the projects, and the app's own rows. `list`: main.js's rows. */
export function sidebar(view, t, list, data) {
  view.atDock = null;
  const me = data.boss && agents().find((a) => a.address === data.boss.address), busy = shared("dadanx.busy"), to = busy && Date.now() - busy.at < 90000 ? busy.to : null, on = Boolean(data.boss);
  const state = to ? (to === "on" ? "Starting…" : "Stopping…") : !on ? "Off" : { working: "Working", blocked: "Needs you", done: "New reply" }[me?.status] ?? "Ready", update = Boolean(updates().app.ready);
  setAgentOrder([...data.pinned, ...spaces().flatMap((s) => data.of(s.id))].map((a) => a.address));
  const small = (id, art, tip, go) => div().id(id).role("button").accessibility_label(tip).tooltip(tip).size(24).flex_none().flex().items_center().justify_center().rounded(7).cursor_pointer().hover((s) => s.bg("#ffffff1a")).on_mouse_down("left", stop).on_click(go).child(icon(art, 15, "#ffffffb8"));
  return { head: v_flex().flex_none()
    .child(h_flex().id("sidebar-top").h(52).pl(20).pr(9).items_center().justify_between().child(lights(view))
      .child(div().id("sidebar-hide").role("button").accessibility_label("Hide Sidebar").tooltip("Hide Sidebar").size(30).flex().items_center().justify_center().rounded(8).cursor_pointer().hover((s) => s.bg("#ffffff1a")).on_mouse_down("left", stop).on_click(() => run("layout.hide", { id: "projects" })).child(icon("sidebar", 20, "#ffffffd0"))))
    .child(h_flex().id("dadanx-open").role("button").accessibility_label("Dadanx").h(36).mx(10).px(10).mb(14).gap(8).items_center().rounded(8).cursor_pointer().bg(me?.focused ? PICKED : "#ffffff00").hover((s) => s.bg(me?.focused ? PICKED : "#ffffff17"))
      .tooltip(on ? "Open the chat with Dadanx" : "Turn Dadanx on and open the chat").on_mouse_down("left", stop).on_click(() => run("dadanx.open"))
      .child(hub(20, on)).child(text("Dadanx", 13).flex_none().font_weight(600)).child(text(state, 13, me?.focused ? "#ffffff" : FAINT).flex_1().min_w(0).truncate())
      .child(toggle("dadanx-switch", on, on ? "Turn Dadanx off. Project agents keep running." : "Turn Dadanx on", () => run("dadanx.toggle"), Boolean(to))))
    .child(h_flex().h(20).mb(2).pl(20).pr(16).items_center().child(text("Projects", 11, FAINT).flex_1().font_weight(600)).child(small("space-new", "plus", "New Project", () => run("space.new")))),
  foot: v_flex().flex_none().px(10).pt(6).pb(10).child(action("appearance", "look", "Appearance", openAppearance, "#64a8ff")).child(action("settings", "gear", update ? "Settings (update ready)" : "Settings", () => run("app.settings"), "#b0b0b8")) };
}
