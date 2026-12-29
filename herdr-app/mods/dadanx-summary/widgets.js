// Summary as separate glass widgets on the wallpaper (layout props { liquid: true }).
// The column scrolls itself, so the frost in each widget can stay in line with the wallpaper.
import { PathBuilder, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run } from "herdr";
import { EDGE, TOP, frost, glass, px, screen, sized, zoom } from "./liquid-glass.js";

const DAY = 86400000, R = 22, GAP = 12;
export const WORDS = { working: "Working", blocked: "Needs you", done: "Finished", idle: "Idle" };

export function mark(t, status) {
  const box = (el) => h_flex().size(18).flex_none().items_center().justify_center().child(el);
  if (status === "working") return box(svg("mods/workspace-chrome/spinner.svg").size(14).text_color(t.working).spin(900));
  if (status === "blocked") return div().size(18).flex_none().rounded(9).bg(t.blocked).text_size(12).font_bold().text_color("#2a0a0c").flex().items_center().justify_center().child("!");
  if (status === "done") return box(div().size(9).rounded(5).bg(t.done));
  return box(div().size(9).rounded(5).border(1.5).border_color(t.idle));
}

// An agent stopped at a question on its screen, or one that asked through its report.
export const asksOf = (list, cards) => [
  ...list.filter((a) => a.status === "blocked").map((a) => ({ id: a.address, name: cards.find((c) => c.agents.includes(a))?.name ?? a.space_name, text: "Waits for an answer in its tab.", go: () => run("pane.focus", { terminal: a.address }) })),
  ...cards.filter((c) => c.question && !c.agents.some((a) => ["blocked", "working"].includes(a.status))).map((c) => ({ id: c.key, name: c.name, text: c.question, go: c.agents[0] ? () => run("pane.focus", { terminal: c.agents[0].address }) : c.space ? () => run("space.select", { id: c.space }) : null })),
];
/** The small print under the cost: what it is, what it leaves out, and how many agents run. */
export function footnotes(data, list, asks) {
  const count = (...s) => list.filter((a) => s.includes(a.status)).length, asking = asks.length - count("blocked");
  const agentsNow = [[count("working"), "working"], [asks.length, "waiting for you"], [Math.max(0, count("idle", "done") - asking), "idle"]].filter(([n]) => n).map((v) => v.join(" ")).join(" · ") || "None running";
  return [["Estimate at API prices, not a bill.", ...(Object.keys(data.cost.unpriced).length ? [`Not counted: ${Object.keys(data.cost.unpriced).join(", ")}.`] : [])].join(" "), `Agents: ${agentsNow}`];
}
export const factsOf = (p, now, age) => [p.milestone ? age(now - p.milestone.at) : null, p.branch && !/^(?:main|master)$/.test(p.branch) ? p.branch : null, p.dirty ? `${p.dirty} uncommitted` : null].filter(Boolean).join(" · ");

// A ring that fills clockwise from the top.
export function ring(size, width, part, color) {
  const c = size / 2, r = c - width / 2, at = (p) => [c + r * Math.sin(2 * Math.PI * p), c - r * Math.cos(2 * Math.PI * p)];
  // In quarters: one long arc turns oval when the zoom rounds its ends.
  const arc = (p) => { const b = PathBuilder.stroke(width).move_to(...at(0)); for (let q = 0.25; q < p; q += 0.25) b.arc_to(r, r, 0, false, true, ...at(q)); return b.arc_to(r, r, 0, false, true, ...at(p)).build(); };
  const lay = (p, paint) => globalThis.window.paint_path(arc(p), paint).absolute().top(0).left(0).w(size).h(size);
  return [lay(0.9999, "#ffffff2e"), ...(part > 0.005 ? [lay(Math.min(part, 0.9999), color)] : [])];
}

// Widgets that scroll up melt into the wallpaper below the capsules: strips of the sharp picture,
// each fainter than the one above it.
function fade(x, w) {
  const f = frost(), s = screen(), N = 9, H = 3;
  if (!f) return [];
  const k = Math.max(s.w / f.w, s.h / f.h);
  return Array.from({ length: N }, (_, i) => div().absolute().top(i * H).left(0).w(w).h(H).overflow_hidden().opacity(1 - (i + 0.5) / N)
    .child(image(f.of).absolute().left((s.w - f.w * k) / 2 - x).top((s.h - f.h * k) / 2 - TOP - i * H).w(f.w * k).h(f.h * k)));
}

