// Everything of Liquid Dock that lies on the wallpaper, below the text: the Mac window (a dark sheet over
// the blurred wallpaper, drawn natively) and the lens glass of the Dock and of Summary's widgets. That glass
// bends the wallpaper at its edge; lens.exe (source: lens.cs) makes it as pictures. Each part says where its
// surface is (shared "lens.want.<block>", see lens.js); what is missing is made in one run once their sizes
// have been quiet for a moment. Until then, or if it fails, a surface shows the blurred wallpaper.
import { div, image } from "gpui-kit";
import { appHome, checking, exec, layout, setShared, shared, window } from "herdr";
import { cut, frost, node, opacity, px, screen, shade, zoom } from "./liquid-glass.js";
import { LINE, look } from "./mac.js";
import { frame } from "./settings.js";

const FOLDER = "backgrounds/lens/", MARGIN = 48;
// r, bezel, depth, blur: the shape of the glass and what is seen through it. dark: its paint as shipped.
// white: how milky it is. faint, goal: the faintest text on it and the contrast that must have. flips: it may take dark text.
const KINDS = {
  dock: { bezel: 22, depth: 48, blur: 3, dark: 0.1, white: 0.07, faint: 1, goal: 3.1, flips: true }, // marks only
  named: { bezel: 22, depth: 48, blur: 3, dark: 0.1, white: 0.07, faint: 1, goal: 4.6, flips: true }, // names too
  widget: { bezel: 20, depth: 40, blur: 40, dark: 0.3, white: 0.07, faint: 0.72, goal: 4.6 },
};
const DARK = "#10121a", LIGHT = "#f4f5f8"; // paints

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const over = (top, a, under) => under.map((v, i) => v * (1 - a) + top[i] * a);
const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
// The least paint that makes `text` readable on glass colored `seen`.
function need(seen, paint, text, { white, faint, goal }) {
  const fine = (a) => { const under = over([255, 255, 255], white, over(rgb(paint), a, rgb(seen))); return contrast(over(rgb(text), faint, under), under) >= goal; };
  if (fine(0)) return 0;
  let short = 0, enough = 1;
  while (enough - short > 0.005) { const a = (short + enough) / 2; if (fine(a)) enough = a; else short = a; }
  return enough;
}
/** Light or dark text on the glass in `file` (its name ends in the brightest and darkest color it shows), and the paint under it at opacity `o`. */
export function tone(file, kind, o) {
  const k = KINDS[kind], [, hi, lo] = /-([0-9a-f]{6})-([0-9a-f]{6})\.png$/.exec(file) ?? [null, "ffffff", "000000"], base = shade(o, k.dark, 0);
  const light = need(`#${hi}`, DARK, "#ffffff", k);
  if (light > base && k.flips) {
    const dark = need(`#${lo}`, LIGHT, DARK, { ...k, white: k.white * 0.55 }); // its lower end is less milky
    if (dark < light) return { light: false, paint: LIGHT, much: Math.max(base, dark) };
  }
  return { light: true, paint: DARK, much: Math.max(base, light) };
}
// The blurred wallpaper is never brighter than this (frost.ps1 caps it), so this much paint keeps light text readable on it.
const FROST = "#565656", least = Object.fromEntries(Object.entries(KINDS).map(([kind, k]) => [kind, need(FROST, DARK, "#ffffff", k)]));
const hex = (n) => Math.round(255 * n).toString(16).padStart(2, "0");

