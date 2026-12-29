// Summary as Mac desktop widgets on the wallpaper (layout props { dock: true }), for Liquid Dock: a ring for
// each limit, cost, who waits for an answer, and where each project stands. liquid-dock draws their glass.
// The column scrolls itself, up to the window's edge, and says where each widget is.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, run, setShared, shared } from "herdr";
import { px, screen, sized, zoom } from "./liquid-glass.js";
import { surfaces } from "./lens.js";
import { GREEN, ORANGE, RED, badge, icon, look, mark, still, stop, text, tile } from "./mac.js";
import { column } from "./settings.js";
import { WORDS, asksOf, factsOf, footnotes, ring } from "./widgets.js";

const DAY = 86400000, R = 20, GAP = 12, PAD = 16, SOFT = "#ffffffe6", GRAY = "#ffffffb8", RING = 76, THICK = 8;

// A limit as a ring with round ends, filling clockwise from the top.
function gauge(used, known) {
  const c = RING / 2, r = c - THICK / 2 - 4, color = used > 85 ? RED : used > 65 ? ORANGE : GREEN, part = Math.min(used / 100, 0.9999), size = RING - 8;
  const end = (p) => div().absolute().left(c + r * Math.sin(2 * Math.PI * p) - THICK / 2).top(c - r * Math.cos(2 * Math.PI * p) - THICK / 2).size(THICK).rounded(THICK / 2).bg(color);
  return div().relative().size(RING).flex().items_center().justify_center().child(div().absolute().left(4).top(4).size(size).children(ring(size, THICK, part, color))).when(used > 0, (el) => el.child(end(0)).child(end(part)))
    .child(h_flex().relative().items_end().child(text(known ? String(Math.round(used)) : "–", 19).font_weight(600)).when(known, (el) => el.child(text("%", 11).font_weight(600).pb(4))));
}

