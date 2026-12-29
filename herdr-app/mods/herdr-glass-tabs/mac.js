// The Mac look of Liquid Dock: its colors, and the small parts several blocks draw. A mod can't import from
// another mod, so the ones that need it each hold this same file; ~/.dadanx/dadanx.test.mjs checks that they stay the same.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, shared, spaces, window } from "herdr";
import { fill, node } from "./liquid-glass.js";
import { previewed, settingsOf } from "./settings.js";

export const BLUE = "#0a84ff", PICKED = "#0058d0", GREEN = "#30d158", ORANGE = "#ff9f0a", RED = "#ff453a", FAINT = "#ffffff99", LINE = "#ffffff17", MENU = "#2a2a2ef7";
/** The settings as saved, and as drawn while a slider moves. */
export const chosen = () => settingsOf(node("top")?.content?.props);
export const look = () => previewed(chosen(), shared("dock.preview"));
export const icon = (name, size, color = "#ffffff") => svg(`mods/liquid-dock/mac-${name}.svg`).size(size).flex_none().text_color(color);
export const text = (s, size, color = "#ffffff") => div().text_size(size).text_color(color).child(s);
export const stop = (_e, cx) => cx.stop_propagation(); // a press on a control doesn't drag the window
/** For a block that drags the window: not in full screen, where Herdr's drag and double click would leave a window of the wrong size. */
export const still = (el) => (window()?.fullscreen ? el.on_mouse_down("left", stop) : el);

/** Which block is at the window's top left, so holds its buttons. */
export function corner() {
  const n = node("projects");
  return chosen().projects === "sidebar" && n && !n.hidden ? "projects" : "top";
}
/** Close, minimize, full screen (with Alt: maximize). Their signs show on all three while the pointer is on any. */
export function lights(view) {
  const w = window(), on = Boolean(view.lit), awake = on || w?.active !== false, full = Boolean(w?.fullscreen), max = w?.maximized ? "Restore" : "Maximize";
  const one = (id, color, sign, tip, go, down) => div().id(`light-${id}`).role("button").accessibility_label(tip).tooltip(tip).relative().size(14).flex_none().rounded(7).bg(awake ? color : "#5a5a5e").border(0.5).border_color("#00000033")
    .active((s) => s.bg(down)).on_mouse_down("left", stop).on_click(go)
    .when(on, (el) => el.child(svg(`mods/liquid-dock/sign-${sign}.svg`).absolute().top(-1).left(-1).size(14).text_color("#00000099")));
  // The 9 px between them belong to the group, so the signs don't blink on the way from one to the next.
  return h_flex().id("lights").flex_none().h(24).gap(9).items_center().on_hover((is, cx) => { view.lit = is; cx.notify(); })
    .on_mouse_move((e, cx) => { if (view.alt !== e.modifiers.alt) { view.alt = e.modifiers.alt; cx.notify(); } }) // Alt is only told with a move
    .child(one("close", "#ff5f57", "close", "Close", () => run("window.close"), "#bf4640")).child(one("minimize", "#febc2e", "min", "Minimize", () => run("window.minimize"), "#bd8b1f")).child(one("zoom", "#28c840", full ? "restore" : view.alt ? "plus" : "zoom", full ? "Exit Full Screen (F11)" : `Enter Full Screen (F11). Alt-click: ${max}`,
      (e) => (e.modifiers.alt && !full ? run("window.maximize") : globalThis.window.toggle_fullscreen()), "#1d9430"));
}

