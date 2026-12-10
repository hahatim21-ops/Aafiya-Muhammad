// Stage system: every scene is a fixed design stage in its own image's pixel space,
// scaled to the viewport with "cover" logic. If cover would crop into the scene's
// text safe-area, the scale drops to the largest value that keeps the safe-area whole
// ("contain" for that scene) and the margins are filled by a blurred copy.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function computeFit(vw, vh, W, H, safe) {
  let s = Math.max(vw / W, vh / H);
  let contain = false;
  if (safe.w * s > vw + 0.5 || safe.h * s > vh + 0.5) {
    s = Math.min(s, vw / safe.w, vh / safe.h);
    contain = true;
  }
  const axis = (v, L, a, b) => {
    const size = L * s;
    const o = (v - size) / 2;
    // safe-area always fully visible (o + a*s >= 0, o + b*s <= v) and, when the image is
    // larger than the viewport, never a gap (v - size <= o <= 0). Both always intersect.
    let lo = -a * s, hi = v - b * s;
    if (size >= v) { lo = Math.max(lo, v - size); hi = Math.min(hi, 0); }
    return clamp(o, lo, hi);
  };
  const ox = axis(vw, W, safe.x, safe.x + safe.w);
  const oy = axis(vh, H, safe.y, safe.y + safe.h);
  const gaps = W * s < vw - 0.5 || H * s < vh - 0.5 || ox > 0.5 || oy > 0.5 ||
    ox + W * s < vw - 0.5 || oy + H * s < vh - 0.5;
  return { s, ox, oy, vw, vh, contain: contain && gaps };
}

export const toVP = (fit, x, y) => ({ x: fit.ox + x * fit.s, y: fit.oy + y * fit.s });

export const fitTransform = (fit) =>
  `translate3d(${fit.ox.toFixed(2)}px, ${fit.oy.toFixed(2)}px, 0) scale(${fit.s.toFixed(5)})`;

// Visible stage rectangle (in stage px) for a fit
export const visibleRect = (fit) => ({
  x0: -fit.ox / fit.s,
  y0: -fit.oy / fit.s,
  x1: (fit.vw - fit.ox) / fit.s,
  y1: (fit.vh - fit.oy) / fit.s,
});
