// The paragraph view itself (ios/RichTextView.swift, android/…/RichTextView.kt):
// rich text with pictures in its lines, selectable as one piece of text,
// copied as text, read by VoiceOver and TalkBack with its links.
//
// Height: the native view works out its own height for the width React
// Native gives it and sets it on its layout node (Expo's setStyleSize, a
// synchronous update on the UI thread before the frame is drawn), so it
// never shows at a wrong height first.
//
// Width: the native view has no width of its own (Expo's views cannot
// measure themselves for Yoga); it takes its parent's, as a paragraph in a
// column does. In a box that shrinks to its content (a chat bubble, a
// sideways-scrolling code block) pass `fitContent`: a copy of the words in
// React Native's own Text, drawn nowhere and hidden from screen readers,
// gives the box the words' width, and the native view fills it.
//
// Accessibility is the native view's own (VoiceOver: the paragraph and one
// element per link; TalkBack: the text and a node per link), so nothing
// here sets an accessibility prop: on Android React Native would put it on
// the outer view as a content description, and TalkBack would read that in
// place of the text and its links.
import { memo, useCallback, useMemo, type ReactNode } from "react";
import { Platform, StyleSheet, Text, useWindowDimensions, View, type NativeSyntheticEvent, type TextStyle } from "react-native";

import { NativeRichText } from "./native";
import { nativeParagraph } from "./nativeRuns";
import { isPicture, type ParagraphStyle, type RichRun, type RichTextProps } from "./types";

function RichTextViewInner({ runs, textStyle, selectable = false, header = false, onLinkPress, allowFontScaling = true, fitContent = false, style, testID }: RichTextProps) {
  const { fontScale } = useWindowDimensions();
  const scale = allowFontScaling ? fontScale : 1;
  // Resolved once per change of runs, style or text size: a long lesson
  // redraws a paragraph only when that paragraph changes.
  const paragraph = useMemo(() => nativeParagraph(runs, textStyle, scale), [runs, textStyle, scale]);
  const press = useCallback((e: NativeSyntheticEvent<{ id: string }>) => onLinkPress?.(e.nativeEvent.id), [onLinkPress]);
  const native = (
    <NativeRichText paragraph={paragraph} selectable={selectable} header={header} onLinkPress={onLinkPress ? press : undefined}
      style={fitContent ? undefined : style} testID={testID} />
  );
  if (!fitContent) return native;
  return (
    <View style={style}>
      <Ghost runs={runs} textStyle={textStyle} allowFontScaling={allowFontScaling} scale={scale} />
      {native}
    </View>
  );
}

/** The words in React Native's Text, no height, invisible and hidden from
 * screen readers and touches: only its width counts, as the width the box
 * needs (each line as wide as the words on it, at most the box's room).
 * One point more than the words, so the native view, laying out the same
 * words at that width, never wraps a last word the Text kept on its line. */
const Ghost = memo(function Ghost({ runs, textStyle, allowFontScaling, scale }: { runs: readonly RichRun[]; textStyle: ParagraphStyle; allowFontScaling: boolean; scale: number }) {
  const pieces: ReactNode[] = runs.map((r, i) => {
    // A picture's room in the line; inline views are not scaled by Text.
    if (isPicture(r)) return <View key={i} style={{ width: r.picture.width * scale, height: 1 }} />;
    const s: TextStyle = {
      fontSize: r.fontSize, fontWeight: r.fontWeight, fontStyle: r.fontStyle, letterSpacing: r.letterSpacing,
      ...(r.monospace ? { fontFamily: MONO } : {}),
    };
    return <Text key={i} style={s}>{r.text}</Text>;
  });
  return (
    <View style={ghost.box} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden pointerEvents="none">
      <Text style={[textStyle, ghost.text]} allowFontScaling={allowFontScaling}>
        {pieces}
      </Text>
    </View>
  );
});

/** The monospaced family the native views use for code (Menlo on the
 * iPhone, the system's monospace on Android). */
const MONO = Platform.OS === "ios" ? "Menlo" : "monospace";

// The words in a box of no height, so they take no room down the page. Not
// a height on the Text itself: Yoga then measures the Text with no room for
// a line, and its width came out near nothing (the iPhone and Android chat's
// question bubble drew empty, EAS run 01a242e0, 2026-12-04). The box's
// overflow is "scroll" for Yoga's sake: a column box of fixed height measures
// a child's height "at most" that height unless its overflow is scroll, and
// "scroll" lets the Text be measured at its full height, so its width is the
// width of its lines. The box draws nothing (opacity 0).
const ghost = StyleSheet.create({
  box: { height: 0, overflow: "scroll", opacity: 0 },
  text: { paddingRight: 1 },
});

export const RichTextView = memo(RichTextViewInner);
