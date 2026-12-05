// An SVG (MathJax's formulas, or any drawing in the same small subset) made
// into drawing ops the native view can draw without an SVG library: Swift
// and Kotlin each read the ops with a few lines of code (RichTextDrawing on
// both), so the module needs no SVG renderer and no new dependency, and a
// formula is drawn from the very same outlines react-native-svg draws.
//
// Everything that varies in SVG is settled here, once per drawing, in
// JavaScript where it can be tested: transforms are applied to every point,
// nested <svg> boxes become clip rectangles, relative and shorthand path
// commands (m, h, v, t, s …) become absolute M, L, Q and C, and y runs down
// from the drawing's top-left corner. What is left for the native side is a
// flat list of tokens, separated by single spaces:
//
//   M x y | L x y | Q x1 y1 x y | C x1 y1 x2 y2 x y | Z   build a path
//   F            fill the path built so far with the current ink, then clear it
//   S w          stroke it, w wide
//   B w          fill it, then stroke it w wide
//   K .          ink is the run's colour (SVG's currentColor)
//   K aarrggbb   ink is this colour (hex, alpha first)
//   R x y w h    clip what follows to this rectangle (until the matching U)
//   U            end the innermost clip
//   T x y size style family text
//                draw text with its baseline's left end at x,y. style: 0
//                normal, 1 bold, 2 italic, 3 bold italic; family: s serif,
//                n sans-serif, m monospace; text percent-encoded
//                (encodeURIComponent), so it holds no space.
//
// Coordinates are in the drawing's own units (MathJax's: a thousandth of an
// em), rounded to a thousandth of the drawing's size or finer (r1), far
// below a pixel at any text size.
//
// Anything outside the subset (an arc, a <use>, a gradient) throws: the
// caller decides what to show instead, never a picture quietly missing a
// part.
import type { Drawing } from "./types";

type Matrix = [number, number, number, number, number, number]; // a b c d e f

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** m·n: n applied first, then m (SVG's nesting order). */
function mul(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** One SVG transform attribute as a matrix: translate, scale, matrix,
 * rotate, skewX, skewY, in any number, in order. */
export function parseTransform(s: string | undefined): Matrix {
  let m = IDENTITY;
  if (!s) return m;
  const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g;
  let hit: RegExpExecArray | null;
  let seen = 0;
  while ((hit = re.exec(s))) {
    seen++;
    const v = hit[2].split(/[\s,]+/).filter(Boolean).map(Number);
    let t: Matrix;
    switch (hit[1]) {
      case "matrix": t = [v[0], v[1], v[2], v[3], v[4], v[5]]; break;
      case "translate": t = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0]; break;
      case "scale": t = [v[0], 0, 0, v[1] ?? v[0], 0, 0]; break;
      case "rotate": {
        const r = ((v[0] ?? 0) * Math.PI) / 180;
        const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
        t = mul(mul([1, 0, 0, 1, cx, cy], [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]), [1, 0, 0, 1, -cx, -cy]);
        break;
      }
      case "skewX": t = [1, 0, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 1, 0, 0]; break;
      default: t = [1, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0]; break;
    }
    if (t.some((x) => !Number.isFinite(x))) throw new Error(`svgPicture: transform "${s}" is not a number`);
    m = mul(m, t);
  }
  if (!seen && s.trim()) throw new Error(`svgPicture: transform "${s}" is not understood`);
  return m;
}

// ── A small XML reader ───────────────────────────────────────────────────
// Enough for an SVG written by a program (MathJax's lite adaptor): elements,
// quoted attributes, text, comments and the five entities plus numeric ones.
// Not a general XML parser; anything it cannot read throws.

export type El = { name: string; attrs: Record<string, string>; kids: (El | string)[] };

function unescape(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[e];
  });
}

