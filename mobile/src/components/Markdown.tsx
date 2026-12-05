// The assistant writes Markdown with numbered citations — "[3]" or "[1, 4]"
// pointing at the sources it was given. They become small tappable numbers,
// numbered by first appearance and ordered the same as the sources sheet —
// both computed by the website's own public/js/assistant/citations.js (see
// lib/citations.ts, which wires that module's citation rule into the
// markdown-it instance below); links to the web open in the browser.
//
// Each paragraph, heading and list item's words can be selected in part
// (ReadingText.tsx: the app's own native text view on the phones): the
// library draws every run of text with ReadingText (`textcomponent`), and
// each group of runs, the paragraph's own line box, is a selectable block
// (the `textgroup` rule), its links and citation numbers runs of it, which
// VoiceOver and TalkBack find as links. Tables, code, pictures and drawn
// formulas are drawn as they were.
import { useMemo, useState } from "react";
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import MarkdownView from "@ronradtke/react-native-markdown-display";

import { citeAwareParser, safeImageUrl } from "@/lib/citations";
import { inlineMathToUnicode } from "@/lib/inlineMath";
import { holdsView, inHeading, inheritedTextStyle } from "@/lib/readingText";
import { cellAlign, cellPlainText, cellRuns, estimateColumnWidths, tableRows, type CellRun, type MDNode } from "@/lib/markdownTable";
import { colors } from "@/lib/theme";
import type { Source } from "@/lib/types";
import { CodeBlock } from "./chat/CodeBlock";
import { FadeIn } from "./chat/FadeIn";
import { RichBlock } from "./chat/RichBlock";
import { richKind } from "./chat/richHtml";
import { ReadingText } from "./ReadingText";

/** "default": as it always was (Scribe's notes and saved encounters).
 * "chat": the chat's look — plain answer text, grey citation pills, light
 * tables that scroll sideways with a hint, code blocks with a Copy bar. */
export type MarkdownVariant = "default" | "chat";

