/** Where each pane of a split tab is. `root`: its tree, from shared("liquid.trees"). Returns { pane: { x, y, w, h } } inside `area`, the way the app lays them out. */
export function places(root, area, gap) {
  const out = {};
  const walk = (node, a) => {
    const kids = node.children;
    if (!kids.length) { out[node.id] = a; return; }
    const [at, long] = node.type === "column" ? ["y", "h"] : ["x", "w"];
    const free = a[long] - gap * (kids.length - 1) - kids.reduce((n, k) => n + (k.size.px ?? 0), 0);
    const all = kids.reduce((n, k) => n + (k.size.weight ?? 0), 0);
    let from = a[at];
    for (const k of kids) {
      const size = k.size.px ?? (free * k.size.weight) / all;
      walk(k, { ...a, [at]: from, [long]: size });
      from += size + gap;
    }
  };
  walk(root, area);
  return out;
}
