// Appearance dialog for personal layouts (the mod is named for the background pictures it
// holds), in the style of Herdr's Settings: no buttons, every click applies at once, Esc
// or a click outside closes it.
// - Glass: how see-through the cards are (Clear … Solid), for bright pictures. Liquid Glass has
//   a slider for it instead, which every surface follows while it moves.
// - Image: Default (Graphite) plus whatever is in ~/.config/herdr-app/backgrounds/.
//   People manage that folder themselves ("Open folder" shows it in the file manager); the list
//   rereads it while the dialog is open. The other presets are copied into it once, so
//   they can be deleted like any other picture. If the picture in use is gone, the
//   background goes back to Default.
// - Components: one switch puts every restyled block on the glass mod or on Herdr's own,
//   so people can take Herdr's versions (which update with Herdr) when they prefer them.
// Shipped layouts are replaced on every start, so they're refused.
import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Slider, SliderIndicator, SliderState, SliderThumb, SliderTrack } from "gpui-base";
import { props, closeOverlay, theme, exec, appHome, layout, shared, readTextFile, setShared, writeTextFile, checking } from "herdr";
import * as fs from "fs/promises";
import { FIRST, node, opacity, saved } from "./liquid-glass.js";
import { appearance, nudge, restore, settle, start, tab } from "./dock.js";

// Windows has no sh, ls, open or xdg-open, so the shell paths below are replaced by fs and
// explorer there. The macOS/Linux commands stay as they were. Herdr reports the platform as
// "windows" (not Node's "win32"), so both spellings are accepted.
const WINDOWS = (() => {
  try { const p = process.platform; return p === "windows" || p === "win32"; } catch { return false; }
})();

const SHIPPED = ["main", "terminals", "win98"];
const IMAGE = /\.(png|jpe?g|webp|gif)$/i;
const DEFAULT = "mods/herdr-glass-bg/presets/graphite.jpg";
// The other presets are copied into backgrounds/ the first time ($1 is this mod, $2 the
// folder); a marker file says it's done, so a deleted one stays deleted. A folder filled
// by the first version (Graphite copied, no Sunset; old marker) only gets Sunset, and
// loses its Graphite copy if untouched, since Graphite is Default now.
const SEED = `cd "$1" || exit 0
[ ! -e "$2/.glass-presets-2" ] || exit 0
mkdir -p "$2" || exit 0
if [ -e "$2/.glass-presets-copied" ]; then
  cmp -s presets/graphite.jpg "$2/Graphite.jpg" && rm -f "$2/Graphite.jpg"
  rm -f "$2/.glass-presets-copied"
else
  for n in Ocean Forest Violet Rose Aurora; do
    cp -n "presets/$(printf %s "$n" | tr A-Z a-z).jpg" "$2/$n.jpg"
  done
fi
cp -n default-bg.png "$2/Sunset.png"
touch "$2/.glass-presets-2"`;
// The image grid: three 170px tiles a row in the 580px dialog, each row 144px tall with
// its gap (measured). Past two rows it scrolls, with the scrollbar always shown.
const PER_ROW = 3, TILE_ROW = 144, GRID_ROWS = 2;
// A picture's name: its file name without the extension.
const label = (path) => path === DEFAULT ? "Default" : path.split("/").pop().replace(/\.[^.]+$/, "");

// Glass levels: alpha of the cards (sidebar, tab bar, status bar, side panel) and of the
// terminal frame. A brighter picture needs a more opaque glass to keep text readable.
const CARD = "#15171d", PANE = "#21252b", CARDS = ["bar", "sidebar", "tabs", "status", "panel", "summary"];
// Dadanx Glass paints its cards lighter at the top, and keeps the terminal at least 80% opaque.
const LIT = "#363f4d", DARK = "#12151d", CONTENT = "#11141b";
const lit = (n) => Array.isArray(n?.background?.gradient);
const LEVELS = [
  { id: "clear", label: "Clear", card: "40", pane: "bf" },
  { id: "light", label: "Light", card: "66", pane: "d9" },
  { id: "medium", label: "Medium", card: "99", pane: "e6" },
  { id: "tinted", label: "Tinted", card: "c2", pane: "f0" },
  { id: "solid", label: "Solid", card: "eb", pane: "fa" },
];
// Liquid Glass draws its own glass: its top block's props hold the opacity.
const docked = () => Boolean(node("top")?.content?.props?.dock); // Liquid Dock has its own look and more settings (dock.js)
const liquid = (d) => { const p = node("top", d)?.content?.props; return p?.liquid ? p : null; };

