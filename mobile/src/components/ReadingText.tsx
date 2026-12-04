// Words a reader may select part of: the phone's own long press, the
// selection handles, and the system menu (Copy, Look Up, Translate, Share).
// the owner, 2026-12-04: he "can't copy well" in the apps.
//
// On the iPhone, React Native's Text is drawn like a UILabel: `selectable`
// there only offers Copy of the whole block on a long press, with no handles,
// so part of an answer could never be chosen. A selectable block on the
// iPhone is a UITextView instead (@bsky.app/react-native-uitextview, the
// Bluesky app's text view for the same problem, as the Soloclef app uses it).
// It keeps React Native's layout, nested styled runs and taps on nested runs
// (links, citation numbers), and adds real selection. A view placed in the
// line (a pill, a picture, a drawn formula) is drawn but can't be tapped
// there, since the text view lies over it: so a citation inside a block is a
// run of words (Markdown.tsx's CitePill, useInReadingBlock), and a paragraph
// holding a picture or a formula stays ordinary Text (Markdown.tsx).
//
// Android and the browser build keep React Native's Text: a selectable
// TextView on Android already has handles and partial selection, and the
// browser selects text natively.
//
// The rules for a caller:
// - The block is `<ReadingText selectable>`; every run nested in it (bold,
//   a link) is a `<ReadingText>` too. A react-native Text nested inside would
//   become a box in the line, which can't be selected and doesn't wrap with
//   the words.
// - Only reading text is selectable: an answer's paragraphs, a reference's
//   notes, a result. Titles, labels, buttons and list rows stay plain Text,
//   so a long press on them never starts a selection by mistake.
// - The block is the unit of selection: a selection can't run from one
//   paragraph into the next (each is its own text view). Long answers have a
//   Copy for the whole text (the chat's action row, the take home).
//
// Text size: the UITextView follows the phone's text size as React Native's
// Text does (allowFontScaling, on by default); this app sets no cap on
// reading text, so nothing more is needed here.
//
// Every run needs a font size and a colour: a run takes its block's style
// and then its own, and the native default under both is size 0, which
// draws nothing (lib/readingText.ts, blockStyle). So a block always carries
// a size and a colour, React Native Text's own size where its caller gave
// none, and Markdown.tsx gives each paragraph's block the answer's size,
// line height and colour (inheritedTextStyle).
//
// VoiceOver: the text view has no accessibility of its own, so a link or a
// citation inside it would read as plain words that can't be activated.
// While a screen reader is on, every block is React Native's Text as before
// (lib/screenReader.ts): links keep their role, citations are pills again
// with their "Source n" label, and VoiceOver's own text selection still
// works. The switch happens live when VoiceOver is turned on or off.
import { UITextView } from "@bsky.app/react-native-uitextview";
import { createContext, useContext, useMemo } from "react";
import { Platform, Text as RNText, type TextProps } from "react-native";

import { blockStyle, readingRole } from "@/lib/readingText";
import { useScreenReader } from "@/lib/screenReader";
import { colors } from "@/lib/theme";

/** True inside a selectable block's text view on the iPhone. */
const InBlock = createContext(false);

/** Whether this is drawn inside a selectable block on the iPhone, where a view in the line can't be tapped. */
export function useInReadingBlock(): boolean {
  return useContext(InBlock);
}

/** What a block falls back on where its caller's style says nothing: React Native Text's size, the app's text colour. */
const BLOCK_DEFAULTS = { fontSize: 14, color: colors.text };

export function ReadingText(props: TextProps) {
  const role = readingRole(Platform.OS, useContext(InBlock), props.selectable, useScreenReader());
  // Worked out only for a block, and again only when its style changes.
  const style = useMemo(() => (role === "block" ? blockStyle(props.style as never, BLOCK_DEFAULTS) : null), [role, props.style]);
  if (role === "plain") return <RNText {...props} />;
  // A run is one of the block's own runs: it takes the block's styles and adds its own.
  if (role === "run") return <UITextView {...props} />;
  return (
    <InBlock.Provider value>
      <UITextView uiTextView {...props} style={style!} />
    </InBlock.Provider>
  );
}
