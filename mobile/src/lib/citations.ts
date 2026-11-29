// Citations: the website's own public/js/assistant/citations.js, synced
// unchanged into src/shared/citations.js (mobile/scripts/sync-shared.js,
// tests/citations-sync.test.cjs), wired into the app's Markdown renderer
// here. There is no second implementation of what counts as a citation any
// more — a bracket inside a code span, a fence, an HTML tag, a link
// destination or a "[3]:" reference line is recognised, or not, exactly as
// citations.js's own citationRule decides it, because this file hands that
// same function the markdown-it instance that parses the answer.
//
// @ronradtke/react-native-markdown-display accepts a custom `markdownit`
// instance and custom render `rules` (Markdown.tsx uses both): install the
// website's rule on one markdown-it instance, and give every render its own
// citation-tracking env — the library always calls `.parse(text, {})`
// itself, discarding whatever env it was handed, so the one job of the
// wrapper below is to replace that empty object with the one citations.js's
// rules actually read and write (assistantSources, assistantCiteOrder).
import { createMarkdownIt } from "@ronradtke/react-native-markdown-display/dist/lib/view/createMarkdownIt.js";

import type { Source } from "@/lib/types";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Cite = require("../shared/citations.js") as {
  installCitations(md: unknown): unknown;
  orderSourcesByCitation(
    text: string,
    sources: Source[] | null | undefined,
    options?: { markdownIt?: unknown },
  ): { text: string; sources: Source[] };
  safeImageUrl(src: unknown): string;
};

// The website provides `markdownit` as a global from its own vendor script
// (public/index.html's markdown-it.min.js, loaded before clinicalAssistant.js
// ever runs) — citations.js's resolveRenderer falls back to it when nothing
// hands the module its own instance. Nothing below relies on that fallback
// (every call passes its own instance instead), but it is set up the same
// way the website sets it up, in case any future caller of this module's
// exports forgets to.
type GlobalWithMarkdownIt = typeof globalThis & { markdownit?: unknown };
const globalScope = globalThis as GlobalWithMarkdownIt;
if (!globalScope.markdownit) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  globalScope.markdownit = require("markdown-it");
}

/**
 * One markdown-it instance, built the way the markdown library's own default
 * parser is (so the AST it produces is the one lib/markdownTable.ts and
 * Markdown.tsx's `rules` already assume) — except for `html`, turned on to
 * match the website's own renderer (citations.js's resolveRenderer builds
 * its default with `html: true`). Citations still has to be told where
 * prose is, and a real HTML tag is the one case this app's own default
 * (html: false, so `<` is just a character) got wrong: a `[3]` sitting
 * inside an attribute, as in `<span data-x="[3]">`, is ordinary text once
 * html is off, so the citation rule read it as a real citation — a second
 * chip the website, which tokenizes the tag and never re-scans inside it,
 * never shows. `<1 month`/`<2 years`-style clinical comparisons are safe
 * either way: markdown-it's own tag grammar requires a letter right after
 * `<` (or `</letter`), so a digit never starts a tag.
 *
 * installCitations is idempotent, so reinstalling on every render would be
 * harmless, but there is no reason to — one instance, built once.
 */
const assistantMarkdownIt = Cite.installCitations(createMarkdownIt().set({ html: true })) as ReturnType<typeof createMarkdownIt>;

/**
 * A cluster the model ran out of room for mid-stream — "[1][4][2][3" with no
 * closing bracket on the last one. citations.js's own prepareMarkdown
 * repairs exactly this, with exactly this rule (only when it directly
 * follows complete clusters, so a lone "[3" is left as written), before
 * every render and every orderSourcesByCitation call on the website —
 * but prepareMarkdown is a private helper, not exported, so it cannot be
 * called from here. Mirrored instead, so the app's own streaming preview
 * (Markdown.tsx is handed the partial answer token by token) gets the same
 * repair; a finished answer that happens to end mid-bracket is corrected the
 * same way the website's final, non-streamed render would correct it too.
 */