// Blocks the Components switch moves between the glass mod and Herdr's own. A block is
// the layout node `node`, the pane header of the tab block `header`, or the root's
// `toast` key. The tab bar, the status bar and the sidebar chrome stay glass: Herdr's
// versions draw divider lines and have no Appearance entry to get back to this dialog.
const PARTS = [
  { node: "spaces", glass: "herdr-glass-spaces", herdr: "spaces" },
  { node: "agents", glass: "herdr-glass-agents", herdr: "agents" },
  { header: "main", glass: "herdr-glass-pane", herdr: "pane" },
  { root: "toast", glass: "herdr-glass-toast", herdr: "toast" },
];
// A tab block's pane header, where its mod is named.
const headerOf = (d, id) => nodes(d)[id]?.content?.pane?.header?.content;

function nodes(root) {
  const out = {};
  const walk = (n) => { if (n?.id) out[n.id] = n; (n?.children ?? []).forEach(walk); };
  walk(root);
  return out;
}

// The level whose card alpha is closest to the sidebar's, so hand edits still pick one.
function levelOf(d) {
  const side = nodes(d).sidebar, bg = lit(side) ? side.background.gradient[1] : side?.background;
  const alpha = typeof bg === "string" && /^#[0-9a-f]{8}$/i.test(bg) ? parseInt(bg.slice(7), 16) : null;
  if (alpha === null) return null;
  return LEVELS.reduce((best, l) => Math.abs(parseInt(l.card, 16) - alpha) < Math.abs(parseInt(best.card, 16) - alpha) ? l : best).id;
}

// Which mod a part uses now: "glass", "herdr", or null when the layout has neither.
function partOf(d, p) {
  const mod = p.root ? (d[p.root] ?? "toast") : p.header ? headerOf(d, p.header)?.mod : nodes(d)[p.node]?.content?.mod;
  return mod === p.glass ? "glass" : mod === p.herdr ? "herdr" : null;
}

// The switch's state: "glass" or "herdr" when every part agrees, else null (mixed by hand;
// either choice makes them agree again).
function componentsOf(d) {
  const all = new Set(PARTS.map(p => partOf(d, p)));
  return all.size === 1 ? [...all][0] : null;
}

export default class Background extends View {
  init(_props, cx) {
    this.images = [];
    this.current = null;
    this.level = null;
    this.components = null;
    this.message = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.slider = SliderState.new({ value: opacity() });
    this.slider.on("change", (_v, cx) => this.show(cx));
    this.slider.on("release", (_v, cx) => this.keep(cx));
    start(this, cx);
    if (checking()) return;
    this.load(cx);
    // The folder is edited in Finder, maybe with this open: keep the list in step.
    cx.timer.every(3000, (cx) => this.scan(cx));
  }

  dir() { return `${appHome()}/backgrounds`; }
  file() { return `${appHome()}/layouts/${shared("layout")}.json`; }

  // What SEED does, through fs, for machines without sh. Copies the same presets into the
  // same folder once, keyed by the same `.glass-presets-2` marker, so a deleted picture stays
  // deleted and the two platforms agree on the folder's contents.
  async seed() {
    const mod = `${appHome()}/mods/herdr-glass-bg`, dir = this.dir();
    const marker = `${dir}/.glass-presets-2`, old = `${dir}/.glass-presets-copied`;
    try {
      if (await fs.exists(marker)) return;
      await fs.mkdir(dir, { recursive: true });
      if (await fs.exists(old)) {
        // A folder from the first version: Graphite is Default now, so drop an untouched copy.
        const g = `${dir}/Graphite.jpg`;
        if (await fs.exists(g)) {
          const a = await fs.readFile(g), b = await fs.readFile(`${mod}/presets/graphite.jpg`);
          if (a.length === b.length && a.every((v, i) => v === b[i])) await fs.unlink(g);
        }
        await fs.unlink(old);
      } else {
        for (const n of ["Ocean", "Forest", "Violet", "Rose", "Aurora"]) {
          const to = `${dir}/${n}.jpg`;
          if (!(await fs.exists(to))) await fs.writeFile(to, await fs.readFile(`${mod}/presets/${n.toLowerCase()}.jpg`));
        }
      }
      const sunset = `${dir}/Sunset.png`;
      if (!(await fs.exists(sunset))) await fs.writeFile(sunset, await fs.readFile(`${mod}/default-bg.png`));
      await fs.writeFile(marker, "");
    } catch { /* an unwritable folder leaves Default only, as the shell path does */ }
  }

