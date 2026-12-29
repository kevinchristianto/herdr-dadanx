// glass: a clone of Herdr's `pane` mod 0.1.18 (Apache-2.0, see NOTICE), changed for Herdr Glass:
// the header's content sits 16px from the pane's rounded edge instead of 10px.
// A pane's header, for layouts that frame their panes:
//   { "tab": "active", "pane": { "header": { "content": { "mod": "herdr-glass-pane" } } } }
// Shows the program's icon (the app's program table), the agent's name or
// the terminal's title, the folder, and the agent's status; buttons split, zoom and close
// this pane. Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, panes, props, run, shared, theme, home, layout } from "herdr";
import { EDGE, RADIUS, TOP, glass, px, screen } from "./liquid-glass.js";
import { places } from "./place.js";

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter(child => !child.hidden);
    children = [visible.find(child => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd, dock) {
  if (!cwd) return "";
  const slashes = (s) => (dock ? s.replace(/\\/g, "/") : s); // Windows folders look like the toolbar's in Liquid Dock
  const h = slashes(home());
  cwd = slashes(cwd);
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

const TIPS = { "split-right": "Split right", "split-down": "Split down", zoom: "Zoom", unzoom: "Back to all panes", close: "Close" };

// Liquid Glass (layout props { liquid: true }). A header is drawn before its terminal, so its
// glass, as tall as the pane, lies behind the text. The tab bar reads where split panes are (tree.js there).
function backdrop(me) {
  const area = { x: px("sidebar") + EDGE, y: TOP, w: screen().w - 2 * EDGE - px("sidebar") - px("panel") - px("summary"), h: screen().h - TOP - EDGE };
  const split = panes().filter((p) => p.tab === me.tab).length > 1, tree = shared("liquid.trees")?.[me.tab];
  const at = !split || me.zoomed ? area : tree ? places(tree.root, area, paneFrame(layout())?.gap ?? 0)[me.pane] : null;
  // Text needs a dark ground, so the terminal stays darker than the rest, also at 0.
  const out = at ? glass({ ...at, r: RADIUS, thick: true, color: "#080b14", dark: 0.75, least: 0.5, white: 0, rim: split && me.focused ? 0.9 : 0.55, shadow: false }) : [];
  // Without a place there is no frost to line up: plain dark glass, as wide as this header.
  return out.length || checking() ? out : [div().absolute().top(0).left(0).right(0).h(area.h).bg("#0c101cf2")];
}

export default class Pane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, icon, command, args) {
    return div()
      .id(id)
      .when(!props()?.roomy && !props()?.liquid && !props()?.dock, (el) => el.p(3).rounded(4))
      .when(Boolean(props()?.roomy || props()?.liquid || props()?.dock), (el) => el.size(26).flex_none().flex().items_center().justify_center().rounded(8).tooltip(TIPS[icon]))
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run(command, args);
      })
      .child(svg(`mods/herdr-glass-pane/${icon}.svg`).size(14));
  }

  render() {
    const t = theme();
    // Behind the side panel, whose blocks are Herdr's own: its stack's header, which is drawn first and reaches down.
    if (props()?.panel) {
      const w = px("panel") - EDGE;
      return div().relative().size_full().children(glass({ x: screen().w - EDGE / 2 - px("summary") - EDGE / 2 - w, y: TOP, w, h: screen().h - TOP - EDGE, r: RADIUS, thick: true, color: "#080b14", dark: 0.7, least: 0.45, white: 0, rim: 0.7, shadow: false }));
    }
    const p = this.me();
    if (!p) return div();
    const name = p.name || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = p.pane;
    const bottom = paneFrame(layout())?.header?.position === "bottom";
    // Liquid Dock's panes are plain dark cards, drawn by Herdr itself.
    const dock = props()?.dock, liquid = props()?.liquid || dock;
    return h_flex()
      .when(Boolean(liquid) && !dock, (el) => el.relative().children(backdrop(p)))
      .id(`pane-head-${pane}`)
      .size_full()
      // glass: 16px in, like the sidebar's labels and the terminal's text below it.
      .px(dock ? 12 : 16)
      .gap(8)
      .items_center()
      .bg(dock ? "#00000000" : t.background)
      .when(bottom, el => el.border_t(1))
      .when(!bottom && !liquid, el => el.border_b(1))
      .border_color(t.border)
      .text_size(12)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(260).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd, dock)))
      .when(st === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", el => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", el => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(this.hovered, el => el
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })));
  }
}
