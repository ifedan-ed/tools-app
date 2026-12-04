// An answer as plain readable text: what an answer's Copy and the take
// home's Copy put on the clipboard (the owner, 2026-12-04: Copy gives the
// words, as the Soloclef app's does). Pasted into a note or a message it
// reads as the screen does, with no Markdown marks:
//
// - headings and paragraphs as their words, a blank line between blocks;
// - bullets as "- ", numbered items from the list's own start, nested ones
//   indented, quotes as "> "; a tight list's items on lines of their own, a
//   loose list's (written with blank lines) and two lists in a row with a
//   blank line between, as the screen spaces them;
// - a citation as the number its chip shows ("[2]"), and a "Sources" list at
//   the end naming what each number points at (as Share as text names them);
// - inline maths as readable text where it can be (lib/inlineMath.ts), else
//   the TeX as written; code as written;
// - a table as its rows, " | " between cells;
// - a link as its words, with the address after them when it differs;
// - pictures and raw HTML left out: the words only, with no space left
//   where a picture was;
// - a translated answer (as the chat shows one) numbered as the screen
//   numbers it, the sources its translation dropped listed too.
//
// The answer is parsed by the very parser the chips are drawn from
// (lib/citations.ts's citeAwareParser), so a "[3]" in code or a link is not a
// citation here either, and the numbers match the chips one for one.
//
// Pure: no React, no requests; a whole answer is one parse.
import { citeAwareParser, orderSourcesByCitation } from "./citations";
import { lostCitations } from "./chatActions";
import { inlineMathToUnicode } from "./inlineMath";
import { isPubMedSource, pagesText, paperCitation } from "./sourceLabels";
import type { Source } from "./types";

/** The heading of the list of sources the copied text ends with. */
export const SOURCES_HEADING = "Sources";

/** A markdown-it token, as much of it as this walk reads. */
type Token = {
  type: string;
  tag: string;
  content: string;
  markup: string;
  hidden?: boolean;
  meta?: { source?: unknown; display?: unknown; raw?: string } | null;
  children?: Token[] | null;
  attrGet?: (name: string) => string | null;
};

/** A source in words: "Title, page p", or a PubMed paper's reference with DOI and "PMID: n" (the website's printed reference list). */
export function sourceText(s: Source): string {
  if (isPubMedSource(s)) return `${paperCitation(s, true)}${s.pmid ? ` PMID: ${s.pmid}.` : ""}`;
  const pages = pagesText(s);
  return `${s.title || s.resource || "Source"}${pages ? `, ${pages}` : ""}`;
}

/** A translation's original, as the chat's answer draws a translation (components/chat/MessageList.tsx). */
export type TranslatedFrom = {
  /** The answer as shown, whose citations number the sources (the chips of the translation keep those numbers). */
  shown: string;
  /** The text that was translated: its citations the translation dropped are still listed, as the screen lists them under the translation. */
  original: string;
};

/**
 * The answer's words, its cited sources listed at the end. `sources` as the
 * message keeps them (ordered here as the chips are). For a translation,
 * `from` names what it was translated from: the screen numbers its chips by
 * the answer as shown, and lists the citations the translation dropped
 * ("Sources not carried into the translation"), so the copy does too.
 */
export function answerPlainText(text: string, sources?: Source[] | null, from?: TranslatedFrom): string {
  const ordered = orderSourcesByCitation(from ? from.shown : text, sources || []).sources;
  const tokens = citeAwareParser(ordered).parse(text) as Token[];
  const cited = new Map<string, unknown>(); // the number shown → the source's identity, first seen first
  const body = plainBlocks(tokens, cited);
  // A chip names its source by identity: the original number on a list ordered by citation, else its own number.
  const byIdentity = (identity: unknown) => ordered.find((s) => String(s.sourceNumber ?? s.number) === String(identity));
  for (const identity of from ? lostCitations(from.original, text) : []) {
    const source = byIdentity(identity);
    const display = String(source?.number ?? identity);
    if (source && !cited.has(display)) cited.set(display, identity);
  }
  const list = [...cited]
    // By number: the order the chips were numbered in, and a dropped one in its place among them.
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([display, identity]) => {
      const source = byIdentity(identity);
      return source ? `[${display}] ${sourceText(source)}` : null;
    }).filter((line): line is string => line !== null);
  return list.length ? `${body}\n\n${SOURCES_HEADING}\n${list.join("\n")}` : body;
}

/** A list being read: whether numbered, the next number, the width of its current item's marker, and whether loose (its items' paragraphs written with blank lines between). */
type List = { ordered: boolean; next: number; width: number; loose: boolean };

/** One block of output: its lines, and the lists it sits in, outermost first. */
type Block = { text: string; lists: List[] };

/**
 * What goes between two blocks: a line break when both sit in the same
 * tight list (its items follow each other line by line, as on the screen),
 * else a blank line: between paragraphs, between two lists in a row, and
 * between the items of a loose list. The list that decides is the innermost
 * one holding both blocks.
 */
function between(a: Block, b: Block): string {
  let shared: List | null = null;
  for (let i = 0; i < Math.min(a.lists.length, b.lists.length) && a.lists[i] === b.lists[i]; i++) shared = a.lists[i];
  return shared && !shared.loose ? "\n" : "\n\n";
}