  load(cx) {
    cx.spawn(async (cx) => {
      if (WINDOWS) await this.seed();
      else await exec("sh", ["-c", SEED, "seed", `${appHome()}/mods/herdr-glass-bg`, this.dir()]);
      try {
        const d = JSON.parse((await readTextFile(this.file())) ?? "{}");
        this.read(d);
      } catch { this.current = null; this.level = null; this.components = null; }
      await this.scan(cx);
    });
  }

  // Rereads backgrounds/. A picture from there that's in use but gone puts Default back.
  async scan(cx) {
    let names = [];
    if (WINDOWS) {
      try { names = await fs.readdir(this.dir()); } catch { names = []; }
    } else {
      const r = await exec("ls", ["-1", this.dir()]);
      if (r.code === 0) names = r.stdout.split("\n");
    }
    const files = names.filter(n => IMAGE.test(n)).sort().map(n => `backgrounds/${n}`);
    const images = [DEFAULT, ...files];
    if (images.join("\n") !== this.images.join("\n")) {
      this.images = images;
      cx.notify();
    }
    if (this.current?.startsWith("backgrounds/") && !files.includes(this.current) && !SHIPPED.includes(shared("layout"))) {
      this.apply(DEFAULT, cx);
    }
  }

  // Every surface follows the slider, at most 20 times a second; the file is written on release.
  show(cx) {
    cx.notify();
    if (this.waiting) return;
    this.waiting = true;
    cx.timer.after(50, () => {
      this.waiting = false;
      if (this.kept !== this.slider.value() && !this.closed) setShared("liquid.preview", { from: saved(), to: this.slider.value() });
    });
  }
  // The tab bar drops the preview once the layout has the new value, so the old one never flashes.
  keep(cx) {
    this.later?.cancel(); this.later = null;
    const to = this.kept = this.slider.value();
    if (to === saved()) { setShared("liquid.preview", null); return; }
    setShared("liquid.preview", { from: saved(), to });
    this.edit(cx, (d) => { const p = liquid(d); if (p) { p.opacity = to; delete p.solid; } });
  }
  set(to, cx) {
    this.slider.set_value(Math.max(0, Math.min(100, to)));
    this.show(cx);
  }
  // Closed while dragging: back to what the file says. Closed right after a key: that is kept.
  async close(cx) {
    this.closed = true;
    const dial = this.dial;
    if (this.later) dial ? settle(this, dial, cx) : this.keep(cx);
    await this.saving;
    if (dial && this.settled !== `${dial} ${this.dials[dial].value()}`) setShared("dock.preview", null);
    if (this.kept !== this.slider.value()) setShared("liquid.preview", null);
  }

  read(d) {
    this.current = typeof d.background?.image === "string" ? d.background.image : null;
    this.level = levelOf(d);
    this.components = componentsOf(d);
    // A layout with one combined list has nothing of Herdr's own to swap in.
    this.swappable = Boolean(nodes(d).spaces || nodes(d).agents);
  }

