// Where a piece of reading text is drawn (components/ReadingText.tsx), kept
// apart from React Native so the rule can be tested on its own.
//
// On the iPhone a selectable paragraph is one UITextView (the "block"), and
// every styled run inside it (bold, a link, a citation) must be one of that
// view's own runs (a "run"); anything else is React Native's ordinary Text
// ("plain"). Android and the browser build always draw plain Text, which
// already selects part of a paragraph there. So does the iPhone while
// VoiceOver is on: the text view has no accessibility of its own, so inside
// it a link or a citation would read as plain words, with no "link", no
// "Source 2" and no way to activate it. React Native's Text keeps all three.

export type ReadingRole = "block" | "run" | "plain";

/** How a ReadingText draws on `os`: inside a block it is a run; outside, a selectable one opens a block on the iPhone, unless a screen reader is on. */
export function readingRole(os: string, insideBlock: boolean, selectable: boolean | undefined, screenReader = false): ReadingRole {
  if (os !== "ios" || screenReader) return "plain";
  if (insideBlock) return "run";
  return selectable === true ? "block" : "plain";
}

// ── Every run's size and colour ─────────────────────────────────────────
// A run in the iPhone's text view takes its block's style, then its own
// (the library's flattenStyles). Whatever neither gives is the native
// component's default, and its defaults are not React Native's: font size 0
// (the text is there but invisible), no colour, line height 0. So the block
// must carry a whole text style for its runs to fall back on.

/** A style as React Native takes it: one object, or a nested list of them with gaps. */
type StyleLike = Record<string, unknown> | false | null | undefined | readonly StyleLike[];

/** The style properties a run of the iPhone's text view draws with (the native run's own props). */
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

/** A Markdown node drawn as a view in the line: display maths written inside a paragraph, drawn by KaTeX. */
const VIEW_IN_LINE = "assistant_math_block";

type Node = { type?: string; children?: Node[] };

/**
 * Whether a paragraph's group of runs (the markdown library's `textgroup`
 * node) holds a view in its line, at any depth. Such a paragraph stays
 * ordinary Text (components/Markdown.tsx): inside a UITextView the drawn
 * formula could not be tapped or scrolled. A picture is never in a group:
 * the library lifts it out as a block of its own, so its paragraph's words
 * stay selectable and the picture tappable.
 */
export function holdsView(node: Node): boolean {
  return (node.children || []).some((child) => child?.type === VIEW_IN_LINE || holdsView(child || {}));
}