/** How strong the sidebar's paint is at opacity `o`: at 0 still enough for its gray text. */
export const sheet = (o) => shade(o, 0.72, 0.55);
/** The Mac window's body. */
export function body() {
  const s = look(), at = Object.fromEntries(Object.entries(frame(s, screen(), px)).map(([k, v]) => [k, Math.round(v)])), { x, y, w, h, side } = at, r = s.corners, f = frost(), full = screen();
  if (!(w > 2 * r + 1) || !(h > 2 * r + 1)) return [];
  const box = () => div().absolute().left(x).top(y).w(w).h(h).rounded(r), k = f && Math.max(full.w / f.w, full.h / f.h);
  const wall = f ? cut(f.thick, { x: (full.w - f.w * k) / 2 - x, y: (full.h - f.h * k) / 2 - y, w: f.w * k, h: f.h * k }, w, h, r, 1) : [div().size_full().rounded(r).bg("#2a3350")];
  return [
    box().shadow_2xl(), box().shadow_lg(), box().children(wall),
    div().absolute().left(x + side).top(y).w(w - side).h(h).rounded_r(r).when(!side, (el) => el.rounded(r)).bg(`#1c1c1e${hex(s.terminal / 100)}`),
    ...(side ? [div().absolute().left(x).top(y).w(side).h(h).rounded_l(r).bg(`#2a2a2f${hex(sheet(opacity()))}`), div().absolute().left(x + side - 1).top(y).w(1).h(h).bg(LINE)] : []),
    div().absolute().left(x - 0.5).top(y - 0.5).w(w + 1).h(h + 1).rounded(r + 0.5).border(0.5).border_color("#000000aa"), box().border(1).border_color("#ffffff26"),
  ];
}

const scale = () => zoom() * (shared("lens.display") || 1);
/** The surfaces shown now, each with the key of its pictures: everything they depend on. */
export function wanted() {
  const z = scale(), s = screen(), px = (n) => Math.round(n * z), n = (v) => String(Math.round(v * z * 100) / 100), of = layout()?.background?.image ?? "";
  return ["projects", "summary"].flatMap((part) => {
    const at = node(part);
    return !at || at.hidden || at.content?.props?.sidebar ? [] : shared(`lens.want.${part}`) ?? [];
  }).flatMap((want) => {
    const k = KINDS[want.kind];
    if (!k || want.w < 2 * want.r || want.h < 2 * want.r || want.y + want.h < -20 || want.y > s.h + 20) return [];
    // Whole screen pixels, so the pictures are never stretched.
    const box = [want.x, want.y, want.w, want.h].map(px), args = [...box, n(want.r), n(k.bezel), n(k.depth), px(k.blur), k.white].join();
    return [{ ...want, k, z, box, args, key: [of, px(s.w), px(s.h), z, args].join("|"), shape: [z, box[2], box[3], want.r, k.white].join() }];
  });
}

/** The layers of every surface, and whether text on each is light (shared "lens.light"). */
export function draw(view, cx) {
  const o = opacity(), made = shared("lens.made") ?? {}, was = shared("lens.light") ?? {}, light = { ...was }, views = (view.seen ??= {}), edges = (view.edges ??= new Map()), f = frost(), full = screen();
  const out = wanted().flatMap(({ id, kind, k, r, x, y, w, h, z, box: [X, Y, W, H], key, shape }) => {
    const art = made[key], t = art && tone(art.glass, kind, o), at = views[id]?.key === key ? views[id] : (views[id] = { key, there: Boolean(art) }), out = [];
    const m = Math.round(MARGIN * z), pic = (file) => image(FOLDER + file).absolute().left((X - m) / z).top((Y - m) / z).w((W + 2 * m) / z).h((H + 2 * m) / z);
    const box = () => div().absolute().left(X / z).top(Y / z).w(W / z).h(H / z).rounded(r);
    light[id] = t?.light ?? true;
    if (art) edges.set(shape, art.edge);
    if (art && !at.since) {
      at.since = Date.now();
      cx.timer.after(420, (cx) => cx.notify()); // once more, without the blurred wallpaper
      if (!at.there) cx.timer.after(40, (cx) => { at.there = true; cx.notify(); }); // one frame at 0, so it fades in
    }
    // The blurred wallpaper stays below until the pictures have loaded and faded in. The lit edge doesn't
    // depend on the place, so a widget keeps its own while it scrolls.
    if (!art || Date.now() - at.since < 400) {
      const s = f && Math.max(full.w / f.w, full.h / f.h);
      out.push(box().when(!art, (el) => el.shadow_lg()).children(f ? cut(f.thick, { x: (full.w - f.w * s) / 2 - x, y: (full.h - f.h * s) / 2 - y, w: f.w * s, h: f.h * s }, w, h, r, 1) : [div().size_full().rounded(r).bg("#2a3350")]),
        box().bg(DARK + hex(Math.max(least[kind], shade(o, k.dark, 0)))), ...(edges.has(shape) ? [pic(edges.get(shape))] : [box().bg("#ffffff12").border(1).border_color("#ffffff59")]));
    }
    if (art) out.push(div().id(`lens-${id}-${key}`).absolute().top(0).left(0).size_full().opacity(at.there ? 1 : 0).transition("opacity", 220).child(pic(art.glass)).child(box().bg(t.paint + hex(t.much))).child(pic(art.edge)));
    return out;
  });
  if (Object.keys(light).some((id) => light[id] !== was[id])) setShared("lens.light", light);
  return out;
}
const LENS = "/mods/liquid-dock/lens.exe";
/** The window may have come back on a screen with another scale. Asked once each time it gets the focus. */
export function rescale(view, cx) {
  const active = Boolean(window()?.active), back = active && view.active === false;
  view.active = active;
  if (back && !checking()) cx.spawn(async () => {
    try {
      const { display } = JSON.parse((await exec(appHome() + LENS, ["display"], { timeout: 10000 })).stdout);
      if (display > 0 && display !== (shared("lens.display") || 1)) setShared("lens.display", display); // bake() makes the new pictures
    } catch {} // the next run of bake() asks too
  });
}

