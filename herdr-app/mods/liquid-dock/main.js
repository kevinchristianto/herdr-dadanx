// The Mac window and the glass of the Liquid Dock layout, below everything else: this mod is the header of the
// stack that holds them, because Herdr draws a header first and doesn't cut what reaches out of it (shadows do).
// Opened as a popup it is the layout's menu instead (menu.js).
import { View, div } from "gpui-kit";
import { checking, props, setShared } from "herdr";
import { bake, body, draw, rescale } from "./glass.js";
import { makeFrost, screen } from "./liquid-glass.js";
import { Menu } from "./menu.js";

export default class Glass extends View {
  init(_props, cx) {
    if (props()?.overlay) { this.menu = new Menu(this, cx); return; }
    if (!checking()) setShared("lens.made", null); // pictures may have been deleted since the last start
  }

  render(cx) {
    if (this.menu) return this.menu.render(cx);
    makeFrost(this, cx);
    rescale(this, cx);
    bake(this, cx);
    return div().relative().size_full().child(div().absolute().top(0).left(0).w(screen().w).h(screen().h).children(body()).children(draw(this, cx)));
  }
}
