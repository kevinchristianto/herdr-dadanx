// Dadanx at the top of the Liquid Glass sidebar (layout props { liquid: true }). It and the
// project list below draw parts of one surface.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { EDGE, RADIUS, fill, glass, px, screen } from "./liquid-glass.js";

export function hero(view, t, { on, me, status, words, narrow }) {
  const stop = (_e, cx) => cx.stop_propagation(); // a press here doesn't drag the window
  const w = px("sidebar") - EDGE, busy = Boolean(view.busy);
  const text = busy || !on || ["working", "blocked", "done"].includes(status) ? words : status ? "Ready for work" : words;
  const orb = (size) => div().relative().size(size).flex_none().rounded(size / 2).flex().items_center().justify_center().border(1).border_color("#ffffff59")
    .child(on ? fill(size, size, size / 2, 160, "#7fe3ff", "#1c6cff") : fill(size, size, size / 2, 160, "#ffffff40", "#ffffff1a"))
    .child(svg("mods/dadanx/hub.svg").size(size * 0.5).text_color("#ffffff"));
  const root = div().relative().size_full().overflow_hidden()
    .children(glass({ x: EDGE, y: EDGE, w, h: screen().h - 2 * EDGE, r: RADIUS, thick: true, shadow: false }));
  if (narrow) return root.child(v_flex().absolute().top(0).left(0).size_full().items_center().justify_center()
    .child(div().id("dadanx-rail").relative().cursor_pointer().on_mouse_down("left", stop)
      .tooltip(on || busy ? `Dadanx · ${words}. Click opens the chat, right-click turns it off.` : "Dadanx is off. Click turns it on.")
      .on_click((_e, cx) => (on ? view.open(cx) : view.turn("on", cx))).on_mouse_down("right", (_e, cx) => { if (on) view.turn("off", cx); })
      .child(orb(36)).when(busy || ["working", "blocked", "done"].includes(status), (el) => el.child(div().absolute().right(-4).bottom(-2).child(view.mark(t, status))))));
  return root.child(h_flex().absolute().top(0).left(0).size_full().pl(10).pr(16).pt(8).gap(8).items_center()
    .child(h_flex().id("dadanx-open").h(64).flex_1().min_w(0).px(8).gap(12).rounded(16).items_center().cursor_pointer()
      .bg(me?.focused ? t.selected : "#ffffff00").hover((s) => s.bg(me?.focused ? t.selected : t.hover)).active((s) => s.bg("#ffffff0a"))
      .tooltip(on ? "Open the chat with Dadanx" : "Turn Dadanx on and open the chat").on_mouse_down("left", stop).on_click((_e, cx) => view.open(cx))
      .child(orb(44))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(19).font_bold().text_color(t.foreground).child("Dadanx"))
        .child(h_flex().gap(6).items_center().child(div().min_w(0).truncate().text_size(12.5).font_medium().text_color(status === "blocked" ? t.blocked : t.muted).child(text))
          .when(busy || ["working", "blocked", "done"].includes(status), (el) => el.child(view.mark(t, status))))))
    .child(div().id("dadanx-switch").role("switch").accessibility_label(`Dadanx is ${on ? "on" : "off"}`).w(46).h(30).flex_none().flex().items_center().justify_center().cursor_pointer()
      .tooltip(on ? "Turn Dadanx off. Project agents keep running." : "Turn Dadanx on")
      .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); view.toggle(cx); })
      .child(div().relative().w(44).h(26).rounded(13).bg(on ? "#2f8bff" : "#ffffff3d").border(1).border_color("#ffffff40").when(busy, (el) => el.opacity(0.6))
        .child(div().absolute().top(2).left(on ? 20 : 2).size(20).rounded(10).bg("#ffffff").shadow_md().transition("left", 200)))));
}
