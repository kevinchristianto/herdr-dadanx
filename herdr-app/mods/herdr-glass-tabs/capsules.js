// Liquid Glass's top controls (layout props { liquid: true }): separate capsules on the wallpaper.
// What is between them drags the window.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { openOverlay, run, shared, window } from "herdr";
import { EDGE, glass, px, screen, sized } from "./liquid-glass.js";
import { meters } from "./bar.js";

const H = 44;
export function capsules(view, t, { shell, tabs, panel, summary, body, enabled, stop }) {
  const w = window(), size = (k) => view.sizes?.[k]?.w ?? 0, right = screen().w - EDGE;
  const capsule = (id, x) => h_flex().relative().h(H).px(6).gap(2).flex_none().items_center().rounded(H / 2)
    .on_size_change(sized(view, id)).children(glass({ x, y: EDGE, w: size(id), h: H, r: H / 2 }));
  const icon = (id, art, tip, go, on = false) => div().id(id).size(32).flex_none().flex().items_center().justify_center().rounded(16).cursor_pointer()
    .bg(on ? "#ffffff29" : "#ffffff00").text_color(on ? t.foreground : t.muted).hover((s) => s.bg(on ? "#ffffff38" : t.hover).text_color(t.foreground)).active((s) => s.bg("#ffffff12"))
    .tooltip(tip).on_mouse_down("left", stop).on_click(go).child(svg(art).size(16));
  const side = (id, label, art) => {
    const on = Boolean(panel) && !panel.hidden && body?.active === id;
    return icon(`panel-${id}`, art, `${on ? "Hide" : "Show"} ${label}`, () => {
      if (on) return run("layout.hide", { id: "panel" });
      run("layout.select", { stack: "panel-body", child: id });
      run("layout.show", { id: "panel" });
    }, on);
  };
  const shown = Boolean(summary) && !summary.hidden;
  const win = (id, art, tip, command) => icon(id, `mods/herdr-glass-tabs/win-${art}.svg`, tip, () => run(command));
  const winW = w?.buttons ? size("win") : 0;
  return shell.pt(EDGE).pb(EDGE).px(EDGE / 2).gap(10)
    .child(capsule("tabs", px("sidebar") + EDGE).flex_initial().min_w(120)
      .child(tabs).child(icon("tab-new", "mods/herdr-glass-chrome/plus.svg", "New tab", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))))
    .child(div().flex_1().min_w(8))
    .child(capsule("tools", right - winW - (winW ? 10 : 0) - size("tools"))
      // The Summary shows the limits as rings; without it they are here, on a narrow window as numbers only.
      .when(!shown, (el) => el.child(meters(t, view.limits, screen().w - px("sidebar") > 760) ?? div()))
      .child(icon("palette", "mods/herdr-glass-chrome/command.svg", "Commands", () => run("app.palette")))
      .when(enabled.includes("files"), (el) => el.child(side("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), (el) => el.child(side("changes", "Changes", "mods/changes/changes.svg")))
      .child(icon("summary", "mods/herdr-glass-chrome/panel-right.svg", shown ? "Hide Summary" : "Show Summary", () => run("layout.toggle", { id: "summary" }), shown)))
    .when(Boolean(w?.buttons), (el) => el.child(capsule("win", right - winW)
      .child(win("minimize", "min", "Minimize", "window.minimize"))
      .child(win("maximize", w.maximized ? "restore" : "max", w.maximized ? "Restore" : "Maximize", "window.maximize"))
      .child(win("close-window", "close", "Close", "window.close"))));
}
