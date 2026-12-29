// The top of Liquid Dock's Mac window (layout props { dock: true }): the toolbar, and the tab bar while there
// is more than one tab. Empty places drag the window; a double click there zooms it.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, home, openOverlay, panes, run, setShared, shared } from "herdr";
import { node, px, screen } from "./liquid-glass.js";
import { FAINT, chosen, corner, icon, lights, look, mark, still, stop, text, tile } from "./mac.js";
import { TABS, TOOLBAR, column, frame } from "./settings.js";

const folder = (cwd) => { const p = (cwd ?? "").replace(/\\/g, "/"), h = home().replace(/\\/g, "/"); return p === h ? "~" : p.startsWith(`${h}/`) ? `~${p.slice(h.length)}` : p; };
// Dark toolbar glass, as in the Mac's own apps: a soft fill, brighter on top, and a thin light rim.
const capsule = () => h_flex().relative().h(36).flex_none().items_center().rounded(18).bg("#ffffff17").border(0.5).border_color("#ffffff33").shadow_sm()
  .child(div().absolute().top(0).left(17).right(17).h(1).bg("#ffffff1f"));
const button = (id, art, tip, go, on = false) => div().id(id).role("button").accessibility_label(tip).tooltip(tip).w(36).h(30).flex_none().rounded(15).flex().items_center().justify_center().cursor_pointer()
  .bg(on ? "#ffffff26" : "#ffffff00").hover((s) => s.bg(on ? "#ffffff33" : "#ffffff1a")).active((s) => s.bg("#ffffff40")).on_mouse_down("left", stop).on_click(go).child(icon(art, 20, "#fffffff0"));

/** Keeps the layout's sizes in step with what is shown: the tab bar only with two tabs, and Summary as wide as fits. */
function fit(view, tabs) {
  if (checking()) return;
  const wide = screen().w, want = column(chosen(), wide), summary = node("summary"), high = TOOLBAR + (tabs > 1 ? TABS : 0), size = (id) => node(id)?.size?.px;
  const once = (key, value, go) => { if (view[key] !== value) { view[key] = value; go(); } }; // asked once, not again until the layout answers
  if (size("top") !== high) once("asked_top", `${size("top")} ${high}`, () => run("layout.resize", { id: "top", px: high })); else view.asked_top = null;
  if (!summary) return;
  if (size("summary") !== want.px) once("asked_summary", `${size("summary")} ${want.px}`, () => run("layout.resize", { id: "summary", px: want.px })); else view.asked_summary = null;
  // Below 900 px Summary hides itself until there is room; its button still shows it.
  if (view.fits === want.fits) return;
  view.fits = want.fits;
  if (!want.fits && !summary.hidden) { setShared("dock.auto", true); run("layout.hide", { id: "summary" }); }
  if (want.fits && shared("dock.auto")) { setShared("dock.auto", null); if (summary.hidden) run("layout.show", { id: "summary" }); }
}

