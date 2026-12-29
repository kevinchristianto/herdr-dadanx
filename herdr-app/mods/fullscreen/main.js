// Full screen on and off, over the taskbar. It has nothing to show: opened with `mod.open:fullscreen` (F11 in
// keys.json), it switches and closes itself. Opened, not listening, because that works in every layout.
import { View, div } from "gpui-kit";
import { checking, closeOverlay, props } from "herdr";

export default class Fullscreen extends View {
  init(_props, cx) {
    if (!checking()) cx.spawn(async () => { closeOverlay(props().overlay); globalThis.window.toggle_fullscreen(); });
  }

  render() { return div(); }
}
