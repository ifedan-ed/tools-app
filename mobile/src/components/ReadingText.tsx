// Words a reader may select part of: the phone's own long press, the
// selection handles, and the system menu (Copy, Look Up, Translate, Share).
// the owner, 2026-12-04: he "can't copy well" in the apps.
//
// On the phones a selectable block is the app's own native text view
// (modules/rich-text: a UITextView on the iPhone, a selectable TextView on
// Android; the same module as danitex's, copied unchanged). React Native's
// Text on the iPhone is drawn like a UILabel, where `selectable` only offers
// Copy of the whole block; the Bluesky text view used before had real
// selection but no accessibility of its own, so VoiceOver lost a block's
// links and citation numbers. The native view gives both: selection in part,
// and links (a link, a citation number) that are the system's own, which
// VoiceOver and TalkBack find and open. The browser build keeps React
// Native's Text, which the browser selects.
//
// The rules for a caller:
// - The block is `<ReadingText selectable>`; every run nested in it (bold,
//   a link, a citation) is a `<ReadingText>` (or a Text) with a style and,
//   for a link, an onPress. On the phones the block reads them as its runs
//   (runsOf); they are never drawn as views of their own, so nothing else
//   (a pill, a picture) may sit inside a block: Markdown.tsx keeps a
//   paragraph holding a drawn formula as ordinary Text.
// - Only reading text is selectable: an answer's paragraphs, a reference's
//   notes, a result. Titles, labels, buttons and list rows stay plain Text,
//   so a long press on them never starts a selection by mistake.
// - The block is the unit of selection: a selection can't run from one
//   paragraph into the next (each is its own text view). Long answers have a
//   Copy for the whole text (the chat's action row, the take home).
// - Width: the native view takes its parent's width. A block here is often
//   a value in a row (a calculator's result beside its label), so a block
//   takes its words' width (the module's fitContent: a hidden copy of the
//   words in React Native's Text sizes its box), as a Text does. So does an
//   answer's paragraph: the markdown library lays a paragraph out in a
//   wrapping row. `fit={false}` is for a block known to fill a column.
// - A heading (accessibilityRole "header") is a heading to VoiceOver and
//   TalkBack: the text view's own heading trait, so a reader can move from
//   heading to heading. No other accessibility prop of a block reaches the
//   text view: its links are the system's.
//
// Text size: the view follows the phone's text size as React Native's Text
// does (allowFontScaling, on by default).
//
// Every run has a font size and a colour: the block's style is completed
// with React Native Text's size and the app's text colour where its caller
// gave none (lib/readingText.ts, blockStyle), and the module refuses a run
// with no size rather than draw it at 0, as the Bluesky view did.
import { Children, isValidElement, useCallback, useEffect, useMemo, useRef, type ReactElement, type ReactNode } from "react";
import { Platform, Text as RNText, type StyleProp, type TextProps, type TextStyle } from "react-native";

import { RichTextView, type ParagraphStyle, type TextRun } from "../../modules/rich-text";
import { blockStyle, flatStyle, readingRole, splitStyle, type StyleLike } from "@/lib/readingText";
import { colors } from "@/lib/theme";

/** What a block falls back on where its caller's style says nothing: React Native Text's size, the app's text colour. */
const BLOCK_DEFAULTS = { fontSize: 14, color: colors.text };

/** A run's style from a React Native text style: the keys the text view
 * draws. The family is the system's, or monospaced for code (the app has no
 * fonts of its own). */
export function runStyle(style: StyleProp<TextStyle>): Omit<TextRun, "text"> {
  const s = flatStyle(style as StyleLike) as TextStyle;
  const deco = String(s.textDecorationLine ?? "");
  const out: Omit<TextRun, "text"> = {};
  if (s.fontSize !== undefined) out.fontSize = s.fontSize;
  if (s.fontWeight !== undefined) out.fontWeight = s.fontWeight;
  if (s.fontStyle !== undefined) out.fontStyle = s.fontStyle;
  if (s.fontFamily && /mono|menlo|courier/i.test(s.fontFamily)) out.monospace = true;
  if (s.color !== undefined) out.color = s.color;
  if (s.backgroundColor !== undefined) out.backgroundColor = s.backgroundColor;
  if (deco.includes("underline")) out.underline = true;
  if (deco.includes("line-through")) out.strike = true;
  if (s.letterSpacing !== undefined) out.letterSpacing = s.letterSpacing;
  return out;
}

/** A block's children as its runs: strings as words in the style around
 * them, each nested <ReadingText> or <Text> adding its own style, and its
 * onPress making its words a link (the link's id is its place in
 * `presses`). Anything else in a block is a mistake in the caller and
 * throws, never a part of the paragraph quietly left out. */
export function runsOf(children: ReactNode, presses: (() => void)[], around: Omit<TextRun, "text"> = {}, link?: string): TextRun[] {
  const out: TextRun[] = [];
  Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === "boolean") return;
    if (typeof child === "string" || typeof child === "number") {
      const text = String(child);
      if (text) out.push({ ...around, text, ...(link ? { link } : {}) });
      return;
    }
    if (isValidElement(child) && (child.type === ReadingText || child.type === RNText)) {
      const props = (child as ReactElement<TextProps>).props;
      let id = link;
      if (props.onPress) {
        id = String(presses.length);
        presses.push(() => props.onPress?.(undefined as never));
      }
      out.push(...runsOf(props.children, presses, { ...around, ...runStyle(props.style) }, id));
      return;
    }
    throw new Error("ReadingText: a selectable block holds only words and nested ReadingText or Text runs");
  });
  return out;
}

/** Text that is selectable when asked; see the top of this file. `fit`
 * (default true): the block's width is its words', as a Text's is. */
export function ReadingText(props: TextProps & { fit?: boolean }) {
  const { fit = true, ...rest } = props;
  if (readingRole(Platform.OS, props.selectable) === "plain") return <RNText {...rest} />;
  return <ReadingBlock {...rest} fit={fit} />;
}

/** A ReadingText block on a phone: its children read as runs. */
function ReadingBlock({ children, style, testID, fit, accessibilityRole }: TextProps & { fit: boolean }) {
  // The press handlers change on every draw; the runs only when the words
  // or their styles do, so the native view is given a new paragraph only
  // then. The handlers are read at the moment of a press.
  const presses = useRef<(() => void)[]>([]);
  const now: (() => void)[] = [];
  // The block's own run keys (a monospaced family, an underline) go on
  // every run: the paragraph style the view takes has only size, weight,
  // slant, colour, spacing and alignment.
  const built = runsOf(children, now, runStyle(style));
  useEffect(() => { presses.current = now; });
  const runsKey = JSON.stringify(built);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by content
  const runs = useMemo(() => built, [runsKey]);
  // The same objects while the style stands, whatever new array a caller
  // writes its style in on each draw.
  const styleKey = JSON.stringify(flatStyle(style as StyleLike));
  const { text, box } = useMemo(() => {
    const parts = splitStyle(blockStyle(style as StyleLike, BLOCK_DEFAULTS));
    return { text: parts.text as ParagraphStyle, box: parts.box };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by content
  }, [styleKey]);
  const onLink = useCallback((id: string) => presses.current[Number(id)]?.(), []);
  return <RichTextView runs={runs} textStyle={text} style={box} selectable header={accessibilityRole === "header"} onLinkPress={now.length ? onLink : undefined} fitContent={fit} testID={testID} />;
}
