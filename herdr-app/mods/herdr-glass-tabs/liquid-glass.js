// Liquid Glass: draws one glass surface. A mod can't import from another mod, so the mods that
// draw glass each hold this same file; ~/.dadanx/dadanx.test.mjs checks that they stay the same.
//
// Herdr can't blur what is behind a block, so a surface paints a blurred copy of the wallpaper,
// placed where the real one is. Clips are square here: round corners are cut as thin rows, whose
// steps the rim hides. Every length is in the px a mod writes.
import { Background, PathBuilder, div, image } from "gpui-kit";
import { appHome, checking, exec, layout, setShared, settings, shared } from "herdr";

export const zoom = () => Number(settings()?.zoom) || 1;
export function screen() {
  const v = checking() ? null : globalThis.window?.viewport_size?.();
  return { w: (v?.width || 1920) / zoom(), h: (v?.height || 1032) / zoom() };
}

const FOLDER = "backgrounds/frost/";
const picture = () => layout()?.background?.image ?? null;
const quote = (s) => `'${s.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;
/** The blurred copies of the wallpaper shown now, or null. */
export const frost = () => { const f = shared("liquid.frost"); return f && f.of === picture() ? f : null; };
// Makes them, once per picture and start. One mod calls this.
export function makeFrost(view, cx) {
  const of = picture();
  if (checking() || !of || view.frosting === of) return;
  view.frosting = of;
  cx.spawn(async () => {
    try {
      const dir = `${appHome()}/`.replace(/\\/g, "/");
      const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        `$env:FROST_PICTURE=${quote(dir + of)}; $env:FROST_OUT=${quote(dir + FOLDER)}; & ([scriptblock]::Create([IO.File]::ReadAllText(${quote(`${dir}mods/herdr-glass-chrome/frost.ps1`)})))`], { timeout: 60000 });
      if (r.code !== 0) throw new Error(r.stderr.trim());
      if (picture() === of) setShared("liquid.frost", { of, ...JSON.parse(r.stdout) }); // else another one was picked meanwhile
    } catch (e) { console.error(`No frost for ${of}: ${e.message ?? e}`); }
  });
}

// Rows of a round corner: [from, to, inset], as few as keep each step under a pixel.
const corners = new Map();
function corner(r) {
  if (corners.has(r)) return corners.get(r);
  const at = (y) => r - Math.sqrt(Math.max(0, r * r - (r - y) ** 2)), rows = [];
  for (let y = 0; y < r;) {
    let to = y + 1;
    while (to < r && at(y + 0.5) - at(to + 0.5) < 1) to++;
    rows.push([y, to, Math.ceil(at((y + to) / 2))]);
    y = to;
  }
  corners.set(r, rows);
  return rows;
}

const PATHS = new Map();
function rounded(w, h, r, stroke) {
  const key = `${w},${h},${r},${stroke}`;
  if (PATHS.has(key)) return PATHS.get(key);
  if (PATHS.size > 200) PATHS.clear();
  const o = stroke ? stroke / 2 : 0, a = r - o, p = stroke ? PathBuilder.stroke(stroke) : PathBuilder.fill();
  const path = p.move_to(r, o).line_to(w - r, o).arc_to(a, a, 0, false, true, w - o, r).line_to(w - o, h - r).arc_to(a, a, 0, false, true, w - r, h - o)
    .line_to(r, h - o).arc_to(a, a, 0, false, true, o, h - r).line_to(o, r).arc_to(a, a, 0, false, true, r, o).close().build();
  PATHS.set(key, path);
  return path;
}
const lay = (el) => el.absolute().top(0).left(0);
export const fill = (w, h, r, angle, from, to) => lay(globalThis.window.paint_path(rounded(w, h, r, 0), Background.linear_gradient(angle, from, to))).w(w).h(h);
const line = (w, h, r, width, angle, from, to) => lay(globalThis.window.paint_path(rounded(w, h, r, width), Background.linear_gradient(angle, from, to))).w(w).h(h);
const stop = (color, at) => Background.stop(color, at);

// A picture cut to a round shape. `at`: where the whole picture goes, seen from the shape's corner. see: its opacity.
export function cut(file, at, w, h, r, see) {
  // Rows end on whole screen pixels, and each reaches 1 px under the next, wider one: no seams at
  // a zoom that isn't whole. See-through rows would show that overlap, so they only meet.
  const z = zoom(), whole = (n) => Math.round(n * z) / z, lap = see < 1 ? 0 : 1, rows = corner(r);
  const band = (from, to, inset) => div().absolute().left(inset).top(whole(from)).w(w - 2 * inset).h(whole(to) - whole(from)).overflow_hidden()
    .child(image(FOLDER + file).opacity(see).absolute().left(at.x - inset).top(at.y - whole(from)).w(at.w).h(at.h));
  return [...rows.map(([a, b, i]) => band(a, b + lap, i)), band(r, h - r, 0), ...rows.map(([a, b, i]) => band(h - b - lap, h - a, i))];
}

/**
 * The layers of a glass surface, to put first in a `relative()` box with its corner at the surface's.
 * x, y: its place in the window. thick: large glass, blurs more. color, dark: the paint over the
 * frost and how strong it is as shipped; least: the same at opacity 0, where the sharp picture also
 * shows a little through the frost. white: how milky it is.
 * rim: the strength of its lit edge, 0 to 1.
 * Paths and shadows cost the most to draw, so a surface has one shadow and its paths in one go.
 */
export function glass({ x, y, w, h, r, thick = false, color = "#0b0f1c", dark = 0, least = 0, white = 0.08, rim = 1, shadow = true }) {
  if (checking() || !Number.isFinite(x + y + w + h) || !(w > 2 * r - 1) || !(h > 2 * r - 1)) return [];
  [x, y, w, h] = [x, y, w, h].map(Math.round);
  const a = (n) => Math.round(255 * Math.max(0, Math.min(1, n))).toString(16).padStart(2, "0");
  const plain = () => lay(div()).w(w).h(h).rounded(r);
  const out = shadow ? [plain().shadow_lg()] : [], f = frost(), o = opacity();
  if (f) {
    // Where a cover-fitted wallpaper sits, seen from this surface.
    const s = screen(), k = Math.max(s.w / f.w, s.h / f.h);
    out.push(...cut(thick ? f.thick : f.thin, { x: (s.w - f.w * k) / 2 - x, y: (s.h - f.h * k) / 2 - y, w: f.w * k, h: f.h * k }, w, h, r, Math.min(1, 0.6 + (0.4 * o) / FIRST)));
  } else out.push(plain().bg("#2a3350e6")); // while the frost is being made
  const paint = shade(o, dark, least);
  white *= Math.min(1, 0.25 + (0.75 * o) / FIRST);
  if (paint) out.push(plain().bg(color + a(paint)));
  if (white) out.push(plain().bg(`#ffffff${a(white)}`), fill(w, h, r, 180, stop(`#ffffff${a(white)}`, 0), stop("#ffffff00", 0.5))); // milky, lit from above
  // The rim catches light at the top left, almost vanishes, and comes back faintly at the bottom right.
  out.push(line(w, h, r, 1.25, 135, stop(`#ffffff${a(0.95 * rim)}`, 0), stop(`#ffffff${a(0.08 * rim)}`, 0.4)));
  out.push(line(w, h, r, 1.25, 135, stop("#ffffff00", 0.8), stop(`#ffffff${a(0.26 * rim)}`, 1)));
  return out;
}

