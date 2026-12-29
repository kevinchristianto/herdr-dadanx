// Where the panes of a split tab are, for Liquid Glass's terminals (herdr-glass-pane): Herdr tells
// a mod its panes but not their places, and the core holds the app's tab trees. The reading is done
// here because this bar stays while panes come and go: closing a pane cancels that pane's tasks.
import { checking, exec, panes, setShared, shared, terminals } from "herdr";

/** The tree of tab `id` in the core's reply to doc.get, with only what a place needs. Null if anything in it is odd. */
export function treeOf(reply, id) {
  const clean = (n) => {
    const { px, weight } = n.size ?? {}, kids = n.children ?? [];
    if (typeof n.id !== "string" || kids.length && !["row", "column"].includes(n.type)) throw new Error("not a pane or a split");
    for (const v of [px, weight]) if (v != null && !(Number.isFinite(v) && v > 0)) throw new Error("not a size");
    return { id: n.id, type: n.type, size: px == null ? { weight: weight ?? 1 } : { px }, children: kids.map(clean) };
  };
  try { return clean(reply.result.value.spaces.flatMap((s) => s.tabs ?? []).find((t) => t.id === id).root); } catch { return null; }
}
const leaves = (n) => (n.children.length ? n.children.flatMap(leaves) : [n.id]);

const READ = `'{"jsonrpc":"2.0","id":1,"method":"doc.get","params":{"name":"herdr-app"}}' | hc connect`;
const SETTLE = 400, TRIES = 3, KEEP = 12;
/** Keeps shared("liquid.trees")[tab] in step with the shown tab. Only a change in its panes or their sizes reads again. */
export function readTree(view, tab, cx) {
  const mates = panes().filter((p) => p.tab === tab), known = shared("liquid.trees") ?? {};
  if (checking() || mates.length < 2 || mates.some((p) => p.zoomed)) return;
  const size = new Map(terminals().map((t) => [t.address, `${t.cols}x${t.rows}`]));
  const key = mates.map((p) => `${p.pane} ${size.get(p.terminal)}`).join();
  if (known[tab]?.key === key || view.tree?.tab === tab && view.tree.key === key) return;
  view.tree = { tab, key, panes: mates.map((p) => p.pane) };
  if (view.readingTree) return;
  view.readingTree = true;
  cx.spawn(async (cx) => {
    for (let want, tries = 0; want !== view.tree;) {
      if (want?.key !== view.tree.key) tries = 0;
      want = view.tree;
      // While a divider or the window is dragged the old tree stays, and one reading follows.
      if (tries || shared("liquid.trees")?.[want.tab]) await cx.sleep(tries ? 1000 : SETTLE);
      if (want !== view.tree) continue;
      try {
        const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", READ], { timeout: 10000 });
        const root = treeOf(JSON.parse(r.stdout), want.tab), has = new Set(root ? leaves(root) : []);
        if (!want.panes.every((p) => has.has(p))) throw new Error("the saved tree doesn't hold them yet, or its format changed");
        const { [want.tab]: _old, ...others } = shared("liquid.trees") ?? {};
        setShared("liquid.trees", Object.fromEntries([...Object.entries(others).slice(1 - KEEP), [want.tab, { key: want.key, root }]]));
      } catch (e) {
        if (++tries < TRIES) { if (want === view.tree) view.tree = { ...want }; } // read again
        else console.error(`No places for split panes: ${e.message ?? e}`);
      }
    }
    view.readingTree = false;
  });
}
