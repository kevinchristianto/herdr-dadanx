// Dadanx, The Orchestrator: the card above Spaces, with the switch that starts and stops it.
// All the work is in ~/.dadanx/dadanx.mjs; whether it's on is whether its terminal is live.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, exec, home, layout, nextCommand, notify, props, run, setShared, shared, terminals, theme } from "herdr";
import { hero } from "./hero.js";
import { onGlass } from "./liquid-glass.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
// Same proof as in dadanx.mjs: after a crash Herdr keeps a terminal's labels but puts a shell in it.
const boss = () => terminals().find((t) => t.state === "live" && t.labels?.["dadanx.role"] === "orchestrator"
  && t.argv?.some((a) => /[\\/]\.dadanx[\\/]system-prompt\.md$/i.test(a)));
const WORDS = { working: "Working", blocked: "Needs you", done: "New reply", idle: "The Orchestrator" };

// "on" or "off" while any copy switches it: a shortcut reaches another copy than the one with the switch.
// It counts for as long as the command may take, in case that copy was closed.
const LONGEST = 90000, switching = () => { const b = shared("dadanx.busy"); return b && Date.now() - b.at < LONGEST ? b.to : null; };

export default class Dadanx extends View {
  init(_props, cx) {
    // Keys and palette entries reach every shown copy: only the one that is always shown acts.
    if (props()?.keys) cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "open") this.open(cx);
        if (command === "toggle") this.toggle(cx);
      }
    });
  }

  toggle(cx) { this.turn(boss() ? "off" : "on", cx); }

  open(cx) {
    const t = boss();
    if (t) run("pane.focus", { terminal: t.address });
    else this.turn("on", cx, true);
  }

  turn(to, cx, show = false) {
    if (switching()) return;
    setShared("dadanx.busy", { to, at: Date.now() });
    cx.notify();
    cx.spawn(async (cx) => {
      let error = null;
      try {
        const r = await exec("node", [`${home()}/.dadanx/dadanx.mjs`, to], { timeout: LONGEST });
        if (r.code !== 0) error = r.stderr.trim();
      } catch (e) { error = String(e.message ?? e); }
      setShared("dadanx.busy", null);
      if (error) notify({ title: `Dadanx could not be turned ${to}`, body: error.slice(0, 300), level: "error" });
      else if (show && boss()) run("pane.focus", { terminal: boss().address });
      cx.notify();
    });
  }

  mark(t, status) {
    if (this.busy || status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (status === "blocked") return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (status === "done") return div().size(7).mx(3).flex_none().rounded(4).bg(t.done);
    return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.dim);
  }

  // For a full-width top bar (layout props { bar: true }).
  bar(t, { on, me, status, words }) {
    const stop = (_e, cx) => cx.stop_propagation(); // a press here doesn't drag the window
    const text = this.busy || !on || ["working", "blocked", "done"].includes(status) ? words : status ? "Ready" : words;
    return h_flex().relative().size_full().bg(t.chrome).pl(8).gap(4).items_center()
      .child(h_flex().id("dadanx-open").h(28).flex_1().min_w(0).px(8).gap(8).rounded(10).items_center().cursor_pointer()
        .bg(me?.focused ? t.selected : "#00000000").hover((s) => s.bg(me?.focused ? t.selected : t.hover)).active((s) => s.bg(t.selected))
        .tooltip(on ? "Open the chat with Dadanx" : "Turn Dadanx on and open the chat").on_mouse_down("left", stop).on_click((_e, cx) => this.open(cx))
        .child(svg("mods/dadanx/hub.svg").size(16).flex_none().text_color(on ? t.accent : t.dim))
        .child(div().flex_none().text_size(13).font_semibold().text_color(on ? t.foreground : t.muted).child("Dadanx"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(status === "blocked" ? t.blocked : me?.focused ? t.muted : t.dim).child(text))
        .when(Boolean(this.busy) || ["working", "blocked", "done"].includes(status), (el) => el.child(this.mark(t, status))))
      .child(div().id("dadanx-switch").role("switch").accessibility_label(`Dadanx is ${on ? "on" : "off"}`).w(40).h(28).flex_none().flex().items_center().justify_center().cursor_pointer()
        .tooltip(on ? "Turn Dadanx off. Project agents keep running." : "Turn Dadanx on")
        .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); this.toggle(cx); })
        .child(div().relative().w(32).h(18).rounded(9).bg(on ? t.accent : "#ffffff40").when(Boolean(this.busy), (el) => el.opacity(0.6))
          .child(div().absolute().top(2).left(on ? 16 : 2).size(14).rounded(7).bg(on ? "#0d1524" : "#ffffff").transition("left", 180))))
      .child(div().w(1).h(20).ml(4).flex_none().bg(t.border));
  }

  render() {
    if (props()?.keys) return div();
    this.busy = switching();
    const t = theme();
    const terminal = boss();
    const on = Boolean(terminal);
    const me = on && agents().find((a) => a.address === terminal.address);
    const status = me ? me.status : null;
    const words = this.busy ? (this.busy === "on" ? "Starting…" : "Stopping…") : on ? WORDS[status] ?? "Starting…" : "Off";
    if (props()?.liquid) return hero(this, onGlass(t), { on, me, status, words, narrow: narrow() });
    if (props()?.bar) return this.bar(t, { on, me, status, words });
    const icon = svg("mods/dadanx/hub.svg").flex_none().text_color(on ? t.accent : t.dim);

    if (narrow()) {
      return v_flex().size_full().bg(t.chrome).items_center().justify_center()
        .child(div().id("dadanx-rail").relative().size(32).rounded(8).flex().items_center().justify_center().cursor_pointer()
          .when(Boolean(me?.focused), (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .tooltip(on || this.busy ? `Dadanx · ${words}. Click opens the chat, right-click turns it off.` : "Dadanx is off. Click turns it on.")
          .on_click((_e, cx) => (on ? this.open(cx) : this.turn("on", cx)))
          .on_mouse_down("right", (_e, cx) => { if (on) this.turn("off", cx); })
          .child(icon.size(18))
          .when(on || Boolean(this.busy), (el) => el.child(div().absolute().right(1).bottom(1).child(this.mark(t, status)))));
    }

    const knob = div().size(12).rounded(6).bg(on ? t.accent_foreground ?? t.background : t.muted);
    const toggle = h_flex().id("dadanx-switch").role("switch").accessibility_label(`Dadanx is ${on ? "on" : "off"}`).w(30).h(18).p(3).flex_none().rounded(9).items_center().cursor_pointer()
      .bg(on ? t.accent : t.hover)
      .when(on, (el) => el.justify_end())
      .when(Boolean(this.busy), (el) => el.opacity(0.5))
      .tooltip(on ? "Turn Dadanx off. Project agents keep running." : "Turn Dadanx on")
      .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(cx); })
      .child(knob);
    return v_flex().size_full().bg(t.chrome).px(8).justify_center()
      .child(h_flex().id("dadanx-card").h(46).px(10).gap(10).items_center().rounded(10).cursor_pointer()
        .bg(me?.focused ? t.selected : on ? t.raised : t.chrome)
        .hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => (on ? this.open(cx) : this.turn("on", cx)))
        .child(icon.size(18))
        .child(v_flex().flex_1().min_w(0)
          .child(div().text_size(13).font_semibold().truncate().text_color(on ? t.foreground : t.muted).child("Dadanx"))
          .child(div().text_size(11).truncate().text_color(status === "blocked" ? t.blocked : t.dim).child(words)))
        .when(on || Boolean(this.busy), (el) => el.child(this.mark(t, status)))
        .child(toggle));
  }
}
