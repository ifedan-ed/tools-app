// An answer as plain readable text: what an answer's Copy and the take
// home's Copy put on the clipboard (the owner, 2026-12-04: Copy gives the
// words, as the Soloclef app's does). Pasted into a note or a message it
// reads as the screen does, with no Markdown marks:
//
// - headings and paragraphs as their words, a blank line between blocks;
// - bullets as "- ", numbered items from the list's own start, nested ones
//   indented, quotes as "> ";
// - a citation as the number its chip shows ("[2]"), and a "Sources" list at
//   the end naming what each number points at (as Share as text names them);
// - inline maths as readable text where it can be (lib/inlineMath.ts), else
//   the TeX as written; code as written;
// - a table as its rows, " | " between cells;
// - a link as its words, with the address after them when it differs;
// - pictures and raw HTML left out: the words only.
//
// The answer is parsed by the very parser the chips are drawn from
// (lib/citations.ts's citeAwareParser), so a "[3]" in code or a link is not a
// citation here either, and the numbers match the chips one for one.
//
// Pure: no React, no requests; a whole answer is one parse.
import { citeAwareParser, orderSourcesByCitation } from "./citations";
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

/** The answer's words, its cited sources listed at the end. `sources` as the message keeps them (ordered here as the chips are). */
export function answerPlainText(text: string, sources?: Source[] | null): string {
  const ordered = orderSourcesByCitation(text, sources || []).sources;
  const tokens = citeAwareParser(ordered).parse(text) as Token[];
  const cited = new Map<string, unknown>(); // the number shown → the source's identity, first seen first
  const body = plainBlocks(tokens, cited);
  const list = [...cited].map(([display, identity]) => {
    // A chip names its source by identity: the original number on a list ordered by citation, else its own number.
    const source = ordered.find((s) => String(s.sourceNumber ?? s.number) === String(identity));
    return source ? `[${display}] ${sourceText(source)}` : null;
  }).filter((line): line is string => line !== null);
  return list.length ? `${body}\n\n${SOURCES_HEADING}\n${list.join("\n")}` : body;
}

/** One block of output: its lines, and whether it sits in a list (list lines follow each other without a blank line). */
type Block = { text: string; inList: boolean };

/** The block tokens as text. */
function plainBlocks(tokens: Token[], cited: Map<string, unknown>): string {
  const blocks: Block[] = [];
  // Open lists, innermost last: whether numbered, and the next number.
  const lists: { ordered: boolean; next: number }[] = [];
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
    const lead = marker ?? (lists.length ? " ".repeat(2) : "");
    const quote = "> ".repeat(quotes);
    const lines = text.replace(/\s+$/, "").split("\n");
    const out = lines.map((line, i) => `${quote}${indent}${i === 0 ? lead : " ".repeat(lead.length)}${line}`);
    blocks.push({ text: out.join("\n"), inList: lists.length > 0 });
    marker = null;
  };

  for (const t of tokens) {
    switch (t.type) {
      case "bullet_list_open":
        lists.push({ ordered: false, next: 1 });
        break;
      case "ordered_list_open":
        lists.push({ ordered: true, next: Number(t.attrGet?.("start") ?? 1) || 1 });
        break;
      case "bullet_list_close":
      case "ordered_list_close":
        lists.pop();
        break;
      case "list_item_open": {
        const list = lists[lists.length - 1];
        marker = list?.ordered ? `${list.next++}. ` : "- ";
        break;
      }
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
    if (i > 0) out += b.inList && blocks[i - 1].inList ? "\n" : "\n\n";
    out += b.text;
  });
  return out;
}

/** One paragraph's runs as text. */
function plainInline(children: Token[], cited: Map<string, unknown>): string {
  let out = "";
  // The address of the link being read and where its words began: the address follows the words.
  const links: { href: string; from: number }[] = [];
  for (const t of children) {
    switch (t.type) {
      case "text":
      case "code_inline":
        out += t.content;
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
        // Bold, italics and strike marks carry no words; a picture is left out.
        break;
    }
  }
  return out;
}
