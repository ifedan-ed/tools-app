// Table layout. the owner's decision (2026-10-05, final, overriding the
// website's own unlimited-width table): scroll sideways the way Open WebUI
// does — one horizontal-scroll wrapper per table, columns at their natural
// content width (never equal flex:1 shares), a sensible minimum so a short
// column stays tappable, and a maximum beyond which a cell wraps at word
// boundaries instead of stretching the row forever, except that a single
// unbreakable word is never cut mid-word to stay under that maximum (see
// estimateColumnWidths' word floor, below). A browser's table layout does
// this by measuring every cell; React Native has no such pass, so this
// estimates a column's width from its longest cell's character count —
// deterministic (no flicker, no onLayout round trip) and close enough that
// it reads as a table, not a list of mismatched boxes. Pure and
// framework-free so it is testable without a renderer; Markdown.tsx is the
// only caller.
//
// This also fixes the structural bug underneath the visible one: feeding the
// library's default `table`/`tr`/`th`/`td` rules a `style` prop can only add
// or override individual keys (createRenderer.ts's getStyle merges per key),
// never remove the base `flex: 1` that forces equal-width columns — which is
// also what crowds a citation chip onto its own wrapped line in a narrow
// column. Markdown.tsx's `table` rule bypasses that default rendering
// entirely and builds the grid itself from the raw AST, so cells render with
// a real fixed width and one shared inline Text per cell.

/** The shape this module actually reads off an AST node — a subset of the
 * markdown-display library's ASTNode, kept framework-free so fixtures here
 * don't need that library's types. `attributes.style` is markdown-it's own
 * column-alignment markup (from `:---:`/`---:`), set on every th/td in that
 * column; `sourceMeta` is only ever read off an `assistant_cite` node —
 * citations.js's citationRule sets `token.meta = {source, display}`, and
 * tokensToAST carries it through unchanged. */
export type MDNode = {
  type: string;
  content?: string;
  attributes?: Record<string, string>;
  children?: MDNode[];
  sourceMeta?: { source?: number; display?: number } | null;
};

/** One inline run of a table cell's content: a citation chip, an image, or
 * plain text with the marks collected from its ancestor
 * strong/em/code_inline/s nodes. */
export type CellRun = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  strike?: boolean;
  cite?: { identity: string; display: string };
  image?: { uri: string; alt: string };
};

// citations.js's own safeImageUrl (installCitations' image renderer override):
// data:image/* and same-origin http(s) only. A disallowed image is never
// searched for citations — it falls back to its raw alt text, exactly as
// written, below — which is why this is read off the shared module rather
// than reimplemented.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { safeImageUrl } = require("../shared/citations.js") as { safeImageUrl(src: unknown): string };

/** A cell's content, flattened to the runs it renders — always from a single
 * shared Text, so a trailing citation chip flows at the end of the sentence
 * instead of wrapping onto a line of its own. `th`/`td` cells and their
 * `inline` child all recurse the same way; only the mark-setting nodes
 * (strong/em/s), the leaf nodes (text/code_inline/breaks) and the citation
 * leaf (assistant_cite) differ. */
export function cellRuns(node: MDNode | undefined, mark: Omit<CellRun, "text"> = {}): CellRun[] {
  if (!node) return [];
  switch (node.type) {
    case "text":
      return node.content ? [{ ...mark, text: node.content }] : [];
    case "code_inline":
      return [{ ...mark, code: true, text: node.content || "" }];
    case "softbreak":
    case "hardbreak":
      return [{ ...mark, text: " " }];
    case "strong":
      return (node.children || []).flatMap((c) => cellRuns(c, { ...mark, bold: true }));
    case "em":
      return (node.children || []).flatMap((c) => cellRuns(c, { ...mark, italic: true }));
    case "s":
      return (node.children || []).flatMap((c) => cellRuns(c, { ...mark, strike: true }));
    // citations.js's citationRule, installed on the markdown-it instance
    // Markdown.tsx hands this library (lib/citations.ts), pushes one
    // `assistant_cite` token per cited number — a sibling of the cell's own
    // text in the same `inline` node, not a block of its own, which is what
    // keeps the chip on the same line as the text it follows.
    case "assistant_cite": {
      const meta = node.sourceMeta || {};
      const display = String(meta.display ?? "");
      return [{ ...mark, text: display, cite: { identity: String(meta.source ?? ""), display } }];
    }
    case "link":
      // citations.js's citationRule runs before markdown-it's own link rule
      // (installed `before('escape', …)`), so a real http(s) link in a cell
      // is the only kind of `link` node that ever reaches here; it still
      // reads fine as plain inline text (it just loses tap-to-open).
      return (node.children || []).flatMap((c) => cellRuns(c, mark));
    // Matched to citations.js's own image renderer override (installCitations):
    // an allowed image renders; a disallowed one falls back to its raw alt
    // text, `node.content`, exactly as the website's renderer does — never
    // recursed into like the default case below, which would otherwise walk
    // into the alt text's own parsed inline tokens (including any
    // `assistant_cite` among them) and chip a citation the image was never
    // actually searched for. `node.attributes.alt` is markdown-it's own
    // placeholder — always '', only ever filled in by the html renderer's
    // default image rule, which this parse-only pipeline never calls — so
    // the alt text is `node.content` on both branches.
    case "image":
      return safeImageUrl(node.attributes?.src)
        ? [{ ...mark, text: "", image: { uri: node.attributes?.src || "", alt: node.content || "" } }]
        : [{ ...mark, text: node.content || "Image" }];
    default:
      return (node.children || []).flatMap((c) => cellRuns(c, mark));
  }
}