// Apple's system colors, light to deep; where white letters need it (3:1 in the middle) a little deeper. A project's stays the same: it comes from its name.
const COLORS = [["#4fbaf5", "#0070f0"], ["#f69430", "#d05400"], ["#4dc677", "#10873c"], ["#c58bff", "#8a3ffc"], ["#ff7d8d", "#ff2d55"], ["#4bc4d6", "#067f99"], ["#d9a779", "#96683c"]];
export const HUB = ["#7d8cff", "#4a48e8"], OFF = ["#98989f", "#636366"];
export const color = (name) => COLORS[([...name.toLowerCase()].reduce((n, c) => (Math.imul(n, 31) + c.codePointAt(0)) >>> 0, 8803) >>> 5) % COLORS.length];
const EMOJI = /^\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*/u;
/** What a project's icon says: its first letter, or two where another of `names` shares it. A leading emoji stays whole. */
export function initial(name, names) {
  const word = (s) => s.match(/[\p{L}\p{N}]+/gu) ?? [], low = name.toLowerCase();
  const one = (s) => EMOJI.exec(s)?.[0] ?? [...(word(s)[0] ?? "?")][0].toUpperCase();
  if (EMOJI.test(name) || !names.some((s) => s.toLowerCase() !== low && one(s) === one(name))) return one(name);
  const [a = "", b] = word(name), [x = "", y = ""] = [...a];
  return x.toUpperCase() + (b ? [...b][0].toUpperCase() : y) || "?";
}
/** An app icon: `face` on a rounded square, light from above. */
export const app = (face, [from, to], s) => div().relative().size(s).flex_none().rounded(s * 0.235).flex().items_center().justify_center().text_size(s * 0.5).font_weight(600).text_color("#ffffff")
  .when(s > 30, (el) => el.shadow_sm()).child(fill(s, s, s * 0.235, 180, from, to))
  .child(div().absolute().top(0).left(0).size(s).rounded(s * 0.235).border(s > 30 ? 1 : 0.5).border_color("#ffffff38")).child(face);
/** All project names. Summary's count too (shared "dock.names"), so a project has the same letters everywhere. */
export const names = () => [...spaces().map((x) => x.name), ...(shared("dock.names") ?? [])];
let known = {}; // the letters found for one set of names; a render with many projects is over Herdr's time limit without it
/** A project's icon. Pass `all` where many are drawn at once. */
export function tile(name, s, all = names()) {
  const key = all.join("\n");
  if (known.key !== key) known = { key, of: new Map() };
  if (!known.of.has(name)) known.of.set(name, initial(name, all));
  const letters = known.of.get(name);
  return app(div().relative().text_size(s * (letters.length > 1 ? 0.4 : 0.5)).child(letters), color(name), s);
}
export const hub = (s, on = true) => app(icon("hub", s * 0.68).relative(), on ? HUB : OFF, s);

export const spinner = (size, tint = "#ffffffcc") => icon("spinner", size, tint).spin(900);
export const badge = (n, s = 16) => div().min_w(s).h(s).px(s * 0.25).flex_none().rounded(s / 2).bg(RED).flex().items_center().justify_center().text_size(s * 0.69).font_weight(600).text_color("#ffffff").child(String(n));
/** An agent's or a project's state. Idle shows nothing. */
export function mark(status, n = 1) {
  if (status === "working") return spinner(13);
  if (status === "blocked") return badge(n);
  if (status === "done") return div().size(8).mx(3).flex_none().rounded(4).bg(GREEN);
  return null;
}
export const toggle = (id, on, tip, go, busy = false) => div().id(id).role("switch").accessibility_label(tip).tooltip(tip).relative().w(38).h(22).flex_none().rounded(11).cursor_pointer().bg(on ? GREEN : "#ffffff33").when(busy, (el) => el.opacity(0.6))
  .on_mouse_down("left", stop).on_click((e, cx) => { cx.stop_propagation(); go(e, cx); })
  .child(div().absolute().top(2).left(on ? 14 : 2).w(22).h(18).rounded(9).bg("#ffffff").shadow_sm().transition("left", 200));

/** The theme for lists and rows in this look: what sits on the blue row is white, so that blue (PICKED) is the Mac's deeper one. */
export const inks = (t, blue = false) => ({ ...t, foreground: "#ffffff", muted: blue ? "#ffffff" : "#ffffffd9", dim: blue ? "#ffffff" : FAINT, hover: blue ? "#ffffff2e" : "#ffffff17", selected: PICKED, accent: BLUE, border: "#ffffff1f", working: "#ffffffcc", blocked: RED, done: GREEN, idle: FAINT, popover: MENU });