export function panel(view, { data, error, list, cards, now, age, left, usd, short, source }) {
  const s = look(), full = screen(), { w, out } = column(s, full.w), wide = px("summary"), start = s.summary === "right" ? full.w - wide : s.projects === "dock" && s.dock === "left" ? px("projects") : 0, x = s.summary === "right" ? full.w - out - w : start + out;
  const recent = cards.filter((c) => c.agents.length || now - c.lastAt < 30 * DAY).sort((a, b) => b.lastAt - a.lastAt), older = cards.filter((c) => !recent.includes(c)), asks = asksOf(list, cards);
  const names = recent.map((c) => c.name).sort();
  if (data && !checking() && names.join() !== (shared("dock.names") ?? []).join()) setShared("dock.names", names);

  let y = out;
  const drawn = [], glass = [];
  // Puts a widget under the last one. Its height is known after its first frame, and then gets its glass.
  const place = (id, el, { at = 0, across = w, high = null, end = true } = {}) => {
    const h = high ?? Math.round(view.sizes?.[id]?.h ?? 0), top = y - view.scrolled;
    glass.push({ id: `widget-${id}`, kind: "widget", x: x + at, y: top, w: across, h, r: R });
    drawn.push(el.id(id).absolute().top(top).left(x - start + at).w(across).on_mouse_down("left", stop).when(high !== null, (e) => e.h(high)).when(high === null, (e) => e.on_size_change(sized(view, id))));
    if (end) y += h + GAP;
  };
  const note = (id, say, color = SOFT) => place(id, v_flex().p(PAD).child(text(say, 12, color).line_height("16px")));

  if (s.limits && data?.limits) {
    const half = (w - GAP) / 2, old = now - data.limits.at > 600000;
    const limit = (id, name, l, at, end) => {
      const over = l?.resetAt && l.resetAt <= now, used = !l || over ? 0 : Math.max(0, Math.min(100, l.used));
      const more = [data.limitsCoverWsl ? null : "The Windows account's limit", old ? `Read ${age(now - data.limits.at)}` : null].filter(Boolean).join(". ");
      place(id, v_flex().py(PAD).px(4).items_center().justify_between().when(Boolean(more), (el) => el.tooltip(more)).child(gauge(used, Boolean(l) && !over).when(old, (el) => el.opacity(0.7)))
        .child(v_flex().items_center().child(text(name, 13).font_weight(600).line_height("17px")).child(text(l?.resetAt ? left(l.resetAt - now).replace("resets in", "Resets in") : "No data yet", 11, GRAY).line_height("15px"))), { at, across: half, high: 152, end });
    };
    limit("5h", "5 hours", data.limits.session, 0, false);
    limit("week", "This week", data.limits.weekly, half + GAP, true);
  }
  if (s.costs && data) place("cost", h_flex().px(PAD).items_center().justify_between().tooltip(footnotes(data, list, asks).join(" ")).children([["Today", data.cost.today], ["7 days", data.cost.week], ["This month", data.cost.month]].map(([label, n]) =>
    v_flex().child(text(usd(n), 20).font_weight(600).line_height("26px")).child(text(label, 11, GRAY).line_height("15px")))), { high: 84 });
  if (!data) note("wait", error ? `Could not read your sessions: ${error}` : "Reading your sessions…");
  else if (error) note("error", `Could not refresh: ${error}`);

  const title = (say, n) => h_flex().h(18).mb(6).gap(7).items_center().child(text(say, 12, GRAY).font_weight(600)).when(n > 0, (el) => el.child(badge(n)));
  // A line's own padding reaches the widget's edge: the fill under the pointer is wider than the text.
  const fill = (el, first) => el.relative().py(9).when(!first, (e) => e.border_t(1).border_color("#ffffff1f"));
  const hot = (id, on) => div().absolute().top(3).bottom(3).left(-8).right(-8).rounded(10).bg("#ffffff14").opacity(on && view.hot === id ? 1 : 0).transition("opacity", 150);
  const over = (id) => (on, cx) => { view.hot = on ? id : view.hot === id ? null : view.hot; cx.notify(); };

  if (asks.length) place("asks", v_flex().px(PAD).pt(PAD).pb(PAD - 9).child(title("Needs you", asks.length)).children(asks.map((a, i) => fill(h_flex().id(`ask-${a.id}`).gap(11).items_start().on_hover(over(`ask-${a.id}`)), !i)
    .child(hot(`ask-${a.id}`, Boolean(a.go))).when(Boolean(a.go), (el) => el.cursor_pointer().tooltip(`Go to ${a.name}`).on_click(a.go))
    .child(tile(a.name, 30)).child(v_flex().relative().flex_1().min_w(0).child(text(a.name, 13).truncate().font_weight(600).line_height("17px")).child(text(short(a.text, 160), 12, SOFT).line_height("16px"))))));

  const project = (p, i) => {
    const id = `project-${p.wsl ?? ""}${p.folder}`, open = view.open.has(id), m = p.milestone, facts = factsOf(p, now, age), waits = asks.filter((a) => a.name === p.name).length || 1;
    const more = (label, say) => v_flex().pt(8).child(text(label, 11, GRAY).line_height("15px")).child(text(say, 12, SOFT).line_height("16px"));
    const lineOf = (say, color) => text(say, 12, color).line_height("16px").when(!open, (el) => el.truncate());
    return fill(h_flex().id(id).gap(11).items_start().cursor_pointer().on_hover(over(id)).on_click((_e, cx) => { open ? view.open.delete(id) : view.open.add(id); cx.notify(); }), !i)
      .child(hot(id, true)).child(tile(p.name, 30))
      .child(v_flex().relative().flex_1().min_w(0)
        .child(h_flex().h(17).gap(7).items_center().child(text(p.name, 13).flex_initial().min_w(0).truncate().font_weight(600)).children([mark(p.status, waits)].filter(Boolean).map((el) => div().id(`status-${id}`).flex_none().tooltip(WORDS[p.status]).child(el)))
          .child(div().flex_1()).child(text(m ? age(now - m.at).replace(" ago", "").replace("just ", "") : "", 11, GRAY).flex_none()))
        .child(lineOf(m ? m.text : "Nothing recorded yet", m ? SOFT : GRAY)).when(s.next && Boolean(p.next), (el) => el.child(lineOf(`Next: ${p.next}`, GRAY)))
        .when(open, (el) => el.when(Boolean(p.prompt), (e) => e.child(more("Last prompt", p.prompt))).when(Boolean(p.commit), (e) => e.child(more(`Last commit, ${age(now - (p.commit?.at ?? 0))}`, p.commit?.text ?? "")))
          .child(more("Details", [m ? `From the ${source[m.source]}` : null, facts || null, `on ${p.branch ?? "no branch"}`, `about ${usd(p.cost7)} in 7 days`].filter(Boolean).join(", ")))
          .when(Boolean(p.wsl) && now - p.readAt > 600000, (e) => e.child(more("WSL is off", `Read ${age(now - p.readAt)}`)))
          .when(Boolean(p.space), (e) => e.child(div().id(`go-${id}`).role("button").accessibility_label(`Go to ${p.name}`).mt(10).h(24).px(12).self_start().rounded(12).bg("#ffffff26").hover((b) => b.bg("#ffffff38")).flex().items_center()
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.select", { id: p.space }); }).child(text("Go to Project", 12).font_weight(500))))));
  };
  if (data) place("projects", v_flex().px(PAD).pt(PAD).pb(PAD - 9).child(title("Projects"))
    .children(recent.map(project)).when(!recent.length, (el) => el.child(text("No project had activity in the last 30 days.", 12, SOFT).line_height("16px").pb(9)))
    .when(older.length > 0, (el) => el.child(fill(h_flex().id("older").gap(6).items_center().cursor_pointer().on_click((_e, cx) => { view.old = !view.old; cx.notify(); }), !recent.length).child(text(`Quiet for 30 days (${older.length})`, 12, GRAY).flex_1()).child(icon(view.old ? "down" : "right", 16, GRAY)))
      .children(view.old ? older.map((p) => project(p, 1)) : [])));

  surfaces("summary", glass);
  const most = Math.max(0, Math.round(y - GAP + out - full.h));
  if (view.scrolled > most) view.scrolled = most;
  const from = view.scrolled;
  return still(div().id("widgets").relative().size_full())
    .on_scroll_wheel((e) => {
      const next = Math.round(Math.max(0, Math.min(most, view.scrolled - (e.delta?.y ?? (e.delta_lines?.y ?? 0) * 40) / zoom())));
      if (next === view.scrolled) return;
      view.scrolled = next;
      surfaces("summary", glass.map((g) => ({ ...g, y: g.y + from - next }))); // redraws this and the glass in one frame; cx.notify() would draw the text first
    })
    .children(drawn)
    // Shows how far the column is scrolled; it can't be dragged.
    .when(most > 0 && view.scrolled > 0, (el) => el.child(div().absolute().top(4 + (view.scrolled * (full.h - 8)) / (most + full.h)).right(1.5).w(5).h((full.h * (full.h - 8)) / (most + full.h)).rounded(3).bg("#ffffff73")));
}
