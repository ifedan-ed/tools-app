// What a rich text view is given: a paragraph as a list of runs, each run
// either words in one style or a small picture (a formula) that sits in the
// line like a word. The types here are the module's public shape; the
// native side never sees them as written but as NativeRun (nativeRuns.ts),
// every field resolved, so Swift and Kotlin never have to guess a default.
import type { ColorValue, StyleProp, TextStyle, ViewStyle } from "react-native";

/** Words in one style. Every field but `text` is optional: a run takes its
 * paragraph's style (RichTextProps.textStyle) for anything it leaves out. */
export type TextRun = {
  text: string;
  fontSize?: number;
  /** "bold" or "100" to "900", as React Native's Text. */
  fontWeight?: TextStyle["fontWeight"];
  fontStyle?: "normal" | "italic";
  /** Monospaced (inline code). The only family the view chooses between:
   * everything else is the phone's own system font, as React Native's
   * Text draws it when no family is given. */
  monospace?: boolean;
  color?: ColorValue;
  backgroundColor?: ColorValue;
  underline?: boolean;
  strike?: boolean;
  /** Extra space between letters, in points. */
  letterSpacing?: number;
  /** Makes the run pressable: the id onLinkPress is called with. A
   * citation ("[3]") is a link like any other. On the iPhone a link whose
   * id is a full address (https://…) is that address to the system (its
   * own link handling and VoiceOver see it); any other id is carried under
   * a private scheme. */
  link?: string;
};

/** A drawing made by svgPicture: its own coordinates and the drawing ops
 * (svgPicture.ts says what they are). */
export type Drawing = {
  /** The drawing's width and height in its own units. */
  width: number;
  height: number;
  ops: string;
};

/** A picture in the line, e.g. a formula. */
export type PictureRun = {
  picture: {
    /** Names this drawing for the native caches: the same id must always
     * mean the same drawing (a formula's TeX does). */
    id: string;
    drawing: Drawing;
    /** Its size on the screen, in points, before the phone's text size
     * setting (the view scales it with the words). */
    width: number;
    height: number;
    /** How far it reaches below the words' baseline, in points (a
     * fraction's denominator); 0 for a picture that sits on the line. */
    descent: number;
  };
  /** What Copy puts on the clipboard in its place ("x²"). */
  copyText: string;
  /** What VoiceOver says for it ("x squared" or "x²"). TalkBack reads
   * `copyText`, the characters the picture is drawn over. */
  spokenText: string;
  /** Its ink, where its drawing says "the current colour" (MathJax's
   * currentColor). Default: the paragraph's colour. */
  color?: ColorValue;
  link?: string;
};

export type RichRun = TextRun | PictureRun;

export function isPicture(r: RichRun): r is PictureRun {
  return (r as PictureRun).picture !== undefined;
}

/** The paragraph's style: the text keys React Native's Text takes. A font
 * size is required, so no run is ever drawn at a size nobody chose (the
 * view this replaces drew a run with no size at 0, invisibly). */
export type ParagraphStyle = Pick<TextStyle,
  "color" | "fontWeight" | "fontStyle" | "lineHeight" | "letterSpacing" | "textAlign"> & { fontSize: number };

export type RichTextProps = {
  runs: readonly RichRun[];
  textStyle: ParagraphStyle;
  /** The phone's long press, handles and menu (Copy, Share). Default off. */
  selectable?: boolean;
  /** A heading: the text view says so to VoiceOver and TalkBack (their
   * heading trait), so a reader can move from heading to heading. */
  header?: boolean;
  /** A run with `link` was tapped (or opened by VoiceOver or TalkBack). */
  onLinkPress?: (id: string) => void;
  /** Scale the words and pictures with the phone's text size setting, as
   * React Native's Text does by default. */
  allowFontScaling?: boolean;
  /** Take the width the words need (a chat bubble, a code block that
   * scrolls sideways) rather than the parent's (a paragraph in a column,
   * the default). RichTextView.tsx says how. */
  fitContent?: boolean;
  /** The view's box: margins, padding, a background. Its height is the
   * text's own and is not set here. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/** One run as the native view takes it: every field set, sizes already
 * scaled, colours as 32-bit ARGB numbers. Built by nativeRuns. */
export type NativeRun = {
  /** 0: words; 1: a picture. */
  kind: 0 | 1;
  /** The words, or the picture's copy text. */
  text: string;
  /** A picture's spoken text (VoiceOver on the iPhone; TalkBack reads the
   * copy text, the characters under the picture); "" for words. */
  spoken: string;
  size: number;
  weight: number;
  italic: boolean;
  mono: boolean;
  color: number;
  /** 0 (fully transparent) for none. */
  background: number;
  underline: boolean;
  strike: boolean;
  letterSpacing: number;
  /** "" for none. */
  link: string;
  // A picture's own fields; 0 and "" for words.
  pictureId: string;
  ops: string;
  viewWidth: number;
  viewHeight: number;
  width: number;
  height: number;
  descent: number;
};

/** The paragraph as a whole, as the native view takes it. */
export type NativeParagraph = {
  runs: NativeRun[];
  /** The least height of a line, in points (scaled); a line with a taller
   * picture grows to hold it. */
  lineHeight: number;
  /** 0 left (the default, as Text's "auto" in a left-to-right app),
   * 1 centre, 2 right, 3 justified. */
  align: 0 | 1 | 2 | 3;
};
