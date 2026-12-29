// The full-width top bar (layout props { bar: true }): main.js's tabs, then limits, panels and
// window buttons. On a narrow window tabs shrink and scroll, then the limits give way.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, home, openOverlay, run, settings, window } from "herdr";

// Session and weekly limits, once a minute while the window shows.
export function watchLimits(view, cx) {
  const load = (cx) => {
    if (view.asking || !window()?.visible) return;
    view.asking = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("node", [`${home()}/.dadanx/dadanx.mjs`, "limits"], { timeout: 20000 });
        if (r.code === 0) view.limits = JSON.parse(r.stdout);
      } catch {}
      view.asking = false;
      cx.notify();
    });
  };
  cx.timer.every(60000, load);
  load(cx);
}

function left(ms) {
  const m = Math.ceil(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return m <= 0 ? "has reset" : `resets in ${d ? `${d}d ${h}h` : h ? `${h}h ${m % 60}m` : `${m}m`}`;
}

export function meters(t, limits, wide) {
  if (!limits) return null;
  const now = Date.now(), old = now - limits.at > 600000;
  const one = (short, long, l) => {
    if (!l) return null;
    const over = l.resetAt && l.resetAt <= now, used = over ? 0 : Math.max(0, Math.min(100, l.used));
    const color = used >= 90 ? t.blocked : used >= 70 ? t.working : t.accent;
    const tip = `${long} limit: ${over ? "" : `${Math.round(used)}% used, `}${l.resetAt ? left(l.resetAt - now) : "reset time unknown"}${old ? `. Last known ${Math.round((now - limits.at) / 60000)} minutes ago` : ""}`;
    return h_flex().id(`limit-${short}`).h(28).gap(6).flex_none().items_center().text_size(12).tooltip(tip)
      .child(div().text_color(t.dim).child(short))
      .when(wide, (el) => el.child(div().w(36).h(4).rounded(2).bg("#ffffff2e").child(div().h(4).w(36 * used / 100).rounded(2).bg(color).transition("width", 250))))
      .child(div().text_color(used >= 70 ? color : t.muted).when(used >= 70, (el) => el.font_semibold()).child(over ? "reset" : `${Math.round(used)}%`));
  };
  return h_flex().flex_none().gap(12).px(8).when(old, (el) => el.opacity(0.75)).child(one("5h", "Session", limits.session) ?? div()).child(one("Week", "Weekly", limits.weekly) ?? div());
}

// Light on the top edge, strongest in the middle, clear of the round corners.
const sheen = () => h_flex().absolute().top(0).left(0).right(18).h(1).children(Array.from({ length: 24 }, (_, i) => div().flex_1().h(1).bg("#ffffff" + Math.round(80 * Math.sin(Math.PI * (i + 0.5) / 24)).toString(16).padStart(2, "0"))));

// `shell`: main.js's bar with its handlers; `tabs`: its scrolling strip.
export function bar(view, t, { shell, tabs, panel, summary, body, enabled, stop }) {
  const w = window(), width = (view.width ?? 1600) / (settings().zoom || 1);
  const icon = (id, art, tip, go, on = false) => div().id(id).size(28).flex_none().flex().items_center().justify_center().rounded(10).cursor_pointer()
    .bg(on ? t.selected : "#00000000").text_color(on ? t.foreground : t.muted).hover((s) => s.bg(on ? t.selected : t.hover).text_color(t.foreground)).active((s) => s.bg(t.selected))
    .tooltip(tip).on_mouse_down("left", stop).on_click(go).child(svg(art).size(15));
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
  return shell.relative().pl(8).pr(8).gap(4)
    .on_size_change((size, cx) => { if (view.width !== size.width) { view.width = size.width; cx.notify(); } })
    .child(tabs)
    .child(icon("tab-new", "mods/herdr-glass-chrome/plus.svg", "New tab", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
    .child(div().flex_1().min_w(8))
    .when(width >= 620, (el) => el.child(meters(t, view.limits, width >= 860) ?? div()))
    .child(icon("palette", "mods/herdr-glass-chrome/command.svg", "Commands", () => run("app.palette")))
    .when(enabled.includes("files"), (el) => el.child(side("files", "Files", "mods/files/file.svg")))
    .when(enabled.includes("changes"), (el) => el.child(side("changes", "Changes", "mods/changes/changes.svg")))
    .child(icon("summary", "mods/herdr-glass-chrome/panel-right.svg", shown ? "Hide Summary" : "Show Summary", () => run("layout.toggle", { id: "summary" }), shown))
    .when(Boolean(w?.buttons), (el) => el.child(div().w(8).flex_none())
      .child(win("minimize", "min", "Minimize", "window.minimize"))
      .child(win("maximize", w.maximized ? "restore" : "max", w.maximized ? "Restore" : "Maximize", "window.maximize"))
      .child(win("close-window", "close", "Close", "window.close")))
    .child(sheen());
}