export function parseXml(xml: string): El {
  const root: El = { name: "#root", attrs: {}, kids: [] };
  const stack: El[] = [root];
  const tag = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/([\w:-]+)\s*>|<([\w:-]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let at = 0;
  let hit: RegExpExecArray | null;
  while ((hit = tag.exec(xml))) {
    if (hit.index > at) {
      const text = xml.slice(at, hit.index);
      if (/</.test(text)) throw new Error("svgPicture: the SVG could not be read");
      if (text.trim()) stack[stack.length - 1].kids.push(unescape(text));
    }
    at = tag.lastIndex;
    if (hit[1]) {
      const open = stack.pop();
      if (!open || open.name !== hit[1]) throw new Error(`svgPicture: </${hit[1]}> closes nothing`);
    } else if (hit[2]) {
      const attrs: Record<string, string> = {};
      for (const a of (hit[3] ?? "").matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unescape(a[2] ?? a[3] ?? "");
      const el: El = { name: hit[2], attrs, kids: [] };
      stack[stack.length - 1].kids.push(el);
      if (!hit[4]) stack.push(el);
    }
  }
  if (xml.slice(at).trim() || stack.length !== 1) throw new Error("svgPicture: the SVG is not complete");
  const top = root.kids.find((k): k is El => typeof k !== "string");
  if (!top) throw new Error("svgPicture: no element");
  return top;
}

// ── Colours ──────────────────────────────────────────────────────────────

/** A few colour names a drawing may use; anything else must be #hex or
 * rgb(). An unknown name throws rather than drawing in a guessed colour. */
const NAMES: Record<string, string> = {
  black: "000000", white: "ffffff", red: "ff0000", green: "008000", blue: "0000ff", yellow: "ffff00",
  orange: "ffa500", purple: "800080", gray: "808080", grey: "808080", brown: "a52a2a", cyan: "00ffff", magenta: "ff00ff",
};

/** ".": the run's own colour; otherwise "aarrggbb". */
export function inkOf(value: string): string {
  const v = value.trim().toLowerCase();
  if (v === "currentcolor") return ".";
  if (NAMES[v]) return `ff${NAMES[v]}`;
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return `ff${[...m[1]].map((c) => c + c).join("")}`;
  m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) return `ff${m[1]}`;
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v);
  if (rgb) {
    const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
    return hex(rgb[4] === undefined ? 255 : Number(rgb[4]) * 255) + hex(+rgb[1]) + hex(+rgb[2]) + hex(+rgb[3]);
  }
  throw new Error(`svgPicture: colour "${value}" is not understood`);
}

// ── Paths ────────────────────────────────────────────────────────────────

/** Rounds coordinates to the drawing's precision: whole units where a
 * unit is a thousandth of the drawing's size or less (MathJax: a thousandth
 * of an em, 0.05 of a pixel at 48 pixels to the em), otherwise as many
 * decimals as bring it there. Shorter ops are less to send and to read. */
let unit = 1;
const r1 = (n: number) => (unit === 1 ? "" + Math.round(n) : "" + Math.round(n * unit) / unit);

const isDigit = (c: number) => c >= 48 && c <= 57;

/** An SVG path's d, made absolute M/L/Q/C/Z with m applied to each point,
 * as one string of ops. Arcs throw: no drawing this module is for has one
 * (MathJax's glyphs are lines and quadratic curves).
 *
 * Read with a hand-written scanner and written into one array joined once:
 * a lesson converts hundreds of formulas of hundreds of points each, and a
 * regular expression and a string per point made this the slow part. */
