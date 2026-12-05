// svgPicture: an SVG made into the ops the native views draw. The cases are
// what MathJax writes (glyph paths in lines and quadratics with T and H/V
// shorthands, transforms nested in groups, rules as rects, a stretched
// glyph clipped by an inner <svg>, a character its fonts lack as <text>),
// checked point by point, and what the module refuses rather than misdraw.
import { inkOf, parseTransform, parseXml, pathOps, svgPicture } from "../svgPicture";

const I = parseTransform("");
/** A path's ops as one entry per command, for reading. */
const P = (d: string, m = I) => pathOps(d, m).split(/ (?=[MLQCZ])/);

describe("paths", () => {
  test("relative and shorthand commands become absolute M, L, Q, C and Z", () => {
    expect(P("M10 20 h5 v5 H0 V0 l1 1 z", I)).toEqual(["M 10 20", "L 15 20", "L 15 25", "L 0 25", "L 0 0", "L 1 1", "Z"]);
    // T mirrors the last Q's control point; after anything else it is the pen.
    expect(P("M0 0 Q10 10 20 0 T40 0", I)).toEqual(["M 0 0", "Q 10 10 20 0", "Q 30 -10 40 0"]);
    expect(P("M0 0 T10 0", I)).toEqual(["M 0 0", "Q 0 0 10 0"]);
    // S likewise for cubics; pairs after M are lines.
    expect(P("M0 0 C0 10 10 10 10 0 S20 -10 20 0", I)).toEqual(["M 0 0", "C 0 10 10 10 10 0", "C 10 -10 20 -10 20 0"]);
    expect(P("m1 1 2 2 3 3", I)).toEqual(["M 1 1", "L 3 3", "L 6 6"]);
    // Numbers run together as SVG allows ("1-2", ".5.5").
    expect(P("M1-2L.5.5", I)).toEqual(["M 1 -2", "L 1 1"]);
    expect(P("M1e1 2E-1", I)).toEqual(["M 10 0"]);
  });

  test("the matrix is applied to every point, rounded to the drawing's precision", () => {
    expect(P("M1 1 L2 3", parseTransform("translate(10,20) scale(2)"))).toEqual(["M 12 22", "L 14 26"]);
    // A MathJax-sized drawing (a thousand units to the em): whole units.
    svgPicture('<svg viewBox="0 0 1000 1000"></svg>');
    expect(P("M0.4 0", I)).toEqual(["M 0 0"]);
    // A drawing 24 units across (an icon): two decimals keep it as fine.
    expect(svgPicture('<svg viewBox="0 0 24 24"><path d="M1.234 5.678L2 2"/></svg>').ops).toBe("K ff000000 M 1.23 5.68 L 2 2 F");
  });

  test("arcs and broken paths are refused", () => {
    expect(() => pathOps("M0 0 A5 5 0 0 1 10 10", I)).toThrow(/not drawn/);
    expect(() => pathOps("M0", I)).toThrow(/ends too soon/);
    expect(() => pathOps("0 0", I)).toThrow(/without a command/);
  });
});

test("transforms in order: MathJax's translate then scale, and the others", () => {
  expect(parseTransform("translate(605,363) scale(0.707)")).toEqual([0.707, 0, 0, 0.707, 605, 363]);
  expect(parseTransform("scale(1,-1)")).toEqual([1, 0, 0, -1, 0, 0]);
  expect(parseTransform("matrix(1 2 3 4 5 6)")).toEqual([1, 2, 3, 4, 5, 6]);
  const r = parseTransform("rotate(90)");
  expect(r.map((x) => Math.round(x * 1e9) / 1e9)).toEqual([0, 1, -1, 0, 0, 0]);
  expect(() => parseTransform("perspective(3)")).toThrow(/not understood/);
});

test("colours: currentColor is the run's, others as ARGB hex; unknown names refused", () => {
  expect(inkOf("currentColor")).toBe(".");
  expect(inkOf("red")).toBe("ffff0000");
  expect(inkOf("#0a0")).toBe("ff00aa00");
  expect(inkOf("rgba(0, 0, 255, 0.5)")).toBe("800000ff");
  expect(() => inkOf("papayawhip")).toThrow(/not understood/);
});

test("the XML reader: attributes, entities, nesting, and what it refuses", () => {
  const el = parseXml('<svg a="1" b=\'x &amp; y\'><g><text>&#x3B1;&lt;</text></g><path d="M0 0"/></svg>');
  expect(el.name).toBe("svg");
  expect(el.attrs).toEqual({ a: "1", b: "x & y" });
  const g = el.kids[0] as { kids: { kids: string[] }[] };
  expect(g.kids[0].kids[0]).toBe("α<");
  expect(() => parseXml("<svg><g></svg>")).toThrow();
  expect(() => parseXml("<svg>")).toThrow(/not complete/);
});