  // Read the shown layout, change it, write it back only if nobody changed it meanwhile.
  edit(cx, change) {
    const layout = shared("layout");
    if (SHIPPED.includes(layout)) {
      this.message = `“${layout}” is Herdr's own layout and is reset on start. Switch to your own layout first.`;
      cx.notify();
      return;
    }
    const before = this.saving;
    let done;
    this.saving = new Promise((resolve) => { done = resolve; }); // one write at a time
    cx.spawn(async (cx) => {
      await before;
      try {
        const text = await readTextFile(this.file());
        const d = JSON.parse(text);
        change(d);
        await writeTextFile(this.file(), JSON.stringify(d, null, 2) + "\n", text);
        this.read(d);
        this.message = null;
      } catch (e) {
        this.message = `Couldn't save the layout: ${e}`;
        setShared("liquid.preview", null);
        this.slider.set_value(saved());
        restore(this);
      }
      done();
      cx.notify();
    });
  }

  apply(name, cx) {
    this.edit(cx, (d) => { d.background = { image: name, fit: "cover" }; });
  }

  glass(level, cx) {
    this.edit(cx, (d) => {
      const n = nodes(d);
      const glows = lit(n.sidebar);
      for (const id of CARDS) if (n[id]) n[id].background = glows ? { gradient: [LIT + level.card, DARK + level.card], angle: 180 } : CARD + level.card;
      if (n.main?.content?.pane) n.main.content.pane.background = glows ? CONTENT + (parseInt(level.pane, 16) < 0xdb ? "db" : level.pane) : PANE + level.pane;
    });
  }

  setComponents(which, cx) {
    this.edit(cx, (d) => {
      for (const p of PARTS) {
        if (p.root) {
          if (which === "glass") d[p.root] = p.glass;
          else delete d[p.root];   // no key means Herdr's own
        } else if (p.header) {
          const h = headerOf(d, p.header);
          if (h) h.mod = which === "glass" ? p.glass : p.herdr;
        } else {
          const n = nodes(d)[p.node];
          if (n?.content) n.content.mod = which === "glass" ? p.glass : p.herdr;
        }
      }
    });
  }