export function pathOps(d: string, m: Matrix): string {
  const out: string[] = [];
  const n = d.length;
  let i = 0;
  const skip = () => {
    while (i < n) {
      const c = d.charCodeAt(i);
      if (c === 32 || c === 44 || c === 9 || c === 10 || c === 13) i++;
      else break;
    }
  };
  /** The next number, or NaN where there is none. Digits are summed as
   * they are read (no substring per number); only an exponent, which
   * MathJax never writes, goes through the slower general parse. */
  const num = (): number => {
    skip();
    const start = i;
    let c = d.charCodeAt(i);
    let sign = 1;
    if (c === 43 || c === 45) { if (c === 45) sign = -1; c = d.charCodeAt(++i); }
    let digits = false;
    let v = 0;
    while (isDigit(c)) { digits = true; v = v * 10 + (c - 48); c = d.charCodeAt(++i); }
    if (c === 46) { // a point, and only one: ".5.5" is two numbers
      c = d.charCodeAt(++i);
      let scale = 0.1;
      while (isDigit(c)) { digits = true; v += (c - 48) * scale; scale /= 10; c = d.charCodeAt(++i); }
    }
    if (!digits) { i = start; return NaN; }
    if (c === 101 || c === 69) { // exponent
      let j = i + 1;
      let e = d.charCodeAt(j);
      if (e === 43 || e === 45) e = d.charCodeAt(++j);
      if (isDigit(e)) {
        while (isDigit(e)) e = d.charCodeAt(++j);
        i = j;
        return +d.slice(start, i);
      }
    }
    return sign * v;
  };
  const need = () => {
    const v = num();
    if (Number.isNaN(v)) throw new Error("svgPicture: a path ends too soon");
    return v;
  };
  const [ma, mb, mc, md, me, mf] = m;
  const pt = (px: number, py: number) => {
    out.push(r1(ma * px + mc * py + me), r1(mb * px + md * py + mf));
  };
  let cmd = "";
  // The pen, the subpath's start and the last control point (for T and S),
  // all in the path's own coordinates, before m.
  let x = 0, y = 0, sx = 0, sy = 0;
  let qx = 0, qy = 0, cx = 0, cy = 0;
  let last = "";
  for (;;) {
    skip();
    if (i >= n) break;
    const ch = d[i];
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) { cmd = ch; i++; }
    else if (!cmd) throw new Error("svgPicture: a path starts without a command");
    const up = cmd.toUpperCase();
    const rel = cmd !== up;
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (up) {
      case "M":
        x = ox + need(); y = oy + need(); sx = x; sy = y;
        out.push("M"); pt(x, y);
        // Pairs after a moveto are linetos.
        cmd = rel ? "l" : "L";
        last = "M";
        continue;
      case "L": x = ox + need(); y = oy + need(); out.push("L"); pt(x, y); break;
      case "H": x = ox + need(); out.push("L"); pt(x, y); break;
      case "V": y = oy + need(); out.push("L"); pt(x, y); break;
      case "Q":
        qx = ox + need(); qy = oy + need(); x = ox + need(); y = oy + need();
        out.push("Q"); pt(qx, qy); pt(x, y);
        last = "Q";
        continue;
      case "T":
        // The control point mirrors the last one, or is the pen after
        // anything but a quadratic.
        if (last === "Q") { qx = 2 * x - qx; qy = 2 * y - qy; } else { qx = x; qy = y; }
        x = ox + need(); y = oy + need();
        out.push("Q"); pt(qx, qy); pt(x, y);
        last = "Q";
        continue;
      case "C": {
        const x1 = ox + need(), y1 = oy + need();
        cx = ox + need(); cy = oy + need(); x = ox + need(); y = oy + need();
        out.push("C"); pt(x1, y1); pt(cx, cy); pt(x, y);
        last = "C";
        continue;
      }
      case "S": {
        const x1 = last === "C" ? 2 * x - cx : x, y1 = last === "C" ? 2 * y - cy : y;
        cx = ox + need(); cy = oy + need(); x = ox + need(); y = oy + need();
        out.push("C"); pt(x1, y1); pt(cx, cy); pt(x, y);
        last = "C";
        continue;
      }
      case "Z": x = sx; y = sy; out.push("Z"); cmd = ""; break;
      default: throw new Error(`svgPicture: path command "${cmd}" is not drawn`);
    }
    last = up;
  }
  return out.join(" ");
}

// ── The walk ─────────────────────────────────────────────────────────────

type Paint = { fill: string; stroke: string; strokeWidth: number };

const num = (s: string | undefined, fallback = 0) => {
  if (s === undefined || s === "") return fallback;
  const v = parseFloat(s);
  if (!Number.isFinite(v)) throw new Error(`svgPicture: "${s}" is not a number`);
  return v;
};

/** How much a matrix stretches a length (for stroke widths and text
 * sizes): the square root of its area scale, exact for the uniform scales
 * MathJax uses. */
const stretch = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

/** The elements that draw nothing and hold nothing drawn. */
const SILENT = new Set(["title", "desc", "metadata"]);

/** An SVG made into ops. `width` and `height` are its viewBox's (or, with
 * none, its width and height attributes'), in the units the ops use. */
