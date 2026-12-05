// Where a piece of reading text is drawn (components/ReadingText.tsx), and
// the style rules its block follows, kept apart from React Native so they
// can be tested on their own.
//
// On the phones a selectable paragraph is one native text view (the
// "block", modules/rich-text); everything else is React Native's ordinary
// Text ("plain"), as is all text in the browser build, which the browser
// selects itself.

export type ReadingRole = "block" | "plain";

/** How a ReadingText draws on `os`: a selectable one is a block on the phones. */
export function readingRole(os: string, selectable: boolean | undefined): ReadingRole {
  return (os === "ios" || os === "android") && selectable === true ? "block" : "plain";
}

// ── Every run's size and colour ─────────────────────────────────────────
// A run takes its block's style, then its own. The native view refuses a
// paragraph with no font size (the Bluesky view it replaced drew such a run
// at size 0, invisibly), so the block always carries a size and a colour.

/** A style as React Native takes it: one object, or a nested list of them with gaps. */
export type StyleLike = Record<string, unknown> | false | null | undefined | readonly StyleLike[];

/** The style properties a paragraph's words take from the blocks around them. */
export const RUN_TEXT_PROPS = [
  "color", "fontFamily", "fontSize", "fontStyle", "fontWeight", "letterSpacing", "lineHeight",
  "textAlign", "textDecorationColor", "textDecorationLine", "textDecorationStyle",
] as const;

/** One flat style object from a nested style, later entries winning (React Native's StyleSheet.flatten, without the import). */
export function flatStyle(style: StyleLike): Record<string, unknown> {
  if (!style) return {};
  if (Array.isArray(style)) return Object.assign({}, ...style.map((s) => flatStyle(s)));
  return { ...(style as Record<string, unknown>) };
}

/** The keys that style the words themselves; every other key (flex,
 * margins, padding, a background, sizes) lays out the block's box. */
const WORD_KEYS = new Set([
  ...RUN_TEXT_PROPS, "fontVariant", "textShadowColor", "textShadowOffset", "textShadowRadius", "textTransform",
  "writingDirection", "includeFontPadding", "verticalAlign", "textAlignVertical", "userSelect",
]);

/** A flat style as the words' part and the box's part (undefined when the
 * style has nothing for the box, the usual case). A block's words go to the
 * text view as its paragraph style; its margins, padding and flex to the
 * view's box. */
export function splitStyle(style: Record<string, unknown>): { text: Record<string, unknown>; box: Record<string, unknown> | undefined } {
  const text: Record<string, unknown> = {};
  const box: Record<string, unknown> = {};
  let boxed = false;
  for (const [k, v] of Object.entries(style)) {
    if (v === undefined) continue;
    if (WORD_KEYS.has(k)) text[k] = v;
    else { box[k] = v; boxed = true; }
  }
  return { text, box: boxed ? box : undefined };
}

/** React Native Text's own defaults, which a block falls back on as an ordinary Text would (no text drawn at size 0). */
export const TEXT_DEFAULTS = { fontSize: 14, color: "#000" } as const;

/**
 * A selectable block's style with a font size and a colour always set: the
 * caller's style, filled in with React Native Text's defaults where it has
 * none, so no run inside can fall to the native size 0. Line height is left
 * alone when unset: 0 there means the font's own spacing, as on a Text.
 */
export function blockStyle(style: StyleLike, defaults: { fontSize: number; color: string } = TEXT_DEFAULTS): Record<string, unknown> {
  const flat = flatStyle(style);
  return { ...flat, fontSize: flat.fontSize ?? defaults.fontSize, color: flat.color ?? defaults.color };
}

/** A node of the markdown library's tree, as much as the text style walk reads. */
type StyledNode = { type?: string };

/**
 * The text style a paragraph's words inherit from the blocks around it (the
 * answer's body, a heading, a quote, a list item): what the markdown library
 * gives each run of plain text (its AstRenderer: the text props of every
 * parent's style, the nearest winning). The paragraph's block is drawn with
 * it, so a run the library draws without inherited styles (a line break, a
 * citation, inline maths) has the paragraph's size, line height and colour
 * instead of none. `parents` is nearest first, as the library hands rules.
 */
export function inheritedTextStyle(parents: readonly StyledNode[], styles: Record<string, StyleLike>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (let i = parents.length - 1; i >= 0; i--) {
    const own = flatStyle(styles[parents[i]?.type || ""]);
    for (const prop of RUN_TEXT_PROPS) if (own[prop] !== undefined) out[prop] = own[prop];
  }
  return out;
}

/** Whether a paragraph's group of runs sits in a heading (the markdown
 * library's heading1 to heading6 among its parents): its block then has the
 * header role, a heading to VoiceOver and TalkBack. */
export function inHeading(parents: readonly StyledNode[]): boolean {
  return parents.some((p) => /^heading[1-6]$/.test(p?.type || ""));
}

/** A Markdown node drawn as a view in the line: display maths written inside a paragraph, drawn by KaTeX. */
const VIEW_IN_LINE = "assistant_math_block";

type Node = { type?: string; children?: Node[] };

/**
 * Whether a paragraph's group of runs (the markdown library's `textgroup`
 * node) holds a view in its line, at any depth. Such a paragraph stays
 * ordinary Text (components/Markdown.tsx): a text view's runs are words,
 * never views. A picture is never in a group:
 * the library lifts it out as a block of its own, so its paragraph's words
 * stay selectable and the picture tappable.
 */
export function holdsView(node: Node): boolean {
  return (node.children || []).some((child) => child?.type === VIEW_IN_LINE || holdsView(child || {}));
}