  // Finder on macOS, the file manager elsewhere. Windows has neither open nor xdg-open,
  // so it makes the folder and hands it to Explorer.
  openFolder() {
    if (WINDOWS) {
      fs.mkdir(this.dir(), { recursive: true })
        .catch(() => {})
        .then(() => exec("explorer.exe", [this.dir().replace(/\//g, "\\")]).catch(() => {}));
      return;
    }
    exec("sh", ["-c", 'mkdir -p "$1" && { open "$1" 2>/dev/null || xdg-open "$1"; }', "open", this.dir()]);
  }

  key(e, cx) {
    if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); return; }
    const way = { left: -1, down: -1, right: 1, up: 1 }[e.key];
    if (!way || !liquid(layout())) return;
    cx.stop_propagation();
    if (this.dial) { nudge(this, way * (e.modifiers.shift ? 10 : 1), cx); return; }
    this.set(this.slider.value() + way * (e.modifiers.shift ? 10 : 1), cx);
    this.later?.cancel();
    this.later = cx.timer.after(400, (cx) => this.keep(cx));
  }

  // Glass opacity for Liquid Glass, with a mark at the look it shipped with.
  opacity(t) {
    const s = this.slider, end = (text) => div().text_size(11.5).text_color(t.muted).child(text);
    // In a window a press on it would drag the window (projects.js opens it as one, so nothing is dimmed).
    return v_flex().gap(2).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(Slider.new(s).accessibility_label("Glass opacity").child(SliderTrack.new(s).flex().items_center().h(24).w_full().cursor_pointer()
        .child(SliderIndicator.new(s).relative().w_full().h(6).rounded(3).bg("#ffffff33").range_style((el) => el.rounded(3).bg(t.accent))
          .child(SliderThumb.new(s).size(18).rounded(9).bg("#ffffff").shadow_md().ml(-9).mt(-6)))))
      .child(h_flex().relative().h(18).justify_between().items_center().child(end("Clear")).child(end("Solid"))
        .child(v_flex().id("opacity-first").absolute().top(-6).left(`${FIRST}%`).ml(-30).w(60).h(24).items_center().cursor_pointer().text_color(t.muted)
          .hover((el) => el.text_color(t.foreground)).tooltip("Back to the look it came with")
          .on_click((_e, cx) => { this.set(FIRST, cx); this.keep(cx); })
          .child(div().w(2).h(6).rounded(1).bg("#ffffff99")).child(div().text_size(11.5).child("Default"))));
  }

  render() {
    const t = theme();
    const heading = (text, extra) => h_flex().items_center()
      .child(div().flex_1().text_size(12.5).font_semibold().child(text))
      .when(Boolean(extra), el => el.child(extra));
    const segmented = (id, items, on, pick) => h_flex().id(id).p(3).gap(3).rounded(9).bg(t.raised).border_1().border_color(t.border)
      .children(items.map(([key, label]) => div().id(`${id}-${key}`).flex_1().h(26).flex().items_center().justify_center().rounded(7)
        .text_size(12).cursor_pointer().bg(key === on ? t.selected : "#00000000")
        .text_color(key === on ? t.foreground : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => pick(key, cx)).child(label)));
    const tile = (name) => {
      const on = name === this.current;
      return v_flex().id(`bg-${name}`).w(170).gap(6).p(5).rounded(10).cursor_pointer()
        .border_1().border_color(on ? t.accent : "#00000000").hover(s => s.bg(t.hover))
        .on_click((_e, cx) => this.apply(name, cx))
        .child(image(name).w(158).h(96).rounded(7))
        .child(div().px(2).truncate().text_size(11.5).text_color(on ? t.foreground : t.muted).child(label(name)));
    };
    const open = div().id("bg-open").px(8).py(3).rounded(6).text_size(12).text_color(t.muted).cursor_pointer()
      .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("~/.config/herdr-app/backgrounds")
      .on_click(() => this.openFolder()).child("Open folder");
    const shown = this.images.length ? this.images : [DEFAULT];
    const slides = liquid(layout());
    if (docked()) return div().id("herdr-glass-bg").w_full().track_focus(this.handle).key_context("DockAppearance").on_action("dock_next", (_e, cx) => tab(this, false, cx)).on_action("dock_back", (_e, cx) => tab(this, true, cx))
      .on_key_down((e, cx) => this.key(e, cx)).child(appearance(this, { current: this.current, shown, label, open: () => this.openFolder(), message: this.message }));

    return v_flex().id("herdr-glass-bg").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().p(18).gap(14).bg(t.popover).text_color(t.foreground)
      .child(h_flex().items_center().child(div().flex_1().text_size(15).font_semibold().child("Appearance"))
        .when(Boolean(slides), el => el.child(div().id("bg-close").size(26).flex_none().flex().items_center().justify_center().rounded(8).text_color(t.muted).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("Close").on_click(() => closeOverlay(props().overlay)).child(svg("mods/herdr-glass-chrome/x.svg").size(14)))))
      .child(v_flex().gap(6)
        .child(slides ? heading("Glass opacity", div().text_size(12.5).text_color(t.muted).child(`${this.slider.value()}%`)) : heading("Glass"))
        .child(slides ? this.opacity(t) : segmented("glass", LEVELS.map(l => [l.id, l.label]), this.level, (id, cx) => this.glass(LEVELS.find(l => l.id === id), cx))))
      .child(v_flex().gap(6)
        .child(heading("Image", open))
        // A scrollbar wraps its list, so a max_h on it never reaches the layout. Give an outer
        // column the height and let the list fill it (flex_1 + min_h 0), as Herdr's lists do.
        .child(v_flex().h(Math.min(Math.ceil(shown.length / PER_ROW), GRID_ROWS) * TILE_ROW - 6)
          .child(v_flex().id("bg-grid").flex_1().min_h(0).overflow_y_scrollbar().mode("always")
            .child(h_flex().flex_wrap().gap(6).children(shown.map(tile))))))
      .when(this.swappable !== false, el => el.child(v_flex().gap(6)
        .child(heading("Components"))
        .child(segmented("components", [["glass", "Glass"], ["herdr", "Herdr"]], this.components, (w, cx) => this.setComponents(w, cx)))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(
          this.components === "herdr"
            ? "Herdr's own Spaces, Agents, pane headers and notifications, updated with Herdr."
            : this.components === "glass"
              ? "Restyled Spaces, Agents, pane headers and notifications."
              : "Mixed: pick one to make them all match."))))
      .when(Boolean(this.message), el => el.child(div().text_size(12).text_color(t.blocked).child(this.message)));
  }
}
