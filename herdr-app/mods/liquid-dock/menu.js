// Liquid Dock's right-click menus, like the Mac's. The items for panes, tabs and projects are those of
// Herdr's `menu` mod 0.1.18 (Apache-2.0, changed; see NOTICE). Props { tab: "pane" | "tab" | "space" | "dadanx", target }, and at the
// Dock `room` (height it may take) and `low` (it stands at the lower end). Herdr opens the pane's itself, in its own frame.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, exec, keys, openOverlay, panes, props, run, spaces, terminals } from "herdr";
import { FAINT, MENU, PICKED, stop, text } from "./mac.js";

// A project's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

/** [label, command, args], or null for a line. */
export function items(p, git) {
  const tg = p?.target ?? {};
  if (p?.tab === "dadanx") return [["Open Chat", "dadanx.open", {}], [tg.on ? "Turn Dadanx Off" : "Turn Dadanx On", "dadanx.toggle", {}]];
  if (p?.tab === "tab") return [["Rename…", "tab.rename", { id: tg.id }], ["New Tab", "tab.new", { space: tg.space }], null, ["Close", "tab.close", { id: tg.id }]];
  if (p?.tab === "space") return [
    ["Rename…", "space.rename", { id: tg.id }],
    ...(git ? [["New Worktree…", "worktree", { space: tg.id, action: "new" }], ["Open Worktree…", "worktree", { space: tg.id, action: "open" }]] : []),
    ...(git === "linked" ? [["Remove Worktree…", "worktree", { space: tg.id, action: "remove" }]] : []),
    null, ["Close", "space.close", { id: tg.id }],
  ];
  // A kept helper can go back under its parent, still running. Once right-clicks go to the program, Shift+right-click still opens this menu.
  const all = terminals(), term = all.find((x) => x.address === tg.terminal), parent = term?.parent && all.find((x) => x.address === term.parent);
  const toProgram = term?.labels?.["herdr.right-click"] === "program", inTab = panes().some((pane) => pane.pane === tg.pane);
  return [
    ...(inTab ? [["Rename…", "pane.rename", { pane: tg.pane }], ["Split Right", "pane.split", { direction: "right", pane: tg.pane }], ["Split Down", "pane.split", { direction: "down", pane: tg.pane }], ["Zoom", "pane.zoom", { pane: tg.pane }]] : []),
    ...(term ? [[toProgram ? "Use Herdr's Right-Click Menu" : "Send Right-Clicks to Program", "terminal.right_click", { terminal: term.address, to: toProgram ? "menu" : "program" }]] : []),
    ...(parent ? [[`Send Back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
    ...(inTab ? [null, ["Close Pane", "pane.close", { pane: tg.pane }]] : []),
  ];
}

// The key bound to a command: `pane.split:right` binds pane.split with { direction: "right" }.
const shortcut = (name, args) => (keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${Object.values(args)[0]}`))?.keys ?? "")
  .split(" ")[0].split("-").filter(Boolean).map((k) => k[0].toUpperCase() + k.slice(1)).join(" ");

export class Menu {
  constructor(view, cx) {
    this.at = -1; // nothing is blue until the pointer or an arrow key comes
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props(), space = p.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && (panes().find((x) => x.cwd && space.tabs?.some((c) => c.id === x.tab))?.cwd || space.folder);
    if (folder) cx.spawn(async (cx) => { this.git = await checkout(folder, space.machine).catch(() => null); cx.notify(); });
  }

  choose(it) {
    if (!it) return;
    const [, command, args] = it;
    closeOverlay(props().overlay);
    if (command === "worktree") openOverlay({ mod: "worktree", kind: "dialog", ...(args.action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }), props: args });
    else run(command, args);
  }

  render() {
    const p = props(), done = () => closeOverlay(p.overlay), list = items(p, this.git), real = list.flatMap((it, i) => (it ? [i] : []));
    const menu = v_flex().id("menu").track_focus(this.handle).w_full().p(5).flex_none().when(p.tab !== "pane", (el) => el.rounded(12).bg(MENU).border(1).border_color("#ffffff26").shadow_lg())
      .on_key_down((e, cx) => {
        const n = real.indexOf(this.at);
        if (e.key === "down") this.at = real[(n + 1) % real.length];
        else if (e.key === "up") this.at = real[(n <= 0 ? real.length : n) - 1];
        else if (e.key === "enter") this.choose(list[this.at]);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .children(list.map((it, i) => (!it ? div().h(1).mx(10).my(5).bg("#ffffff1f") : h_flex().id(`item-${i}`).h(24).px(10).gap(12).flex_none().items_center().rounded(7).bg(i === this.at ? PICKED : "#00000000")
        .on_hover((on, cx) => { this.at = on ? i : this.at === i ? -1 : this.at; cx.notify(); }).on_click(() => this.choose(it))
        .child(text(it[0], 13).flex_1().min_w(0).truncate()).child(text(shortcut(it[1], it[2]), 12, i === this.at ? "#ffffff" : FAINT)))));
    if (!p.room) return menu;
    const rest = div().id("menu-rest").flex_1().on_mouse_down("left", (e, cx) => { stop(e, cx); done(); });
    return v_flex().h(p.room).w_full().when(p.low, (el) => el.child(rest)).child(menu).when(!p.low, (el) => el.child(rest));
  }
}
