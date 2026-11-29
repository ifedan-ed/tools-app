// The arithmetic of a picture zoomed with the fingers (components/ZoomableImage.tsx):
// pinch to zoom between 1x and 4x about the fingers' midpoint (8x in the
// full-screen stage "+" opens), turn a mouse wheel to zoom about the pointer
// in the browser build, drag a zoomed picture within its own edges,
// double-tap for 2.5x and back. Plain numbers, so it is tested off-device.

export const MIN_SCALE = 1;
export const MAX_SCALE = 4;
/** The stage ("+") is for reading a figure's small print, so it goes further. */
export const STAGE_MAX_SCALE = 8;
/** A double tap zooms to this, or back to 1x when zoomed. */
export const DOUBLE_TAP_SCALE = 2.5;
/** Two taps within this many ms are a double tap; a single one waits this long. */
export const DOUBLE_TAP_MS = 280;
/** A touch that moves less than this (pt) is a tap. */
export const TAP_SLOP = 8;

export type View2 = { scale: number; x: number; y: number };
export type Point = { x: number; y: number };
/**
 * The box the picture is drawn in, and, once the picture has loaded, the
 * size it is fitted to inside that box at 1x (`fit`, from fitIn): a wide
 * figure on a tall phone fills the width and leaves bands above and below.
 */
export type Size = { width: number; height: number; fit?: { width: number; height: number } };

export const clampScale = (s: number, max = MAX_SCALE) => Math.min(max, Math.max(MIN_SCALE, s));

/** The size a picture of `natural` size is drawn at, contained in a box of `box` size. */
export function fitIn(box: { width: number; height: number }, natural: { width: number; height: number }) {
  if (!(natural.width > 0 && natural.height > 0 && box.width > 0 && box.height > 0)) return undefined;
  const k = Math.min(box.width / natural.width, box.height / natural.height);
  return { width: natural.width * k, height: natural.height * k };
}

/**
 * How far the picture may be moved off centre at this scale: its own edges
 * may come to the box's edges and no further, so it can never be dragged
 * out of sight. Measured on the picture itself when its fitted size is
 * known: on the box, a wide figure zoomed to 8x on a tall phone could be
 * pushed wholly off the screen into its own empty bands. A side that is
 * still narrower than the box stays centred.
 */
export function clampOffset(v: View2, size: Size): View2 {
  const fw = size.fit?.width ?? size.width;
  const fh = size.fit?.height ?? size.height;
  const mx = Math.max(0, (v.scale * fw - size.width) / 2);
  const my = Math.max(0, (v.scale * fh - size.height) / 2);
  return { scale: v.scale, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
}

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * A pinch in progress: from the view when the two fingers came down (`start`,
 * the fingers `from0`/`from1`) to the fingers now (`now0`/`now1`). The point
 * under the fingers' midpoint stays under it, and the midpoint's own travel
 * moves the picture. Points are relative to the picture's centre.
 */
export function pinch(start: View2, from0: Point, from1: Point, now0: Point, now1: Point, size: Size, max = MAX_SCALE): View2 {
  const d0 = distance(from0, from1);
  const scale = clampScale(d0 > 0 ? start.scale * (distance(now0, now1) / d0) : start.scale, max);
  const m0 = midpoint(from0, from1);
  const m1 = midpoint(now0, now1);
  const k = scale / start.scale;
  // The content point under m0 (in the picture's own units) lands under m1.
  const x = m1.x - (m0.x - start.x) * k;
  const y = m1.y - (m0.y - start.y) * k;
  return clampOffset({ scale, x, y }, size);
}

/** One finger dragging a zoomed picture; at 1x it does not move. */
export function drag(start: View2, dx: number, dy: number, size: Size): View2 {
  if (start.scale <= MIN_SCALE) return { scale: MIN_SCALE, x: 0, y: 0 };
  return clampOffset({ scale: start.scale, x: start.x + dx, y: start.y + dy }, size);
}

/** A double tap at `at` (relative to the centre): zoomed in there, or back to 1x. */
export function doubleTap(v: View2, at: Point, size: Size): View2 {
  if (v.scale > MIN_SCALE + 0.01) return { scale: MIN_SCALE, x: 0, y: 0 };
  const k = DOUBLE_TAP_SCALE;
  return clampOffset({ scale: k, x: -at.x * (k - 1), y: -at.y * (k - 1) }, size);
}

/** Where a gesture ends: a picture pinched back to about 1x settles there, centred. */
export function settle(v: View2): View2 {
  return v.scale <= MIN_SCALE + 0.01 ? { scale: MIN_SCALE, x: 0, y: 0 } : v;
}

/**
 * A mouse wheel turned over the picture (the browser build): a notch zooms
 * in or out by a steady ratio, whatever the wheel's speed, about the pointer
 * `at` (relative to the centre), so what is under the pointer stays there.
 * Back at 1x it settles centred.
 */
export function wheel(v: View2, at: Point, deltaY: number, size: Size, max = MAX_SCALE): View2 {
  // exp() makes zoom in and zoom out exact inverses, and a trackpad's many
  // small deltas add up to the same as a mouse's few big ones.
  const scale = clampScale(v.scale * Math.exp(-deltaY * 0.0015), max);
  const k = scale / v.scale;
  return settle(clampOffset({ scale, x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k }, size));
}