export function Markdown({ children, sources, size = 16, onCite, onImage, variant = "default", streaming, citedBefore }: {
  children?: string | null; sources?: Source[] | null; size?: number; onCite?: (n: string) => void; variant?: MarkdownVariant;
  /** A block of a longer answer drawn on its own (chat/StreamingMarkdown):
   * the sources the answer cited above it, in order, so its chips number on
   * from them as the whole answer does (lib/citations.ts's citedBeforeEach). */
  citedBefore?: readonly number[];
  /** The growing block of an answer being written (chat/StreamingMarkdown):
   * its table keeps its rows from one drawing to the next, and with "fade"
   * a row new on the screen fades in. The library gives every part a new
   * key on every drawing, which would put the whole table up again each
   * time; here the text's root and its tables keep theirs. */
  streaming?: "fade" | "still";
  /** A tap on a picture in the text (the chat opens it in its viewer); without it a picture is not a button. */
  onImage?: (image: { uri: string; label?: string }) => void;
}) {
  const chat = variant === "chat";
  const styles = useMemo(() => (chat ? chatStyles() : markdownStyles(size)), [size, chat]);
  // One markdown-it instance with the website's citation rule installed
  // (lib/citations.ts); only the env — this message's sources, and what was
  // cited above this text — changes between renders, so re-made whenever
  // either does (the order compared by value: a new array with the same
  // numbers is the same numbering).
  const citedKey = citedBefore ? citedBefore.join(",") : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const markdownit = useMemo(() => citeAwareParser(sources, citedBefore), [sources, citedKey]);
  return (
    <MarkdownView
      style={styles}
      markdownit={markdownit}
      // Every run the library draws itself (plain text, bold, italics, inline code, line breaks).
      textcomponent={ReadingText}
      onLinkPress={(url: string) => {
        if (/^https?:\/\//i.test(url)) Linking.openURL(url).catch(() => {});
        return false;
      }}
      rules={{
        // The text's root keeps one key while it streams, so its children
        // keyed by place (a table, above) are kept from drawing to drawing.
        ...(streaming ? {
          body: (_node: any, children: any, _parent: any, st: any) => <View key="stream-body" style={st._VIEW_SAFE_body}>{children}</View>,
        } : {}),
        // A paragraph's (or heading's, or list item's) words: one selectable
        // block. It takes its words' width (ReadingText's fit, the default):
        // the library lays a paragraph's parts out in a wrapping row, where a
        // view with no width of its own would be nothing (the first walk on
        // the iPhone drew an answer as blank space). One with display maths drawn in its
        // line stays plain Text: a text view's runs are words, never views
        // (lib/readingText.ts, holdsView). A picture is already a block of
        // its own beside the words, drawn as before.
        // The block carries the text style its words inherit (the body's,
        // a heading's): the library draws a line break with no inherited
        // style, so a run with no size of its own takes its block's
        // (lib/readingText.ts, inheritedTextStyle).
        // A heading's words have the header role (lib/readingText.ts,
        // inHeading): React Native Text's, or on a phone the text view's own
        // heading trait (the library's heading View has no role at all).
        textgroup: (node: any, children: any, parent: any, st: any) => {
          const style = [inheritedTextStyle(parent, st), st.textgroup];
          const role = inHeading(parent) ? "header" : undefined;
          return holdsView(node)
            ? <Text key={node.key} style={style} accessibilityRole={role}>{children}</Text>
            : <ReadingText key={node.key} style={style} selectable accessibilityRole={role}>{children}</ReadingText>;
        },
        link: (node: any, children: any) => {
          const href = String(node.attributes?.href || "");
          return (
            <ReadingText key={node.key} style={styles.link} onPress={() => { if (/^https?:\/\//i.test(href)) Linking.openURL(href).catch(() => {}); }} accessibilityRole="link">
              {children}
            </ReadingText>
          );
        },
        // citations.js's citationRule pushes one `assistant_cite` token per
        // cited number, carrying exactly what renderCitation on the website
        // reads: `source` (the identity a tap must resolve) and `display`
        // (the number first-appearance numbering gave it) — see
        // lib/citations.ts and lib/markdownTable.ts's same case.
        assistant_cite: (node: any, _children: any, parent: any) => {
          const meta = node.sourceMeta || {};
          const identity = String(meta.source ?? "");
          const display = String(meta.display ?? "");
          if (chat) {
            // In a selectable paragraph on a phone the number is a run of the
            // paragraph's own text (a view can't sit among a text view's
            // runs); elsewhere (the browser, a paragraph holding a drawn
            // formula) the pill.
            const group = (parent as any[]).find((p) => p?.type === "textgroup");
            const inBlock = Platform.OS !== "web" && !!group && !holdsView(group);
            return inBlock ? citeRun(node.key, display, () => onCite?.(identity))
              : <CitePill key={node.key} display={display} onPress={() => onCite?.(identity)} />;
          }
          return (
            <ReadingText key={node.key} style={cite.chip} onPress={() => onCite?.(identity)} accessibilityRole="link" accessibilityLabel={`Source ${display}`}>
              {` ${display} `}
            </ReadingText>
          );
        },
        // Math (citations.js's assistant_math/assistant_math_block): no
        // KaTeX on the app, so — exactly the website's own no-KaTeX fallback
        // (citations.js's renderMath) — shown exactly as written rather than
        // dropped; `sourceMeta.raw` is the original "$x$"/"\(x\)" text.
        // In the chat, inline math becomes Unicode where it can (lib/inlineMath.ts),
        // or the TeX as written in a code span; display math is drawn by KaTeX.
        assistant_math: (node: any) => {
          const raw = String(node.sourceMeta?.raw ?? node.content ?? "");
          if (!chat) return <ReadingText key={node.key}>{raw}</ReadingText>;
          const text = inlineMathToUnicode(String(node.content ?? ""));
          return text ? <ReadingText key={node.key}>{text}</ReadingText> : <ReadingText key={node.key} style={styles.code_inline}>{raw}</ReadingText>;
        },
        assistant_math_block: (node: any) => {
          const raw = String(node.sourceMeta?.raw ?? node.content ?? "");
          if (!chat) return <ReadingText key={node.key}>{raw}</ReadingText>;
          return <RichBlock key={node.key} kind="math" source={String(node.content ?? "")} language="tex" />;
        },
        // citations.js's own image renderer override (installCitations):
        // an allowed image (safeImageUrl's data:image/* and same-origin
        // allowlist) renders; anything else falls back to its raw alt text,
        // `node.content`, with no citation search of it — the library's own
        // default `image` rule renders from any http(s) URL, which the
        // website never does.
        image: (node: any) => {
          const src = node.attributes?.src;
          if (!safeImageUrl(src)) return <ReadingText key={node.key}>{node.content || "Image"}</ReadingText>;
          // node.attributes.alt is markdown-it's own placeholder (always ''
          // — it's only ever filled in by the html renderer's default image
          // rule, which this app never calls); node.content is the raw alt
          // text the model wrote, which is what's wanted here anyway.
          const label = node.content || undefined;
          const picture = <Image key={node.key} source={{ uri: src }} style={images.inline} contentFit="contain" accessibilityLabel={label} />;
          // A picture in an answer opens large like a figure does; before,
          // it could not be opened at all, so its small print was unreadable.
          if (!onImage) return picture;
          return (
            <Pressable key={node.key} onPress={() => onImage({ uri: src, label })} style={images.press} accessibilityRole="imagebutton" accessibilityLabel={label || "Picture"}>
              {picture}
            </Pressable>
          );
        },
        // The website's own fix (citations.js:362-366): one horizontal-scroll
        // wrapper per table, natural column widths. The default table/tr/th/td
        // rules can't get there through the `style` prop (it only overrides
        // style keys, never removes the library's flex:1 columns — see
        // lib/markdownTable.ts), so this replaces them outright, walking the
        // raw AST itself rather than the already-rendered, already-broken
        // children the library would otherwise hand this function.
        // The chat's code blocks: a header bar with the language and Copy.
        ...(chat ? {
          fence: (node: any) => {
            const language = typeof node.sourceInfo === "string" ? node.sourceInfo.trim().split(/\s+/)[0] || "" : "";
            const code = String(node.content || "").replace(/\n$/, "");
            // Mermaid and Chart.js blocks are drawn (RichBlock); any other is code.
            const kind = richKind(language);
            if (kind) return <RichBlock key={node.key} kind={kind} source={code} language={language} />;
            return <CodeBlock key={node.key} code={code} language={language} />;
          },
          code_block: (node: any) => <CodeBlock key={node.key} code={String(node.content || "").replace(/\n$/, "")} language="" />,
        } : {}),
        table: (node: any) => {
          const { header, body } = tableRows(node as MDNode);
          const grid = [header, ...body].map((row) => row.map(cellPlainText));
          const widths = estimateColumnWidths(grid);
          const aligns = header.map(cellAlign);
          if (chat) {
            return <ChatTable key={streaming ? `stream-table-${node.index}` : node.key} header={header} body={body} widths={widths} aligns={aligns}
              onCite={onCite} fadeRows={streaming === "fade"} />;
          }
          return (
            <ScrollView key={node.key} horizontal showsHorizontalScrollIndicator={false} style={table.scroll}>
              <View style={table.table}>
                <View style={[table.row, table.headRow]}>
                  {header.map((cell, i) => (
                    <TableCell key={i} node={cell} width={widths[i]} align={aligns[i]} header onCite={onCite} />
                  ))}
                </View>
                {body.map((row, r) => (
                  <View key={r} style={[table.row, r === body.length - 1 && table.lastRow]}>
                    {row.map((cell, i) => (
                      <TableCell key={i} node={cell} width={widths[i]} align={aligns[i]} onCite={onCite} />
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          );
        },
        // Each one's own content is built straight from `table` above; the
        // library would otherwise still render its own (flex:1, equal-width)
        // version of all of these, unused — this just skips that work.
        thead: () => null,
        tbody: () => null,
        tr: () => null,
        th: () => null,
        td: () => null,
      }}
    >
      {children || ""}
    </MarkdownView>
  );
}

function TableCell({ node, width, align, header, onCite, chat, first }: {
  node: MDNode; width: number; align: "left" | "center" | "right"; header?: boolean; onCite?: (n: string) => void; chat?: boolean; first?: boolean;
}) {
  const runs = cellRuns(node);
  // An image run (lib/markdownTable.ts's cellRuns, the "image" case) can't
  // sit inside the cell's shared Text below — a <Text> can only host text
  // and other Text — so it renders as its own child of the cell instead, one
  // per allowed image; a disallowed image stays a plain-text run and reads
  // with the rest.
  const imageRuns = runs.filter((r) => r.image);
  // A chat cell that holds nothing but citations (a "Source" column) lays
  // its pills out as a row of views, not inside a Text. iOS places a view
  // inside text by the line's baseline and clips it to the Text's box; a
  // Text with no words in it has a short line, so the pill's top half was
  // cut off. A row of views has no baseline to fall short of.
  const textRuns = runs.filter((r) => !r.image);
  if (chat && textRuns.length > 0 && textRuns.every((r) => r.cite || !r.text.trim())) {
    const justify = align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start";
    return (
      <View style={[chatTable.cell, first && { paddingLeft: 0 }, { width }]}>
        <View style={[chatTable.citeRow, { justifyContent: justify }]}>
          {textRuns.filter((r) => r.cite).map((run, i) => (
            <CitePill key={i} display={run.cite!.display} onPress={() => onCite?.(run.cite!.identity)} inTable />
          ))}
        </View>
      </View>
    );
  }
  return (
    <View style={[chat ? chatTable.cell : table.cell, chat && first && { paddingLeft: 0 }, { width }]}>
      <Text style={[chat ? (header ? chatTable.headText : chatTable.cellText) : header ? table.headText : table.cellText, { textAlign: align }]}>
        {runs.map((run: CellRun, i: number) =>
          run.image ? null : run.cite ? (
            chat ? <CitePill key={i} display={run.cite.display} onPress={() => onCite?.(run.cite!.identity)} inTable /> : (
              <Text key={i} style={cite.chip} onPress={() => onCite?.(run.cite!.identity)} accessibilityRole="link" accessibilityLabel={`Source ${run.cite!.display}`}>
                {` ${run.text} `}
              </Text>
            )
          ) : (
            <Text key={i} style={[run.bold && table.bold, run.italic && table.italic, run.code && table.code, run.strike && table.strike]}>
              {run.text}
            </Text>
          ),
        )}
      </Text>
      {imageRuns.map((run, i) => (
        <Image key={`img-${i}`} source={{ uri: run.image!.uri }} style={table.cellImage} contentFit="contain" accessibilityLabel={run.image!.alt || undefined} />
      ))}
    </View>
  );
}

const cite = StyleSheet.create({
  chip: { color: colors.primary, backgroundColor: colors.primarySoft, fontSize: 12.5, fontWeight: "700", borderRadius: 6 },
});

/** A citation in a selectable paragraph on a phone: a run of the
 * paragraph's own text, its words "Source 3" to a screen reader as a link.
 * Returned as the ReadingText element itself, not a component of its own:
 * the paragraph reads its children as runs (ReadingText.tsx, runsOf).
 * No-break spaces keep the number's grey fill round it. */
function citeRun(key: string, display: string, onPress: () => void) {
  return (
    <ReadingText key={key} style={chatCite.run} onPress={onPress} accessibilityRole="link" accessibilityLabel={`Source ${display}`}>
      {`\u00a0${display}\u00a0`}
    </ReadingText>
  );
}

/** A citation in the chat elsewhere: a small grey pill, raised like a
 * superscript. A real pill (an inline view) on a phone; in the browser
 * build a styled run of text, since a view inside text breaks the line
 * there. A tap opens the Sources sheet at that source. */
/* `inTable`: the pill inside a table cell. The cell's 14.5/20 line is too
 * short for the prose pill raised 3 above the baseline (iOS clipped its
 * top), so in a table the pill is 16 high, sits on the baseline, and the
 * cell's line is 22 (chatTable.cellText). */
export function CitePill({ display, onPress, inTable }: { display: string; onPress: () => void; inTable?: boolean }) {
  const label = `Source ${display}`;
  if (Platform.OS === "web") {
    return (
      <Text style={chatCite.web} onPress={onPress} accessibilityRole="link" accessibilityLabel={label} maxFontSizeMultiplier={1.3}>
        {`\u2009${display}\u2009`}
      </Text>
    );
  }
  return (
    <Pressable onPress={onPress} hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }} accessibilityRole="link" accessibilityLabel={label}
      style={({ pressed }) => [chatCite.pill, inTable && chatCite.tablePill, pressed && { backgroundColor: colors.primary }]}>
      {({ pressed }) => <Text style={[chatCite.text, pressed && { color: "#fff" }]} maxFontSizeMultiplier={1.3}>{display}</Text>}
    </Pressable>
  );
}

const chatCite = StyleSheet.create({
  pill: { minWidth: 18, minHeight: 18, paddingHorizontal: 5, borderRadius: 9, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", marginLeft: 3, transform: [{ translateY: -3 }] },
  tablePill: { minHeight: 16, minWidth: 16, borderRadius: 8, transform: [] },
  text: { color: colors.secondary, fontSize: 11.5, fontWeight: "600", lineHeight: 14 },
  run: { color: colors.secondary, backgroundColor: colors.fill, fontSize: 11.5, fontWeight: "600" },
  web: { color: colors.secondary, backgroundColor: colors.fill, fontSize: 11.5, fontWeight: "600", borderRadius: 9, paddingHorizontal: 4, marginLeft: 3, position: "relative", top: -3, lineHeight: 18 },
});

/** A table in the chat: light rules, natural column widths, sideways
 * scrolling inside the column, and "Swipe table →" under one that is wider
 * than the column. */
function ChatTable({ header, body, widths, aligns, onCite, fadeRows = false }: {
  header: MDNode[]; body: MDNode[][]; widths: number[]; aligns: ("left" | "center" | "right")[]; onCite?: (n: string) => void;
  /** An answer being written: each row fades in when it first appears (rows are keyed by place, so a row fades once). */
  fadeRows?: boolean;
}) {
  const [room, setRoom] = useState(0);
  const total = widths.reduce((a, b) => a + b, 0);
  return (
    <View style={chatTable.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
        <View>
          <View style={[chatTable.row, chatTable.headRow]}>
            {header.map((cell, i) => <TableCell key={i} node={cell} width={widths[i]} align={aligns[i]} header onCite={onCite} chat first={i === 0} />)}
          </View>
          {body.map((row, r) => (
            <FadeIn key={r} fade={fadeRows} style={chatTable.row}>
              {row.map((cell, i) => <TableCell key={i} node={cell} width={widths[i]} align={aligns[i]} onCite={onCite} chat first={i === 0} />)}
            </FadeIn>
          ))}
        </View>
      </ScrollView>
      {room > 0 && total > room + 1 ? <Text style={chatTable.hint}>Swipe table →</Text> : null}
    </View>
  );
}

const chatTable = StyleSheet.create({
  wrap: { marginTop: 4, marginBottom: 14 },
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.hairline },
  headRow: { borderBottomColor: "#d1d5db" },
  cell: { paddingVertical: 8, paddingHorizontal: 10 },
  cellText: { color: colors.text, fontSize: 14.5, lineHeight: 22 },
  headText: { color: colors.ink, fontSize: 14.5, lineHeight: 22, fontWeight: "600" },
  citeRow: { flexDirection: "row", flexWrap: "wrap", rowGap: 4, paddingTop: 3 },
  hint: { color: colors.muted, fontSize: 12, marginTop: 6 },
});

// An allowed image in ordinary prose (the `image` rule above); a table
// cell's own image run sizes separately, as table.cellImage below.
const images = StyleSheet.create({
  // The paragraph lays its children out in a row, where a button would
  // shrink to its content and the picture's 100% width would come to nothing.
  press: { width: "100%" },
  inline: { width: "100%", aspectRatio: 1.5, borderRadius: 8, marginVertical: 6 },
});

// Font size fixed rather than scaled off the prose `size` prop, matching the
// website's own table (assistant.css: 12px against its larger prose body).
const table = StyleSheet.create({
  scroll: { marginVertical: 8 },
  table: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, overflow: "hidden" },
  row: { flexDirection: "row", borderBottomWidth: 1, borderColor: colors.border },
  headRow: { backgroundColor: colors.bg },
  lastRow: { borderBottomWidth: 0 },
  cell: { padding: 7 },
  cellImage: { width: 80, height: 60, borderRadius: 6, marginTop: 4 },
  cellText: { color: colors.text, fontSize: 12 },
  headText: { color: colors.text, fontSize: 12, fontWeight: "700" },
  bold: { fontWeight: "700" },
  italic: { fontStyle: "italic" },
  code: { fontFamily: "monospace", backgroundColor: "#f3f4f6" },
  strike: { textDecorationLine: "line-through" },
});

// The chat's answer text: 16/26, headings 20/18/16 at 600, paragraphs 12
// apart, bullets indented 20, a plain grey bar for a quote.
function chatStyles() {
  return StyleSheet.create({
    body: { color: colors.text, fontSize: 16, lineHeight: 26 },
    paragraph: { marginTop: 0, marginBottom: 12 },
    heading1: { fontSize: 20, lineHeight: 26, fontWeight: "600", color: colors.ink, marginTop: 16, marginBottom: 6 },
    heading2: { fontSize: 18, lineHeight: 24, fontWeight: "600", color: colors.ink, marginTop: 16, marginBottom: 6 },
    heading3: { fontSize: 16, lineHeight: 24, fontWeight: "600", color: colors.ink, marginTop: 14, marginBottom: 4 },
    heading4: { fontSize: 16, lineHeight: 24, fontWeight: "600", color: colors.ink, marginTop: 14, marginBottom: 4 },
    strong: { fontWeight: "600", color: colors.ink },
    em: { fontStyle: "italic" },
    link: { color: colors.primary, textDecorationLine: "none" },
    bullet_list: { marginBottom: 12 },
    ordered_list: { marginBottom: 12 },
    list_item: { marginBottom: 6 },
    bullet_list_icon: { marginLeft: 4, marginRight: 10, color: colors.text },
    ordered_list_icon: { marginLeft: 0, marginRight: 8, color: colors.text },
    blockquote: { backgroundColor: "transparent", borderLeftColor: colors.hairline, borderLeftWidth: 3, paddingLeft: 12, marginVertical: 6 },
    code_inline: { backgroundColor: colors.fill, borderRadius: 4, paddingHorizontal: 4, fontSize: 14.5, fontFamily: Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" }) },
    hr: { backgroundColor: colors.hairline, height: 1, marginVertical: 14 },
  });
}

function markdownStyles(size: number) {
  return StyleSheet.create({
    body: { color: colors.text, fontSize: size, lineHeight: size * 1.55 },
    paragraph: { marginTop: 0, marginBottom: 10 },
    heading1: { fontSize: size + 7, fontWeight: "800", color: colors.text, marginTop: 8, marginBottom: 8, lineHeight: (size + 7) * 1.25 },
    heading2: { fontSize: size + 4, fontWeight: "800", color: colors.text, marginTop: 14, marginBottom: 6, lineHeight: (size + 4) * 1.3 },
    heading3: { fontSize: size + 1.5, fontWeight: "700", color: colors.text, marginTop: 12, marginBottom: 4 },
    heading4: { fontSize: size, fontWeight: "700", color: colors.text, marginTop: 10, marginBottom: 4 },
    strong: { fontWeight: "700" },
    em: { fontStyle: "italic" },
    link: { color: colors.primary, textDecorationLine: "none", fontWeight: "600" },
    bullet_list: { marginBottom: 8 },
    ordered_list: { marginBottom: 8 },
    list_item: { marginBottom: 3 },
    blockquote: { backgroundColor: colors.quoteBg, borderLeftColor: colors.quoteBd, borderLeftWidth: 4, paddingHorizontal: 12, paddingVertical: 6, marginVertical: 8, borderRadius: 6 },
    code_inline: { backgroundColor: "#f3f4f6", borderRadius: 4, paddingHorizontal: 4, fontSize: size - 2 },
    fence: { backgroundColor: "#f3f4f6", borderRadius: 8, padding: 10, fontSize: size - 2.5, borderWidth: 0 },
    hr: { backgroundColor: colors.border, height: 1, marginVertical: 12 },
  });
}