/** The block tokens as text. */
function plainBlocks(tokens: Token[], cited: Map<string, unknown>): string {
  const blocks: Block[] = [];
  // Open lists, innermost last.
  const lists: List[] = [];
  // The marker the next block in a list item opens with ("- ", "3. "), used once.
  let marker: string | null = null;
  let quotes = 0;
  // The table being read: its rows, and the cells of the row being read.
  let table: string[] | null = null;
  let row: string[] = [];

  const push = (text: string) => {
    if (!text.trim()) return;
    // Nested lists indent two spaces a level; a block after an item's first line lines up under its words.
    const indent = "  ".repeat(Math.max(0, lists.length - 1));
    const lead = marker ?? " ".repeat(lists[lists.length - 1]?.width ?? 0);
    const quote = "> ".repeat(quotes);
    const lines = text.replace(/\s+$/, "").split("\n");
    const out = lines.map((line, i) => `${quote}${indent}${i === 0 ? lead : " ".repeat(lead.length)}${line}`);
    blocks.push({ text: out.join("\n"), lists: [...lists] });
    marker = null;
  };

  for (const t of tokens) {
    switch (t.type) {
      case "bullet_list_open":
        lists.push({ ordered: false, next: 1, width: 2, loose: false });
        break;
      case "ordered_list_open":
        lists.push({ ordered: true, next: Number(t.attrGet?.("start") ?? 1) || 1, width: 3, loose: false });
        break;
      case "bullet_list_close":
      case "ordered_list_close":
        lists.pop();
        break;
      case "list_item_open": {
        const list = lists[lists.length - 1];
        marker = list?.ordered ? `${list.next++}. ` : "- ";
        if (list) list.width = marker.length;
        break;
      }
      case "paragraph_open":
        // markdown-it hides the paragraphs of a tight list's items; one shown makes its list loose.
        if (lists.length && !t.hidden) lists[lists.length - 1].loose = true;
        break;
      case "blockquote_open":
        quotes++;
        break;
      case "blockquote_close":
        quotes--;
        break;
      case "table_open":
        table = [];
        break;
      case "tr_open":
        row = [];
        break;
      case "tr_close":
        table?.push(row.join(" | "));
        break;
      case "table_close":
        if (table) push(table.join("\n"));
        table = null;
        break;
      case "inline": {
        const words = plainInline(t.children || [], cited);
        if (table) row.push(words.replace(/\n/g, " "));
        else push(words);
        break;
      }
      case "fence":
      case "code_block":
        push(t.content.replace(/\n$/, ""));
        break;
      case "assistant_math_block":
        // Display maths: as written, the TeX a reader can paste into anything that typesets it.
        push(String(t.content || "").trim());
        break;
      case "hr":
        push("---");
        break;
      default:
        // Opening and closing paragraphs and headings carry no words; raw HTML is left out.
        break;
    }
  }

  let out = "";
  blocks.forEach((b, i) => {
    if (i > 0) out += between(blocks[i - 1], b);
    out += b.text;
  });
  return out;
}

/** One paragraph's runs as text. */
function plainInline(children: Token[], cited: Map<string, unknown>): string {
  let out = "";
  // The address of the link being read and where its words began: the address follows the words.
  const links: { href: string; from: number }[] = [];
  // A picture was just left out: the words after it lose the space that
  // stood beside it when there is already one (or nothing) before, so no
  // line starts with a space and no two spaces are left in its place.
  // Only plain text is tidied; code keeps its spaces.
  let dropped = false;
  for (const t of children) {
    if (dropped && t.type !== "image") {
      dropped = false;
      if (t.type === "text" && (out === "" || /\s$/.test(out))) {
        const words = t.content.replace(/^[ \t]+/, "");
        // Punctuation right after the picture closes up to the words before it ("a rash." not "a rash .").
        if (/^[.,;:!?)]/.test(words)) out = out.replace(/[ \t]+$/, "");
        out += words;
        continue;
      }
    }
    switch (t.type) {
      case "text":
      case "code_inline":
        out += t.content;
        break;
      case "image":
        // Left out, words only; what follows it is tidied above.
        dropped = true;
        break;
      case "softbreak":
      case "hardbreak":
        // Drawn as a new line on the screen (the markdown library's own rule), so copied as one.
        out += "\n";
        break;
      case "html_inline":
        if (/^<br\s*\/?>$/i.test(t.content.trim())) out += "\n";
        break;
      case "assistant_cite": {
        const display = String(t.meta?.display ?? "");
        if (!display) break;
        if (!cited.has(display)) cited.set(display, t.meta?.source);
        out += `[${display}]`;
        break;
      }
      case "assistant_math":
        out += inlineMathToUnicode(String(t.content ?? "")) || String(t.meta?.raw ?? t.content ?? "");
        break;
      case "assistant_math_block":
        // Display maths written inside a paragraph: as written.
        out += String(t.meta?.raw ?? t.content ?? "");
        break;
      case "link_open":
        links.push({ href: String(t.attrGet?.("href") || ""), from: out.length });
        break;
      case "link_close": {
        const link = links.pop();
        if (!link || !/^https?:\/\//i.test(link.href)) break;
        const words = out.slice(link.from).trim();
        if (words !== link.href) out += ` (${link.href})`;
        break;
      }
      default:
        // Bold, italics and strike marks carry no words.
        break;
    }
  }
  return out;
}
