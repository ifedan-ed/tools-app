// Where a piece of reading text is drawn (components/ReadingText.tsx), kept
// apart from React Native so the rule can be tested on its own.
//
// On the iPhone a selectable paragraph is one UITextView (the "block"), and
// every styled run inside it (bold, a link, a citation) must be one of that
// view's own runs (a "run"); anything else is React Native's ordinary Text
// ("plain"). Android and the browser build always draw plain Text, which
// already selects part of a paragraph there.

export type ReadingRole = "block" | "run" | "plain";

/** How a ReadingText draws on `os`: inside a block it is a run; outside, a selectable one opens a block on the iPhone. */
export function readingRole(os: string, insideBlock: boolean, selectable: boolean | undefined): ReadingRole {
  if (os !== "ios") return "plain";
  if (insideBlock) return "run";
  return selectable === true ? "block" : "plain";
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