export function widgets(view, t, { data, error, list, cards, now, age, left, usd, short, source }) {
  const w = px("summary") - EDGE, x = screen().w - EDGE - w, high = view.sizes?.column?.h ?? screen().h - TOP;
  let y = 0;
  const out = [];
  // Puts a widget under the last one. Its height is known after its first frame, and then gets its glass.
  const place = (id, el, { at = 0, wide = w, end = true, go = null } = {}) => {
    const h = view.sizes?.[id]?.h ?? 0, top = y - view.scrolled, seen = top + h > -40 && top < high + 40, hot = view.hot === id;
    out.push(div().id(id).absolute().top(top).left(EDGE / 2 + at).w(wide).rounded(R).on_size_change(sized(view, id))
      .when(Boolean(go), (e) => e.cursor_pointer().active((s) => s.opacity(0.88)).on_click(go).on_hover((on, cx) => { view.hot = on ? id : view.hot === id ? null : view.hot; cx.notify(); }))
      .children(seen ? glass({ x: x + at, y: TOP + top, w: wide, h, r: R }) : [])
      .when(Boolean(go), (e) => e.child(div().absolute().top(0).left(0).w(wide).h(h).rounded(R).bg("#ffffff1c").opacity(hot ? 1 : 0).transition("opacity", 200)))
      .child(el.relative()));
    if (end) y += h + GAP;
  };
  const text = (s, size, color, more = (e) => e) => more(div().text_size(size).text_color(color)).child(s);
  const note = (id, s, color = t.muted) => place(id, v_flex().p(16).child(text(s, 12.5, color)));

  if (data?.limits) {
    const half = (w - GAP) / 2, old = now - data.limits.at > 600000;
    const limit = (id, name, l, at, end) => {
      const over = l?.resetAt && l.resetAt <= now, used = !l || over ? 0 : Math.max(0, Math.min(100, l.used));
      const color = used >= 90 ? t.blocked : used >= 70 ? t.working : "#ffffff";
      place(id, v_flex().p(14).gap(10).items_center()
        .child(div().relative().size(76).flex().items_center().justify_center().children(ring(76, 8, used / 100, color))
          .child(h_flex().relative().items_end().child(text(l && !over ? String(Math.round(used)) : "–", 23, t.foreground, (e) => e.font_bold())).child(text("%", 12.5, t.muted, (e) => e.font_semibold().pb(3)))))
        .child(v_flex().items_center().gap(1).child(text(name, 13, t.foreground, (e) => e.font_semibold()))
          .child(text(l?.resetAt ? left(l.resetAt - now).replace("resets in", "Resets in") : "No data yet", 11.5, t.muted))
          .when(!data.limitsCoverWsl, (e) => e.child(text("Windows account", 11.5, t.dim)))
          .when(old, (e) => e.child(text(`Read ${age(now - data.limits.at)}`, 11.5, t.dim)))), { at, wide: half, end });
    };
    limit("w-5h", "5 hours", data.limits.session, 0, false);
    limit("w-week", "This week", data.limits.weekly, half + GAP, true);
  }
  if (!data) note("w-wait", error ? `Could not read your sessions: ${error}` : "Reading your sessions…", error ? t.blocked : t.muted);
  else if (error) note("w-error", `Could not refresh: ${error}`, t.blocked);

  const asks = asksOf(list, cards);
  if (asks.length) place("w-asks", v_flex().p(10).gap(2)
    .child(text(asks.length > 1 ? `${asks.length} need you` : "Needs you", 12.5, t.foreground, (e) => e.px(6).pt(4).pb(2).font_bold()))
    .children(asks.map((a) => h_flex().id(`ask-${a.id}`).p(6).gap(10).items_start().rounded(12).when(Boolean(a.go), (el) => el.cursor_pointer().tooltip(`Go to ${a.name}`).hover((s) => s.bg(t.hover)).on_click(a.go))
      .child(div().mt(1).child(mark(t, "blocked")))
      .child(v_flex().flex_1().min_w(0).child(text(a.name, 14, t.foreground, (e) => e.font_semibold())).child(text(short(a.text, 160), 12.5, t.muted))))));

  const project = (p) => {
    const id = `project-${p.wsl ?? ""}${p.folder}`, open = view.open.has(id), m = p.milestone;
    const more = (label, s) => v_flex().pt(6).child(text(label, 11.5, t.dim)).child(text(s, 12.5, t.muted));
    const facts = factsOf(p, now, age);
    place(id, v_flex().px(16).pt(12).pb(14).gap(3)
      .child(h_flex().h(24).gap(8).items_center()
        .child(text(p.name, 14, t.foreground, (e) => e.flex_1().min_w(0).truncate().font_semibold()))
        .when(Boolean(p.status), (el) => el.child(div().id(`status-${id}`).tooltip(WORDS[p.status]).child(mark(t, p.status))))
        .child(div().id(`more-${id}`).size(26).mr(-7).flex_none().flex().items_center().justify_center().rounded(13).text_color(t.muted).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(open ? "Show less" : "Show the last prompt, commit and cost")
          .on_click((_e, cx) => { cx.stop_propagation(); open ? view.open.delete(id) : view.open.add(id); cx.notify(); })
          .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(13))))
      .child(text(m ? (open ? m.text : short(m.text, 110)) : "Nothing recorded yet", 12.5, m ? t.foreground : t.muted, (e) => e.line_height(1.4)))
      .when(Boolean(p.next), (el) => el.child(h_flex().items_start().gap(6).text_size(12.5).line_height(1.4)
        .child(div().flex_none().font_semibold().text_color(t.foreground).child("Next")).child(div().flex_1().min_w(0).text_color(t.muted).child(open ? p.next : short(p.next, 70)))))
      .when(open && Boolean(p.prompt), (el) => el.child(more("Last prompt", p.prompt)))
      .when(open && Boolean(p.commit), (el) => el.child(more(`Last commit, ${age(now - (p.commit?.at ?? 0))}`, p.commit?.text ?? "")))
      .when(open, (el) => el.child(more("Details", [m ? `From the ${source[m.source]}` : null, `on ${p.branch ?? "no branch"}`, `about ${usd(p.cost7)} in 7 days`].filter(Boolean).join(", "))))
      .when(Boolean(facts), (el) => el.child(text(facts, 11.5, t.dim, (e) => e.pt(2))))
      .when(Boolean(p.wsl) && now - p.readAt > 600000, (el) => el.child(text(`WSL is off. Read ${age(now - p.readAt)}`, 11.5, t.dim))),
    { go: p.space ? () => run("space.select", { id: p.space }) : null });
  };
  const recent = cards.filter((c) => c.agents.length || now - c.lastAt < 30 * DAY), older = cards.filter((c) => !recent.includes(c));
  recent.forEach(project);
  if (data && !recent.length) note("w-none", "No project had activity in the last 30 days.");
  if (older.length) place("w-older", h_flex().h(36).px(16).gap(6).items_center().child(text(`Quiet for 30 days (${older.length})`, 12.5, t.muted, (e) => e.flex_1()))
    .child(svg(`mods/workspace-chrome/chevron-${view.old ? "down" : "right"}.svg`).size(12).text_color(t.muted)), { go: (_e, cx) => { view.old = !view.old; cx.notify(); } });
  if (view.old) older.forEach(project);

  if (data) {
    const [estimate, running] = footnotes(data, list, asks);
    place("w-cost", v_flex().px(16).pt(12).pb(14).gap(8)
      .child(h_flex().justify_between().children([["Today", data.cost.today], ["7 days", data.cost.week], ["This month", data.cost.month]].map(([label, n]) =>
        v_flex().child(text(usd(n), 16, t.foreground, (e) => e.font_bold())).child(text(label, 11.5, t.muted)))))
      .child(text(estimate, 11.5, t.dim))
      .child(text(running, 11.5, t.dim)));
  }
  const most = Math.max(0, y - GAP + EDGE - high);
  if (view.scrolled > most && high) view.scrolled = most;
  return div().id("widgets").relative().size_full().overflow_hidden().on_size_change(sized(view, "column"))
    .on_scroll_wheel((e, cx) => {
      const next = Math.max(0, Math.min(most, view.scrolled - (e.delta?.y ?? 0) / zoom()));
      if (next !== view.scrolled) { view.scrolled = next; cx.notify(); }
    })
    .children(out).children(view.scrolled > 0 ? fade(x - EDGE / 2, w + EDGE) : [])
    // Shows how far the column is scrolled; it can't be dragged.
    .when(most > 0, (el) => el.child(div().absolute().top((view.scrolled * high) / (most + high)).right(1).w(4).h((high * high) / (most + high)).rounded(2).bg("#ffffff59")));
}
