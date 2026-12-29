// Liquid Dock's layout settings: what each may be, and where they put the blocks. They are the prop `layout`
// of the block "top", next to `opacity`. No imports, so the install script can use this file too. A mod can't
// import from another mod, so the ones that need it each hold it; ~/.dadanx/dadanx.test.mjs checks they are the same.

/** The default comes first. */
export const CHOICES = { projects: ["dock", "sidebar"], dock: ["bottom", "top", "left"], size: ["medium", "small", "large"], names: ["hover", "always"], summary: ["right", "left"] };
/** Parts of Summary, shown unless `false`. */
export const SWITCHES = ["limits", "costs", "next"];
/** [from, to, default] */
export const SLIDERS = { spacing: [0, 24, 10], corners: [0, 26, 16], terminal: [60, 100, 94] };
export const TILES = { small: 44, medium: 58, large: 72 };
/** The Dock is EDGE from the window's edge, its tiles PAD from its own; a name below a tile needs NAME (in a column, along it). */
export const EDGE = 8, PAD = 10, NAME = 15;
export const SIDEBAR = 256, TOOLBAR = 52, TABS = 30;
const WIDGETS = 340, LEAST = 280, NARROW = 900;

/** Every setting, from the props of "top": what is missing or odd counts as the default. */
export function settingsOf(props) {
  const p = Object(props?.layout), out = {};
  for (const [k, all] of Object.entries(CHOICES)) out[k] = all.includes(p[k]) ? p[k] : all[0];
  for (const k of SWITCHES) out[k] = p[k] !== false;
  for (const [k, [from, to, first]] of Object.entries(SLIDERS)) out[k] = Number.isFinite(p[k]) && p[k] >= from && p[k] <= to ? Math.round(p[k]) : first;
  return out;
}
/** The settings to draw while a slider moves. `preview` { key, from, to } counts until the file no longer says `from`. */
export const previewed = (s, preview) => (preview && s[preview.key] === preview.from ? settingsOf({ layout: { ...s, [preview.key]: preview.to } }) : s);

/** Summary's column: its widgets' width `w`, how far they are from the window's edge (`out`), the block's `px`, and whether a window `wide` px has room for it. */
export function column(s, wide) {
  const out = Math.max(EDGE, s.spacing), w = Math.max(LEAST, Math.min(WIDGETS, Math.round(wide - 1000)));
  return { w, out, px: w + out + Math.max(14, s.spacing) - s.spacing, fits: wide >= NARROW };
}

const find = (id, from) => (from?.id === id ? from : (from?.children ?? []).reduce((found, child) => found ?? find(id, child), null));
const parent = (id, from) => ((from?.children ?? []).some((c) => c.id === id) ? from : (from?.children ?? []).reduce((found, child) => found ?? parent(id, child), null));

/** Puts the blocks of the layout `root` where the settings `s` say, for a window `wide` px. Everything else in it stays. */
export function arrange(root, s, wide = 1920) {
  const [desk, stage, win, projects, summary, main, panel] = ["desk", "stage", "window", "projects", "summary", "main", "panel"].map((id) => find(id, root));
  if (!desk || !stage || !win) return root;
  const put = (node, box, first) => {
    const from = parent(node.id, root).children;
    from.splice(from.indexOf(node), 1);
    first ? box.children.unshift(node) : box.children.push(node);
  };
  if (summary) { put(summary, desk, s.summary === "left"); summary.size = { px: column(s, wide).px }; }
  if (projects) {
    const side = s.projects === "sidebar", was = Boolean(projects.content.props?.sidebar);
    if (side) put(projects, win, true);
    else put(projects, s.dock === "left" ? desk : stage, s.dock !== "bottom"); // after Summary: the Dock is outermost
    projects.size = { px: side ? SIDEBAR : EDGE + 2 * PAD + TILES[s.size] + (s.names === "always" && s.dock !== "left" ? NAME : 0) };
    projects.content.props = side ? { sidebar: true } : { dock: true };
    projects.window_drag = true;
    if (was !== side || !side) delete projects.hidden; // only the sidebar has a button that hides it
  }
  win.padding = s.spacing;
  const pane = main?.content?.pane;
  if (pane) pane.radius = Math.min(8, s.corners);
  if (panel) panel.radius = Math.min(10, s.corners);
  return root;
}

/** Where the Mac window is on a screen `w` by `h`, and how wide its sidebar is (0: none). `px(id)`: a block's size now, 0 when hidden. */
export function frame(s, { w, h }, px) {
  const side = s.projects === "sidebar", dock = side ? 0 : px("projects"), sum = px("summary"), g = s.spacing;
  const x = (s.dock === "left" ? dock : 0) + (s.summary === "left" ? sum : 0) + g, right = (s.summary === "left" ? 0 : sum) + g;
  const y = (s.dock === "top" ? dock : 0) + g, below = (s.dock === "bottom" ? dock : 0) + g;
  return { x, y, w: w - x - right, h: h - y - below, side: side ? px("projects") : 0 };
}
