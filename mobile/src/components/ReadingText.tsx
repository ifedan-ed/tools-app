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
import { UITextView } from "@bsky.app/react-native-uitextview";
import { createContext, useContext } from "react";
import { Platform, Text as RNText, type TextProps } from "react-native";

import { readingRole } from "@/lib/readingText";

/** True inside a selectable block's text view on the iPhone. */
const InBlock = createContext(false);

/** Whether this is drawn inside a selectable block on the iPhone, where a view in the line can't be tapped. */
export function useInReadingBlock(): boolean {
  return useContext(InBlock);
}

export function ReadingText(props: TextProps) {
  const role = readingRole(Platform.OS, useContext(InBlock), props.selectable);
  if (role === "plain") return <RNText {...props} />;
  // A run is one of the block's own runs: it takes the block's styles and adds its own.
  if (role === "run") return <UITextView {...props} />;
  return (
    <InBlock.Provider value>
      <UITextView uiTextView {...props} />
    </InBlock.Provider>
  );
}