export function svgPicture(xml: string): Drawing {
  const top = parseXml(xml);
  if (top.name !== "svg") throw new Error("svgPicture: not an SVG");
  const vb = (top.attrs.viewBox ?? "").split(/[\s,]+/).filter(Boolean).map(Number);
  const [vx, vy, vw, vh] = vb.length === 4 ? vb : [0, 0, num(top.attrs.width), num(top.attrs.height)];
  if (!(vw > 0) || !(vh > 0)) throw new Error("svgPicture: the SVG has no size");
  unit = Math.max(1, 10 ** Math.ceil(Math.log10(1000 / Math.max(vw, vh))));
  const ops: string[] = [];
  let ink = "";
  const setInk = (c: string) => {
    if (c !== ink) { ops.push(`K ${c}`); ink = c; }
  };
  // Ends the path just pushed: filled, stroked or both, with the paint in
  // force. A shape with neither never gets here: it is dropped before its
  // path is pushed (visible()).
  const paint = (p: Paint, m: Matrix) => {
    const fills = p.fill !== "none";
    const w = p.stroke !== "none" && p.strokeWidth > 0 ? p.strokeWidth * stretch(m) : 0;
    ops.push(fills && w ? `B ${r1(w)}` : fills ? "F" : `S ${r1(w)}`);
  };
  /** Whether a shape with this paint shows at all. */
  const visible = (p: Paint) => p.fill !== "none" || (p.stroke !== "none" && p.strokeWidth > 0);
  // Ink is chosen before a path's tokens are pushed, so the K lands before
  // its M; paint() then only adds the F, S or B.
  const prePaint = (p: Paint) => {
    const fills = p.fill !== "none";
    const strokes = p.stroke !== "none" && p.strokeWidth > 0;
    if (fills && strokes && inkOf(p.fill) !== inkOf(p.stroke)) {
      throw new Error("svgPicture: a shape filled and stroked in two colours is not drawn");
    }
    if (fills) setInk(inkOf(p.fill));
    else if (strokes) setInk(inkOf(p.stroke));
  };
  const rectPath = (m: Matrix, x: number, y: number, w: number, h: number) => {
    const at = (px: number, py: number) => apply(m, px, py).map(r1).join(" ");
    ops.push(`M ${at(x, y)}`, `L ${at(x + w, y)}`, `L ${at(x + w, y + h)}`, `L ${at(x, y + h)}`, "Z");
  };
  const walk = (el: El, m: Matrix, p: Paint) => {
    const a = el.attrs;
    const own: Paint = {
      fill: a.fill ?? p.fill,
      stroke: a.stroke ?? p.stroke,
      strokeWidth: a["stroke-width"] !== undefined ? num(a["stroke-width"]) : p.strokeWidth,
    };
    if (a.style && /(fill|stroke|transform|display|visibility)\s*:/.test(a.style) && el !== top) {
      throw new Error(`svgPicture: style="${a.style}" is not drawn`);
    }
    if (a.display === "none" || a.visibility === "hidden") return;
    const mt = a.transform !== undefined ? mul(m, parseTransform(a.transform)) : m;
    switch (el.name) {
      case "svg": {
        if (el === top) {
          for (const k of el.kids) if (typeof k !== "string") walk(k, mt, own);
          return;
        }
        // A box of its own: placed at x,y, its viewBox fitted to its
        // width and height (preserveAspectRatio's default, xMidYMid meet),
        // and clipped to it, as an inner <svg> is by default.
        const x = num(a.x), y = num(a.y), w = num(a.width), h = num(a.height);
        const inner = (a.viewBox ?? "").split(/[\s,]+/).filter(Boolean).map(Number);
        let box: Matrix = [1, 0, 0, 1, x, y];
        if (inner.length === 4 && inner[2] > 0 && inner[3] > 0) {
          const none = (a.preserveAspectRatio ?? "").trim() === "none";
          const sx = w / inner[2], sy = h / inner[3];
          const s = Math.min(sx, sy);
          const [kx, ky] = none ? [sx, sy] : [s, s];
          const dx = none ? 0 : (w - inner[2] * s) / 2, dy = none ? 0 : (h - inner[3] * s) / 2;
          box = mul(box, [kx, 0, 0, ky, dx - inner[0] * kx, dy - inner[1] * ky]);
        }
        const [x0, y0] = apply(mt, x, y);
        const [x1, y1] = apply(mt, x + w, y + h);
        if (mt[1] !== 0 || mt[2] !== 0) throw new Error("svgPicture: a turned inner <svg> is not drawn");
        ops.push(`R ${r1(Math.min(x0, x1))} ${r1(Math.min(y0, y1))} ${r1(Math.abs(x1 - x0))} ${r1(Math.abs(y1 - y0))}`);
        for (const k of el.kids) if (typeof k !== "string") walk(k, mul(mt, box), own);
        ops.push("U");
        return;
      }
      case "g":
        for (const k of el.kids) if (typeof k !== "string") walk(k, mt, own);
        return;
      case "path": {
        const path = pathOps(a.d ?? "", mt);
        if (!path || !visible(own)) return;
        prePaint(own);
        ops.push(path);
        paint(own, mt);
        return;
      }
      case "rect": {
        const w = num(a.width), h = num(a.height);
        if (w <= 0 || h <= 0 || !visible(own)) return;
        if (a.rx || a.ry) throw new Error("svgPicture: a rounded <rect> is not drawn");
        prePaint(own);
        rectPath(mt, num(a.x), num(a.y), w, h);
        paint(own, mt);
        return;
      }
      case "line": {
        const lp: Paint = { ...own, fill: "none" };
        if (lp.stroke === "none" || !(lp.strokeWidth > 0)) return;
        prePaint(lp);
        const [x1, y1] = apply(mt, num(a.x1), num(a.y1));
        const [x2, y2] = apply(mt, num(a.x2), num(a.y2));
        ops.push(`M ${r1(x1)} ${r1(y1)}`, `L ${r1(x2)} ${r1(y2)}`);
        paint(lp, mt);
        return;
      }
      case "polygon":
      case "polyline": {
        const v = (a.points ?? "").split(/[\s,]+/).filter(Boolean).map(Number);
        if (v.length < 4) return;
        const pp: Paint = el.name === "polyline" ? { ...own, fill: "none" } : own;
        if (!visible(pp)) return;
        prePaint(pp);
        for (let k = 0; k + 1 < v.length; k += 2) {
          const [px, py] = apply(mt, v[k], v[k + 1]);
          ops.push(`${k ? "L" : "M"} ${r1(px)} ${r1(py)}`);
        }
        if (el.name === "polygon") ops.push("Z");
        paint(pp, mt);
        return;
      }
      case "circle":
      case "ellipse": {
        const cx = num(a.cx), cy = num(a.cy);
        const rx = el.name === "circle" ? num(a.r) : num(a.rx), ry = el.name === "circle" ? num(a.r) : num(a.ry);
        if (rx <= 0 || ry <= 0 || !visible(own)) return;
        prePaint(own);
        // Four cubic quarters; k is the usual 4/3·(√2−1).
        const k = 0.5522847498;
        const P = (px: number, py: number) => apply(mt, px, py).map(r1).join(" ");
        ops.push(`M ${P(cx + rx, cy)}`,
          `C ${P(cx + rx, cy + k * ry)} ${P(cx + k * rx, cy + ry)} ${P(cx, cy + ry)}`,
          `C ${P(cx - k * rx, cy + ry)} ${P(cx - rx, cy + k * ry)} ${P(cx - rx, cy)}`,
          `C ${P(cx - rx, cy - k * ry)} ${P(cx - k * rx, cy - ry)} ${P(cx, cy - ry)}`,
          `C ${P(cx + k * rx, cy - ry)} ${P(cx + rx, cy - k * ry)} ${P(cx + rx, cy)}`, "Z");
        paint(own, mt);
        return;
      }
      case "text": {
        // MathJax writes a character its fonts lack (an "é" in \text) as
        // text in the phone's own font, flipped back upright.
        const words = el.kids.map((k) => (typeof k === "string" ? k : "")).join("");
        if (!words) return;
        if (mt[1] !== 0 || mt[2] !== 0 || mt[0] <= 0 || Math.abs(mt[0] - mt[3]) > 1e-6) {
          throw new Error("svgPicture: text that is turned, flipped or stretched is not drawn");
        }
        const size = num((a["font-size"] ?? "").replace(/px$/, ""), 16) * mt[0];
        const variant = a["data-variant"] ?? "";
        const bold = a["font-weight"] === "bold" || /bold/.test(variant);
        const italic = a["font-style"] === "italic" || /italic/.test(variant);
        const fam = a["font-family"] ?? "serif";
        const family = /mono/.test(fam) ? "m" : /sans/.test(fam) ? "n" : "s";
        if (own.fill === "none") return;
        setInk(inkOf(own.fill));
        const [tx, ty] = apply(mt, num(a.x), num(a.y));
        ops.push(`T ${r1(tx)} ${r1(ty)} ${r1(size)} ${(bold ? 1 : 0) + (italic ? 2 : 0)} ${family} ${encodeURIComponent(words)}`);
        return;
      }
      default:
        if (SILENT.has(el.name)) return;
        throw new Error(`svgPicture: <${el.name}> is not drawn`);
    }
  };
  // The drawing's top-left corner is 0,0: the viewBox's origin moved there.
  walk(top, [1, 0, 0, 1, -vx, -vy], { fill: "black", stroke: "none", strokeWidth: 1 });
  return { width: vw, height: vh, ops: ops.join(" ") };
}
