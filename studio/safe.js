// A page that throws while it is drawn must not take the others with it, nor leave an empty window: each part is drawn by itself, and one that cannot be drawn is replaced by what says so. No DOM here: tested without a browser.
/** parts: [name, draw, broken?]. What broken itself throws is only written down */
export function drawParts(parts, log = (name, e) => console.error(`${name} could not be drawn`, e)) {
  for (const [name, draw, broken] of parts) {
    try { draw(); } catch (e) {
      log(name, e);
      try { broken?.(e); } catch (e2) { log(name, e2); }
    }
  }
}