function sealTrailingCitationCluster(text: string): string {
  return text.replace(/((?:\[\d+\]\s*)+)\[(\d+)\s*$/, "$1[$2]");
}

/**
 * The `markdownit` prop Markdown.tsx hands react-native-markdown-display for
 * one message: same parser instance every time, but its own env seeded with
 * that message's sources, so a `[4]` resolves against this answer's sources
 * and nobody else's.
 *
 * First-appearance numbering starts from `citedBefore`: the sources the
 * answer cited, in order, before this text begins. A whole answer passes
 * nothing and counts from 1. An answer still streaming is drawn a block at a
 * time (chat/StreamingMarkdown), and each block passes what the blocks above
 * it cited (citedBeforeEach below), so a block whose first citation is [2]
 * shows 2, the number the kept answer gives it, and not a fresh 1.
 */
export function citeAwareParser(sources: Source[] | null | undefined, citedBefore: readonly number[] = []) {
  return {
    parse(src: string) {
      return assistantMarkdownIt.parse(sealTrailingCitationCluster(String(src || "")), citeEnv(sources, citedBefore));
    },
  };
}

/** The env citations.js's rules read and write: the sources a `[n]` must
 * name, and the first-appearance order, copied so a parse never changes the
 * caller's list. */
function citeEnv(sources: Source[] | null | undefined, citedBefore: readonly number[]) {
  return { assistantSources: sources || [], assistantOpts: {}, assistantCiteOrder: [...citedBefore] };
}

/** The sources `text` cites, in order of first appearance after
 * `citedBefore` (which it starts with): the same walk of the same tokens the
 * chips are numbered by, so a bracket in code or a link is not counted. */
export function citationOrder(text: string, sources: Source[] | null | undefined, citedBefore: readonly number[] = []): number[] {
  const env = citeEnv(sources, citedBefore);
  assistantMarkdownIt.parse(sealTrailingCitationCluster(String(text || "")), env);
  return env.assistantCiteOrder;
}

/**
 * For each block of an answer drawn a block at a time, the citation order
 * of all the blocks above it: what that block's citeAwareParser starts from,
 * so every chip carries the whole answer's number.
 *
 * Each finished block is parsed for this once: `cache` (one per answer and
 * sources) keeps its order by its place and text, and a finished block's
 * text never changes. The last block, the one still growing, is never parsed
 * here, as no block follows it. So a paint costs a lookup per block, not a
 * second parse of the whole answer.
 */
export function citedBeforeEach(blocks: readonly string[], sources: Source[] | null | undefined, cache: Map<string, number[]> = new Map()): number[][] {
  const out: number[][] = [];
  let before: number[] = [];
  blocks.forEach((block, i) => {
    out.push(before);
    if (i === blocks.length - 1) return;
    const key = `${i}\u0000${before.join(",")}\u0000${block}`;
    let after = cache.get(key);
    if (!after) {
      // No bracket, no citation: most blocks need no parse at all.
      after = block.includes("[") ? citationOrder(block, sources, before) : before;
      cache.set(key, after);
    }
    before = after;
  });
  return out;
}

/**
 * Sources in the order the answer cites them — the website's own
 * orderSourcesByCitation, run through the same markdown-it instance the
 * chips themselves render through (see citeAwareParser above), so the
 * sources sheet and the chips are two views of one walk, not two.
 */
export function orderSourcesByCitation(text: string, sources: Source[] | null | undefined): { text: string; sources: Source[] } {
  return Cite.orderSourcesByCitation(text, sources, { markdownIt: assistantMarkdownIt });
}

/**
 * The website's own safeImageUrl (citations.js's installCitations image
 * renderer override): data:image/* and same-origin http(s) only. Markdown.tsx's
 * own `image` rule and lib/markdownTable.ts's `cellRuns` both gate on this,
 * so an image that would fall back to its alt text on the website does the
 * same here, instead of rendering from an arbitrary URL.
 */
export function safeImageUrl(src: unknown): string {
  return Cite.safeImageUrl(src);
}
