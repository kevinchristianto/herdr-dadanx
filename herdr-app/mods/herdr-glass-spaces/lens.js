// Liquid Dock's glass, as its parts see it: each says where its surfaces are. The liquid-dock mod draws all of
// it, below everything. A mod can't import from another mod, so the ones with a surface each hold this same
// file; ~/.dadanx/dadanx.test.mjs checks that they stay the same.
import { checking, setShared, shared } from "herdr";

/** Puts glass under the block `part`: `list` of { id, kind, x, y, w, h, r }, places in the window. kind: see liquid-dock's glass.js. Returns light(id): whether text on that one is light. */
export function surfaces(part, list) {
  const key = `lens.want.${part}`, now = list.filter((s) => Number.isFinite(s.x + s.y + s.w + s.h) && s.w > 0 && s.h > 0);
  if (!checking() && JSON.stringify(shared(key) ?? []) !== JSON.stringify(now)) setShared(key, now);
  return (id) => shared("lens.light")?.[id] !== false;
}