/** The theme for text on glass: Herdr's own blocks sit on dark and use the layout's fainter grays. */
export const onGlass = (t) => ({ ...t, muted: "#ffffffeb", dim: "#ffffffdb" });

/** Appearance's Glass opacity, 0 (clear) to 100 (solid). FIRST is the look it shipped with. */
export const FIRST = 30;
const within = (n, max) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : null);
/** From the top block's props. Before `opacity` they had `solid`, 0 to 1, where 1 was three quarters dark. */
export const opacityOf = (p) => within(p?.opacity, 100) ?? Math.round(FIRST + 52.5 * (within(p?.solid, 1) ?? 0));
export const saved = () => opacityOf(node("top")?.content?.props);
/** What to draw: while the slider moves, its value, until the file no longer says what it said then. */
export const opacity = () => { const p = shared("liquid.preview"), now = saved(); return p?.from === now ? within(p.to, 100) ?? now : now; };
/** How strong a surface's paint is at opacity `o`: `least` at 0, `dark` as shipped, 1 at 100. */
export const shade = (o, dark, least) => (o < FIRST ? least + ((dark - least) * o) / FIRST : dark + ((1 - dark) * (o - FIRST)) / (100 - FIRST));

/** For on_size_change: keeps an element's size under `key` on the view, for its glass. */
export const sized = (view, key) => (size, cx) => {
  const s = { w: size.width / zoom(), h: size.height / zoom() }, was = (view.sizes ??= {})[key];
  if (was && Math.abs(was.w - s.w) < 0.5 && Math.abs(was.h - s.h) < 0.5) return;
  view.sizes[key] = s;
  cx.notify();
};
export function node(id, from = layout()) {
  if (from?.id === id) return from;
  for (const child of from?.children ?? []) { const found = node(id, child); if (found) return found; }
  return null;
}
/** The layout's measures: columns keep half a gap on each side, so any of them can be hidden. */
export const EDGE = 14, TOP = 72, RADIUS = 26;
export const px = (id) => { const n = node(id); return !n || n.hidden ? 0 : n.size?.px ?? 0; };