export function top(view, { shell, panel, summary, body, enabled, space, shown, active, label }) {
  fit(view, shown.length);
  const at = frame(look(), screen(), px), room = at.w - at.side, wide = room > 760;
  const lead = (tab) => panes().find((p) => p.tab === tab?.id && p.program?.agent) ?? panes().find((p) => p.tab === tab?.id);
  const tab = shown[active], pane = panes().find((p) => p.focused && p.tab === tab?.id) ?? lead(tab), left = corner() === "top", sidebar = chosen().projects === "sidebar", free = room - (left ? 82 : 0); // without the window buttons; the least there are room for go first
  const side = (id, tip, art) => {
    const on = Boolean(panel) && !panel.hidden && body?.active === id;
    return button(`panel-${id}`, art, `${on ? "Hide" : "Show"} ${tip}`, () => {
      if (on) return run("layout.hide", { id: "panel" });
      run("layout.select", { stack: "panel-body", child: id });
      run("layout.show", { id: "panel" });
    }, on);
  };
  const seen = Boolean(summary) && !summary.hidden;
  const bar = h_flex().h(TOOLBAR).flex_none().pl(left ? 20 : 16).pr(12).gap(10).items_center()
    .when(left, (el) => el.child(h_flex().flex_none().gap(12).mr(sidebar ? 2 : 12).items_center().child(lights(view)).when(sidebar, (el) => el.child(button("sidebar-show", "sidebar", "Show Sidebar", () => run("layout.show", { id: "projects" }))))))
    .when(Boolean(space), (el) => el.child(tile(space.name, 22)))
    .child(v_flex().flex_1().min_w(0)
      .child(h_flex().gap(7).items_center().child(text(tab ? label(tab, lead(tab)) : space?.name ?? "", 14).min_w(0).truncate().font_weight(700).line_height("17px")).children(shown.length < 2 ? [mark(tab?.status)].filter(Boolean) : []))
      .child(text([space?.name, folder(pane?.cwd)].filter(Boolean).join(", "), 11, FAINT).truncate().line_height("14px")))
    .child(capsule().w(36).justify_center().child(button("tab-new", "plus", "New Tab or Agent", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))))
    .child(capsule().px(3).child(button("palette", "terminal", "Commands", () => run("app.palette")))
      .when(free > 290 && enabled.includes("files"), (el) => el.child(side("files", "Files", "files"))).when(free > 290 && enabled.includes("changes"), (el) => el.child(side("changes", "Changes", "branch"))))
    .when(free > 340, (el) => el.child(capsule().id("search").role("button").accessibility_label("Search commands").tooltip("Search commands").cursor_pointer().on_mouse_down("left", stop).on_click(() => run("app.palette")).hover((s) => s.bg("#ffffff21"))
      .when(wide, (el) => el.w(190).px(12).gap(7).child(icon("search", 17, "#ffffffc0")).child(text("Search", 13, FAINT))).when(!wide, (el) => el.w(37).justify_center().child(icon("search", 19, "#fffffff0")))))
    .child(capsule().px(2.5).child(button("summary", "summary", seen ? "Hide Summary" : "Show Summary", () => { setShared("dock.auto", null); run("layout.toggle", { id: "summary" }); }, seen)));

  const tabs = () => h_flex().h(TABS).mx(12).p(2).rounded(15).bg("#ffffff12").child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().overflow_x_scroll().track_scroll(view.scroll).children(shown.map((c, i) => {
    const hot = view.over === c.id, agent = lead(c);
    return h_flex().id(`tab-${c.id}`).relative().flex_1().min_w(130).h(26).px(26).gap(6).items_center().justify_center().rounded(13).text_size(12).cursor_pointer()
      .bg(c.active ? "#ffffff29" : hot ? "#ffffff0f" : "#ffffff00").border(0.5).border_color(c.active ? "#ffffff26" : "#ffffff00").when(c.active, (el) => el.shadow_sm())
      .on_hover((on, cx) => { view.over = on ? c.id : view.over === c.id ? null : view.over; cx.notify(); })
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); view.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); }).on_mouse_up("left", () => view.drop(space, i))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "liquid-dock", kind: "popup", frame: "none", width: 220, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
      .when(c.active || hot, (el) => el.child(div().id(`close-${c.id}`).role("button").accessibility_label("Close Tab").absolute().left(5).top(4).size(17).rounded(9).flex().items_center().justify_center().hover((s) => s.bg("#ffffff2e"))
        .on_mouse_down("left", stop).on_mouse_up("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(icon("x", 13, "#ffffff90"))))
      .child(text(`${label(c, agent)}${c.zoomed ? " (zoomed)" : ""}`, 12, c.active ? "#ffffff" : "#ffffffb8").min_w(0).truncate().font_weight(c.active ? 500 : 400)).children([mark(c.status)].filter(Boolean));
  })));
  return still(shell).flex_col().items_stretch().child(bar).when(shown.length > 1, (el) => el.child(tabs()));
}
