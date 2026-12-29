// Summary on one sheet of glass (layout props { glass: true }): what needs the user first, then
// where each project stands. No cards: spacing and hairlines divide it. Data is main.js's.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run } from "herdr";

const DAY = 86400000;
const WORDS = { working: "Working", blocked: "Needs you", done: "Finished", idle: "Idle" };

// Light on the top edge, strongest in the middle, clear of the round corners.
const sheen = () => h_flex().absolute().top(0).left(18).right(18).h(1).children(Array.from({ length: 24 }, (_, i) => div().flex_1().h(1).bg("#ffffff" + Math.round(80 * Math.sin(Math.PI * (i + 0.5) / 24)).toString(16).padStart(2, "0"))));
function mark(t, status) {
  const box = (el) => h_flex().size(16).flex_none().items_center().justify_center().child(el);
  if (status === "working") return box(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.working).spin(900));
  if (status === "blocked") return div().size(16).flex_none().rounded(5).bg(t.blocked).text_size(11).font_bold().text_color("#1a0d10").flex().items_center().justify_center().child("!");
  if (status === "done") return box(div().size(8).rounded(4).bg(t.done));
  return box(div().size(8).rounded(4).border(1.5).border_color(t.idle));
}

export function glass(view, t, { data, error, list, cards, now, age, left, usd, short, source }) {
  const heading = (text) => div().px(8).pb(4).text_size(11).font_semibold().text_color(t.dim).child(text);
  const line = () => div().h(1).mx(8).my(12).flex_none().bg(t.border);
  const note = (text, color = t.dim) => div().px(8).text_size(12).text_color(color).child(text);

  // An agent stopped at a question on its screen, or one that asked through its report.
  const asks = [
    ...list.filter((a) => a.status === "blocked").map((a) => ({ id: a.address, name: cards.find((c) => c.agents.includes(a))?.name ?? a.space_name, text: "Waits for an answer in its tab.", go: () => run("pane.focus", { terminal: a.address }) })),
    ...cards.filter((c) => c.question && !c.agents.some((a) => ["blocked", "working"].includes(a.status))).map((c) => ({ id: c.key, name: c.name, text: c.question, go: c.agents[0] ? () => run("pane.focus", { terminal: c.agents[0].address }) : c.space ? () => run("space.select", { id: c.space }) : null })),
  ];
  const needs = asks.map((a) => h_flex().id(`ask-${a.id}`).p(8).gap(8).items_start().rounded(10).flex_none()
    .when(Boolean(a.go), (el) => el.cursor_pointer().tooltip(`Go to ${a.name}`).hover((s) => s.bg(t.hover)).active((s) => s.bg(t.selected)).on_click(a.go))
    .child(div().mt(2).child(mark(t, "blocked")))
    .child(v_flex().flex_1().min_w(0).gap(2).child(div().text_size(13).font_semibold().text_color(t.foreground).child(a.name)).child(div().text_size(12).text_color(t.muted).child(short(a.text, 160)))));

  const project = (p) => {
    const id = `${p.wsl ?? ""}${p.folder}`, open = view.open.has(id), m = p.milestone;
    const more = (label, text) => v_flex().pt(4).gap(1).child(div().text_size(11).text_color(t.dim).child(label)).child(div().text_size(12).text_color(t.muted).child(text));
    const facts = [m ? age(now - m.at) : null, p.branch && !/^(?:main|master)$/.test(p.branch) ? p.branch : null, p.dirty ? `${p.dirty} uncommitted` : null].filter(Boolean).join(" · ");
    return v_flex().id(`project-${id}`).flex_none().p(8).gap(2).rounded(10)
      .when(Boolean(p.space), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).active((s) => s.bg(t.selected)).on_click(() => run("space.select", { id: p.space })))
      .child(h_flex().h(20).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(p.name))
        .when(Boolean(p.status), (el) => el.child(div().id(`status-${id}`).tooltip(WORDS[p.status]).child(mark(t, p.status))))
        .child(div().id(`more-${id}`).size(26).mr(-7).flex_none().flex().items_center().justify_center().rounded(8).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(open ? "Show less" : "Show the last prompt, commit and cost")
          .on_click((_e, cx) => { cx.stop_propagation(); open ? view.open.delete(id) : view.open.add(id); cx.notify(); })
          .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(12))))
      .child(div().text_size(12.5).line_height(1.4).text_color(m ? t.foreground : t.dim).child(m ? (open ? m.text : short(m.text, 110)) : "Nothing recorded yet"))
      .when(Boolean(p.next), (el) => el.child(h_flex().items_start().gap(6).text_size(12).line_height(1.4)
        .child(div().flex_none().text_color(t.accent).child("Next")).child(div().flex_1().min_w(0).text_color(t.muted).child(open ? p.next : short(p.next, 80)))))
      .when(open && Boolean(p.prompt), (el) => el.child(more("Last prompt", p.prompt)))
      .when(open && Boolean(p.commit), (el) => el.child(more(`Last commit, ${age(now - (p.commit?.at ?? 0))}`, p.commit?.text ?? "")))
      .when(open, (el) => el.child(more("Details", [m ? `From the ${source[m.source]}` : null, `on ${p.branch ?? "no branch"}`, `about ${usd(p.cost7)} in 7 days`].filter(Boolean).join(", "))))
      .child(div().pt(2).text_size(11).text_color(t.dim).child(facts))
      .when(Boolean(p.wsl) && now - p.readAt > 600000, (el) => el.child(div().text_size(11).text_color(t.dim).child(`WSL is off. Read ${age(now - p.readAt)}`)));
  };

  const recent = cards.filter((c) => c.agents.length || now - c.lastAt < 30 * DAY), older = cards.filter((c) => !recent.includes(c));
  const count = (...s) => list.filter((a) => s.includes(a.status)).length;
  const asking = asks.length - count("blocked");
  const agentsNow = [[count("working"), "working"], [asks.length, "waiting for you"], [Math.max(0, count("idle", "done") - asking), "idle"]].filter(([n]) => n).map((x) => x.join(" ")).join(" · ") || "None running";
  const body = !data ? [note(error ? `Could not read your sessions: ${error}` : "Reading your sessions…", error ? t.blocked : t.dim)] : [
    ...(error ? [note(`Could not refresh: ${error}`, t.blocked), line()] : []),
    ...(needs.length ? [heading("Needs you"), ...needs, line()] : []),
    heading("Projects"),
    ...(recent.length ? recent.map(project) : [note("No project had activity in the last 30 days.")]),
    ...(older.length ? [h_flex().id("summary-old").h(28).px(8).gap(6).flex_none().items_center().rounded(10).text_size(12).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { view.old = !view.old; cx.notify(); }).child(`Quiet for 30 days (${older.length})`).child(svg(`mods/workspace-chrome/chevron-${view.old ? "down" : "right"}.svg`).size(11))] : []),
    ...(view.old ? older.map(project) : []),
    line(),
    heading("Agents now"), note(agentsNow, t.muted),
    line(),
    heading("Cost"),
    h_flex().px(8).gap(16).flex_none().children([["Today", data.cost.today], ["7 days", data.cost.week], ["This month", data.cost.month]].map(([label, n]) =>
      v_flex().child(div().text_size(13).font_semibold().text_color(t.foreground).child(usd(n))).child(div().text_size(11).text_color(t.dim).child(label)))),
    div().px(8).pt(4).text_size(11).text_color(t.dim).child(["Estimate at API prices, not a bill.", ...(Object.keys(data.cost.unpriced).length ? [`Not counted: ${Object.keys(data.cost.unpriced).join(", ")}.`] : [])].join(" ")),
    ...(data.limits ? [line(), heading(data.limitsCoverWsl ? "Limits" : "Limits, Windows account"),
      note([["Session", data.limits.session], ["Weekly", data.limits.weekly]].filter(([, l]) => l?.resetAt).map(([n, l]) => `${n} ${left(l.resetAt - now)}`).join(" · "), t.muted)] : []),
  ];
  return v_flex().relative().size_full().min_h(0).bg(t.chrome)
    .child(h_flex().h(44).pl(16).pr(8).flex_none().items_center()
      .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("Summary"))
      .child(div().id("summary-close").size(28).flex_none().flex().items_center().justify_center().rounded(10).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).active((s) => s.bg(t.selected)).tooltip("Hide Summary").on_click(() => run("layout.hide", { id: "summary" }))
        .child(svg("mods/herdr-glass-chrome/x.svg").size(14))))
    .child(v_flex().id("summary-list").flex_1().min_h(0).px(8).pt(4).pb(16).overflow_y_scrollbar().children(body))
    .child(sheen());
}
