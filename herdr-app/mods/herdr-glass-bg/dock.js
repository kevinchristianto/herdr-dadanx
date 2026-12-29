// Appearance for Liquid Dock, after the Mac's System Settings: glass, layout settings (settings.js says what
// they may be and where they put the blocks) and wallpaper. Every click applies and saves at once. A slider
// shows live through shared "dock.preview" and is written once, on release.
import { div, image } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, Slider, SliderIndicator, SliderState, SliderThumb, SliderTrack } from "gpui-base";
import { checking, closeOverlay, props, run, setShared } from "herdr";
import { FIRST, node, screen } from "./liquid-glass.js";
import { BLUE, FAINT, chosen, stop, text, toggle } from "./mac.js";
import { SLIDERS, arrange, settingsOf } from "./settings.js";

const WORDS = { dock: "Dock", sidebar: "Sidebar", bottom: "Bottom", top: "Top", left: "Left", right: "Right", small: "Small", medium: "Medium", large: "Large", hover: "On Hover", always: "Always" };

/** Changes settings in the layout file: `change` gets the saved ones. */
const save = (view, cx, change) => view.edit(cx, (d) => {
  const p = node("top", d).content.props;
  p.layout = change(p.layout ?? {});
  if (!p.layout) delete p.layout;
  arrange(d, settingsOf(p), screen().w);
});

/** Shows the Dock or the sidebar if it was hidden: Herdr remembers that apart from the layout file, and only the sidebar has a button to undo it. */
const reveal = async (view) => { await view.saving; if (node("projects")?.hidden) run("layout.show", { id: "projects" }); };

/** One slider state for each number, and which one the arrow keys move. */
export function start(view, cx) {
  view.dials = {};
  view.scroll = ScrollHandle.new();
  view.grips = {}; // for each control, what holds the keyboard on it
  if (!checking()) cx.bind_keys([{ keystroke: "tab", action: "dock_next", context: "DockAppearance" }, { keystroke: "shift-tab", action: "dock_back", context: "DockAppearance" }]);
  for (const [key, [min, max]] of Object.entries(SLIDERS)) {
    const s = view.dials[key] = SliderState.new({ min, max, step: 1, value: chosen()[key] });
    s.on("change", (_v, cx) => moved(view, key, cx));
    s.on("release", (_v, cx) => settle(view, key, cx));
  }
}
function moved(view, key, cx) {
  view.dial = key;
  cx.notify();
  if (view.pending) return; // at most 20 times a second
  view.pending = true;
  cx.timer.after(50, () => {
    view.pending = false;
    const to = view.dials[key].value();
    if (!view.closed && view.settled !== `${key} ${to}`) setShared("dock.preview", { key, from: chosen()[key], to });
  });
}
/** Writes a slider's value. The tab bar drops the preview once the layout has it, so the old look never flashes. */
export function settle(view, key, cx) {
  view.later?.cancel(); view.later = null;
  const from = chosen()[key], to = view.dials[key].value();
  view.settled = `${key} ${to}`;
  if (to === from) { setShared("dock.preview", null); return; }
  setShared("dock.preview", { key, from, to });
  save(view, cx, (l) => ({ ...l, [key]: to }));
}
export function nudge(view, by, cx) {
  const key = view.dial, [min, max] = SLIDERS[key];
  view.settled = null;
  view.dials[key].set_value(Math.max(min, Math.min(max, view.dials[key].value() + by)));
  moved(view, key, cx);
  view.later?.cancel();
  view.later = cx.timer.after(400, (cx) => settle(view, key, cx));
}
/** The arrow keys move the slider the pointer was on last (a press on one isn't reported). Glass opacity: null. */
function aim(view, key, cx) {
  if (view.dial === key) return;
  if (view.later) view.dial ? settle(view, view.dial, cx) : view.keep(cx);
  view.dial = key;
  view.settled = null;
}
/** Tab goes from control to control and never out: behind this window a terminal would get the keys. Space or Enter presses one, the arrows move a slider. */
export function tab(view, back, cx) {
  const all = view.stops, fresh = all.filter(({ id }) => !view.grips[id]);
  if (fresh.length) { // made at the first Tab (render may not), and drawn once before one can hold the keyboard
    for (const { id } of fresh) view.grips[id] = cx.focus_handle();
    cx.notify();
    cx.timer.after(30, (cx) => tab(view, back, cx));
    return;
  }
  const at = all.findIndex(({ id }) => view.grips[id].is_focused()), { id, part } = all[at < 0 ? (back ? all.length - 1 : 0) : (at + (back ? all.length - 1 : 1)) % all.length];
  view.grips[id].focus();
  if (part !== null) view.scroll.scroll_to_item(part);
  if (id === "opacity" || id in SLIDERS) aim(view, id === "opacity" ? null : id, cx);
}
/** The sliders back to what the file says. */
export function restore(view) { setShared("dock.preview", null); for (const key of Object.keys(SLIDERS)) view.dials[key].set_value(chosen()[key]); }