export function bake(view, cx) {
  // failed: key -> "wait", then "again" after a minute, then "never": one failure may be bad luck, a second isn't.
  // A surface the lens can't take (far too large) is "never" at once, and only that one.
  const of = layout()?.background?.image, wants = wanted(), failed = (view.failed ??= new Map()), made = shared("lens.made") ?? {}, sign = wants.map((w) => w.key).join();
  if (checking() || !of || view.running) return;
  if (!wants.some(({ key }) => !made[key] && !["wait", "never"].includes(failed.get(key)))) { view.soon?.cancel(); view.sign = null; return; }
  if (view.sign === sign) return;
  view.sign = sign;
  view.soon?.cancel();
  view.soon = cx.timer.after(250, (cx) => {
    view.running = true;
    cx.spawn(async (cx) => {
      try {
        const z = scale(), s = screen(), home = appHome();
        const r = await exec(home + LENS, [`${home}/${of}`, `${home}/${FOLDER.slice(0, -1)}`, Math.round(s.w * z), Math.round(s.h * z), z, shared("lens.display") || 1, ...wants.map((w) => w.args)].map(String), { timeout: 60000 });
        if (r.code !== 0) throw new Error(r.stderr.trim());
        const out = JSON.parse(r.stdout);
        if (out.made.length) {
          setShared("lens.made", Object.fromEntries([...Object.entries(shared("lens.made") ?? {}).slice(-40), ...wants.map((w, i) => [w.key, out.made[i]]).filter(([, art]) => art)]));
          const bad = wants.filter((_, i) => !out.made[i]);
          for (const { key } of bad) failed.set(key, "never");
          if (bad.length && !view.told) { view.told = true; console.error(`No lens glass for ${bad.map((w) => w.id).join(", ")}: ${r.stderr.trim()}`); }
        }
        else setShared("lens.display", out.display); // everything is asked for again, at the right size
      } catch (e) {
        const first = !wants.some(({ key }) => failed.get(key) === "again");
        for (const { key } of wants) failed.set(key, failed.get(key) === "again" ? "never" : "wait"); // the frost stays
        cx.timer.after(60000, (cx) => { for (const { key } of wants) if (failed.get(key) === "wait") failed.set(key, "again"); cx.notify(); });
        if (first) console.error(`No lens glass for ${of}: ${e.message ?? e}`);
      }
      view.running = false;
      view.sign = null;
      cx.notify();
    });
  });
}