// x² as MathJax writes it (paths cut short).
const SQUARE = '<svg style="vertical-align: -0.025ex;" xmlns="http://www.w3.org/2000/svg" width="2.282ex" height="1.912ex" role="img" focusable="false" viewBox="0 -833.9 1008.6 844.9">'
  + '<g stroke="currentColor" fill="currentColor" stroke-width="0" transform="scale(1,-1)"><g data-mml-node="math"><g data-mml-node="msup">'
  + '<g data-mml-node="mi"><path data-c="1D465" d="M52 289Q59 331 106 386T222 442Z"></path></g>'
  + '<g data-mml-node="mn" transform="translate(605,363) scale(0.707)"><path data-c="32" d="M109 429Q82 429 66 447Z"></path></g>'
  + "</g></g></g></svg>";

test("MathJax's x²: flipped upright, moved to the viewBox's corner, the 2 raised and scaled", () => {
  const d = svgPicture(SQUARE);
  expect(d.width).toBeCloseTo(1008.6);
  expect(d.height).toBeCloseTo(844.9);
  const ops = d.ops.split(" ");
  // One ink (the run's), then two filled glyphs.
  expect(d.ops.startsWith("K . M ")).toBe(true);
  expect(ops.filter((t) => t === "F")).toHaveLength(2);
  expect(ops.filter((t) => t === "K")).toHaveLength(1);
  // x's first point: (52, 289) flipped is (52, -289), then down by 833.9.
  expect(d.ops).toContain("M 52 545");
  // 2's first point: 605 + 109·0.707, and −(363 + 429·0.707) + 833.9.
  expect(d.ops).toContain(`M ${Math.round(605 + 109 * 0.707)} ${Math.round(833.9 - 363 - 429 * 0.707)}`);
});

test("a fraction's rule is a filled rect; a boxed formula's frame a stroked one", () => {
  const frac = svgPicture('<svg viewBox="0 -100 100 200"><g fill="currentColor" stroke="currentColor" stroke-width="0" transform="scale(1,-1)"><rect width="50" height="10" x="10" y="20"></rect></g></svg>');
  expect(frac.ops).toBe("K . M 10 80 L 60 80 L 60 70 L 10 70 Z F");
  const boxed = svgPicture('<svg viewBox="0 0 100 100"><g fill="currentColor" stroke="currentColor" stroke-width="0"><rect x="0" y="0" width="10" height="10" fill="none" stroke-width="67"></rect></g></svg>');
  expect(boxed.ops).toBe("K . M 0 0 L 10 0 L 10 10 L 0 10 Z S 67");
  // Neither filled nor stroked: nothing drawn at all.
  expect(svgPicture('<svg viewBox="0 0 10 10"><rect width="5" height="5" fill="none"/></svg>').ops).toBe("");
});

test("an inner <svg> (a stretched glyph) is placed, fitted and clipped to its box", () => {
  const d = svgPicture('<svg viewBox="0 0 200 100"><g fill="currentColor"><svg x="10" y="20" width="100" height="50" viewBox="50 0 200 100"><path d="M50 0 L250 100"/></svg></g></svg>');
  expect(d.ops).toBe("R 10 20 100 50 K . M 10 20 L 110 70 F U");
});

test("text for a character the fonts lack: upright, at its size, percent-encoded", () => {
  const d = svgPicture('<svg viewBox="0 -750 1000 950"><g fill="currentColor" transform="scale(1,-1)"><text data-variant="normal" transform="scale(1,-1)" font-size="884px" font-family="serif">é b</text></g></svg>');
  expect(d.ops).toBe("K . T 0 750 884 0 s %C3%A9%20b");
  const bold = svgPicture('<svg viewBox="0 0 10 10"><text data-variant="bold-italic" font-size="5" font-family="sans-serif">a</text></svg>');
  expect(bold.ops).toBe("K ff000000 T 0 0 5 3 n a");
  expect(() => svgPicture('<svg viewBox="0 0 10 10"><text transform="scale(1,-1)">a</text></svg>')).toThrow(/flipped/);
});

test("colours are emitted only when they change", () => {
  const d = svgPicture('<svg viewBox="0 0 10 10"><g fill="currentColor"><path d="M0 0L1 1"/><path d="M0 0L2 2"/><g fill="red"><path d="M0 0L3 3"/></g><path d="M0 0L4 4"/></g></svg>');
  expect(d.ops).toBe("K . M 0 0 L 1 1 F M 0 0 L 2 2 F K ffff0000 M 0 0 L 3 3 F K . M 0 0 L 4 4 F");
});

test("what is not drawn is refused, never left out", () => {
  expect(() => svgPicture('<svg viewBox="0 0 10 10"><use href="#a"/></svg>')).toThrow(/<use> is not drawn/);
  expect(() => svgPicture('<svg viewBox="0 0 10 10"><rect width="1" height="1" rx="1"/></svg>')).toThrow(/rounded/);
  expect(() => svgPicture('<svg viewBox="0 0 10 10"><path d="M0 0L1 1" fill="red" stroke="blue" stroke-width="1"/></svg>')).toThrow(/two colours/);
  expect(() => svgPicture("<g></g>")).toThrow(/not an SVG/);
  expect(() => svgPicture('<svg width="0" height="0"></svg>')).toThrow(/no size/);
});