/** A cell's plain text, for width estimation only — every run's text, marks
 * dropped. */
export function cellPlainText(node: MDNode | undefined): string {
  return cellRuns(node)
    .map((r) => r.text)
    .join("");
}

/** The header cells and body rows of a `table` AST node's own children
 * (thead > tr > th*, tbody > tr* > td*) — each entry is the cell node itself,
 * one level above its `inline` content, so a caller can get both its plain
 * text and its runs from the same node. */
export function tableRows(table: MDNode): { header: MDNode[]; body: MDNode[][] } {
  const thead = (table.children || []).find((n) => n.type === "thead");
  const tbody = (table.children || []).find((n) => n.type === "tbody");
  const header = thead?.children?.[0]?.children || [];
  const body = (tbody?.children || []).map((tr) => tr.children || []);
  return { header, body };
}

/** A column's alignment, from markdown-it's own `:---:`/`---:` markup —
 * every th/td in that column carries the same `style="text-align:…"`
 * attribute (set by markdown-it's table rule itself, not by anything
 * citations.js or this app adds), so any one cell in the column answers it.
 * Left is the default: markdown-it emits no style attribute for it at all. */
export function cellAlign(node: MDNode | undefined): "left" | "center" | "right" {
  const m = /text-align:\s*(left|right|center)/.exec(node?.attributes?.style || "");
  return (m?.[1] as "left" | "right" | "center") || "left";
}

export const TABLE_COL_MIN = 72; // a one/two-word header still reads comfortably, not squeezed
export const TABLE_COL_MAX = 220; // beyond this a cell wraps at spaces rather than stretching the row
const CHAR_PX = 6.6; // ~ this table's 12px cell font's average glyph advance
const CELL_PAD_PX = 20; // the cell's own left+right padding (table.cell below)

/** The widest single word in a cell's text, in estimated pixels — a column
 * must be at least this wide, maximum or no maximum, because a word with no
 * space in it has nowhere to wrap: force it into a narrower column and the
 * text wraps mid-word instead ("hypermetaboli" / "sm"), which word-wrapped
 * prose must never do. Not a concern for most cells (TABLE_COL_MAX is wide
 * enough for any ordinary word), only for an unbroken run like a long
 * chemical name or a URL. */
function longestWordPx(text: string, charPx: number): number {
  return (text || "").split(/\s+/).reduce((widest, word) => Math.max(widest, word.length * charPx), 0);
}

/**
 * A width per column index, from every row's longest cell in that column —
 * the closest a character-count estimate gets to a browser's own auto table
 * layout without a measurement pass. `rows` is header-then-body so a wide
 * header also holds its column open. The maximum caps an ordinary cell's
 * width, but never below what its own longest unbreakable word needs.
 */
export function estimateColumnWidths(
  rows: string[][],
  opts: { min?: number; max?: number; charPx?: number; padPx?: number } = {},
): number[] {
  const min = opts.min ?? TABLE_COL_MIN;
  const max = opts.max ?? TABLE_COL_MAX;
  const charPx = opts.charPx ?? CHAR_PX;
  const padPx = opts.padPx ?? CELL_PAD_PX;
  const columns = rows.reduce((n, row) => Math.max(n, row.length), 0);
  const widths = new Array(columns).fill(min);
  const wordFloors = new Array(columns).fill(0);
  rows.forEach((row) => {
    row.forEach((cell, i) => {
      const natural = Math.ceil((cell || "").length * charPx) + padPx;
      if (natural > widths[i]) widths[i] = natural;
      const wordFloor = Math.ceil(longestWordPx(cell, charPx)) + padPx;
      if (wordFloor > wordFloors[i]) wordFloors[i] = wordFloor;
    });
  });
  return widths.map((w, i) => Math.max(min, wordFloors[i], Math.min(max, w)));
}