const range = (s, label, touch) => div().w(190).rounded(8).id(label).flex_none().on_mouse_down("left", stop).on_hover((on, cx) => { if (on) touch(cx); }).child(Slider.new(s).accessibility_label(label).child(SliderTrack.new(s).flex().items_center().h(24).w_full().cursor_pointer()
  .child(SliderIndicator.new(s).relative().w_full().h(4).rounded(2).bg("#ffffff2e").range_style((el) => el.rounded(2).bg(BLUE))
    .child(SliderThumb.new(s).w(22).h(16).rounded(8).bg("#ffffff").shadow_md().ml(-11).mt(-6)))));

export function appearance(view, { current, shown, label, open, message }) {
  // Makes `el` a stop for Tab, in the list's part number `part` (null: outside it). A ring shows where the keyboard is.
  view.stops = [];
  const stopAt = (id, part, el) => {
    view.stops.push({ id, part });
    return !view.grips[id] ? el : el.track_focus(view.grips[id]).focus((f) => f.border(1.5).border_color("#64a8ff"))
      .on_key_down((e, cx) => { if (id !== "opacity" && !(id in SLIDERS) && ["left", "right", "up", "down"].includes(e.key)) cx.stop_propagation(); }); // the arrows are for sliders
  };
  const s = chosen(), side = s.projects === "sidebar", W = 200;
  const row = (title, control, { off = false, note = null } = {}) => h_flex().min_h(40).px(12).py(6).gap(12).items_center().when(off, (el) => el.opacity(0.4))
    .child(v_flex().flex_1().min_w(0).child(text(title, 13)).when(Boolean(note), (el) => el.child(text(note, 11, FAINT)))).child(control);
  const group = (title, rows) => v_flex().flex_none().child(text(title, 13).font_weight(600).px(12).mb(7)).child(v_flex().rounded(12).bg("#ffffff0f").children(rows.map((el, i) => div().when(i > 0, (d) => d.child(div().h(1).mx(12).bg("#ffffff14"))).child(el))));
  // In the order people read them, not the default first.
  const pick = (key, part, choices, off = false) => h_flex().id(key).w(choices.length > 2 ? 230 : W).h(26).p(2).flex_none().rounded(13).bg("#ffffff1a").children(choices.map((c) => (off ? (_id, _part, el) => el : stopAt)(`${key}-${c}`, part, div().id(`${key}-${c}`).role("button").accessibility_label(WORDS[c]).flex_1().h(22).rounded(11).flex().items_center().justify_center().when(!off, (el) => el.cursor_pointer())
    .bg(s[key] === c ? "#ffffff38" : "#ffffff00").when(s[key] === c, (el) => el.shadow_sm()).on_mouse_down("left", stop).on_click((_e, cx) => { if (off) return; if (s[key] !== c) save(view, cx, (l) => ({ ...l, [key]: c })); if (key === "projects") reveal(view); }).child(text(WORDS[c], 12, s[key] === c ? "#ffffff" : "#ffffffd0").font_weight(s[key] === c ? 500 : 400)))));
  const turn = (key, title) => row(title, stopAt(key, 2, toggle(`show-${key}`, s[key], title, (_e, cx) => save(view, cx, (l) => ({ ...l, [key]: !s[key] })))));
  const dial = (key, title, unit) => row(title, h_flex().gap(14).items_center().child(stopAt(key, 1, range(view.dials[key], title, (cx) => aim(view, key, cx)))).child(text(`${view.dials[key].value()}${unit}`, 12, FAINT).w(38).flex_none().text_right()));
  const tileOf = (name) => stopAt(`bg-${name}`, 4, v_flex().id(`bg-${name}`).w(166).gap(5).p(4).rounded(10).cursor_pointer().hover((el) => el.bg("#ffffff14")).on_mouse_down("left", stop).on_click((_e, cx) => view.apply(name, cx))
    .child(div().rounded(9).border(2).border_color(name === current ? BLUE : "#ffffff00").p(1).child(image(name).w(152).h(87).rounded(6))).child(text(label(name), 11, name === current ? "#ffffff" : FAINT).px(3).truncate()));
  const light = (id, bg) => div().id(id).size(12).flex_none().rounded(6).bg(bg).border(0.5).border_color("#00000033");
  return v_flex().w_full().h(Math.min(800, Math.floor(screen().h * 0.84))).bg("#232326").text_color("#ffffff").rounded(12)
    .child(h_flex().relative().h(44).px(16).gap(8).flex_none().items_center().child(stopAt("close", null, light("bg-close", "#ff5f57").role("button").accessibility_label("Close").tooltip("Close").cursor_pointer().active((el) => el.bg("#bf4640")).on_mouse_down("left", stop).on_click(() => closeOverlay(props().overlay)))).child(light("bg-min", "#ffffff2e")).child(light("bg-zoom", "#ffffff2e"))
      .child(div().absolute().left(100).right(100).top(0).h(44).flex().items_center().justify_center().child(text("Appearance", 13).font_weight(700))))
    .when(Boolean(message), (el) => el.child(text(message ?? "", 12, "#ff8a80").px(20).pb(8)))
    .child(v_flex().id("appearance-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(view.scroll).px(20).pt(6).pb(20).gap(20) // its parts are numbered from 0 for Tab
      .child(group("Glass", [row("Glass opacity", h_flex().gap(14).items_center().child(stopAt("opacity", 0, range(view.slider, "Glass opacity", (cx) => aim(view, null, cx)))).child(text(`${view.slider.value()}%`, 12, FAINT).w(38).flex_none().text_right()), { note: view.slider.value() === FIRST ? "From clear to solid" : `From clear to solid. Default: ${FIRST}%` })]))
      .child(group("Layout", [
        row("Show projects in", pick("projects", 1, ["dock", "sidebar"])),
        ...[["Dock position", "dock", ["bottom", "top", "left"]], ["Dock size", "size", ["small", "medium", "large"]], ["Project names in Dock", "names", ["hover", "always"]]].map(([title, key, choices]) => row(title, pick(key, 1, choices, side), { off: side })),
        dial("spacing", "Space around window", " px"), dial("corners", "Corners", " px"), dial("terminal", "Terminal background", "%"),
      ]))
      .child(group("Summary", [row("Side", pick("summary", 2, ["left", "right"])), turn("limits", "Limits"), turn("costs", "Costs"), turn("next", "Next steps")]))
      .child(h_flex().flex_none().justify_end().child(stopAt("reset", 3, div().id("layout-reset").role("button").accessibility_label("Reset Layout").tooltip("Puts the settings under Layout and Summary back. Glass and wallpaper stay.").h(26).px(14).rounded(13).bg("#ffffff26").hover((el) => el.bg("#ffffff33")).active((el) => el.bg("#ffffff40")).flex().items_center().cursor_pointer()
        .on_mouse_down("left", stop).on_click((_e, cx) => { for (const [key, [, , first]] of Object.entries(SLIDERS)) view.dials[key].set_value(first); setShared("dock.preview", null); save(view, cx, () => null); reveal(view); }).child(text("Reset Layout", 12).font_weight(500)))))
      .child(v_flex().flex_none().child(h_flex().px(12).mb(7).items_center().child(text("Wallpaper", 13).flex_1().font_weight(600)).child(stopAt("open", 4, div().id("bg-open").px(10).h(22).rounded(11).flex().items_center().cursor_pointer().hover((el) => el.bg("#ffffff1f")).tooltip("~/.config/herdr-app/backgrounds").on_mouse_down("left", stop).on_click(open).child(text("Open Folder", 12, FAINT)))))
        .child(h_flex().flex_wrap().gap(8).p(10).rounded(12).bg("#ffffff0f").children(shown.map(tileOf)))));
}
