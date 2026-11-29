// Room for the keyboard. Android draws the app under the keyboard (edge to
// edge), so the app makes the room itself on both platforms: a screen's body,
// and a bar beneath it, give way as the keyboard opens, and the field being
// typed in is scrolled into view.
import { useCallback, useRef, type ReactNode, type RefObject } from "react";
import {
  KeyboardAvoidingView, Platform, ScrollView, TextInput, View,
  type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps, type StyleProp, type ViewStyle,
} from "react-native";

/** What it holds shrinks to the space above the keyboard.
 *
 * React Native's KeyboardAvoidingView compares the keyboard's place on the
 * screen with its own frame, which is measured from its parent's top. Placed
 * directly in a screen's SafeAreaView (as every screen here is but the
 * Assistant), that top is the screen's. Anywhere lower, `offset` is how far
 * the parent's top sits below the screen's, or the room comes up short by as
 * much (the Assistant's question box, under the status bar, sat that far
 * behind the keyboard). A negative `offset` lets that much of what it holds
 * go down behind the keyboard (a sheet's padding for the home indicator,
 * which the keyboard covers: Sheet.tsx). */
export function KeyboardRoom({ children, style, offset = 0 }: { children: ReactNode; style?: StyleProp<ViewStyle>; offset?: number }) {
  return <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={offset} style={[{ flex: 1 }, style]}>{children}</KeyboardAvoidingView>;
}

// Space kept between the field and the keyboard.
const CLEAR = 24;

/** Props for a ScrollView in a KeyboardRoom: when it shrinks for the
 * keyboard, the field being typed in is scrolled up into what is left. */
export function useFieldInView(scroll: RefObject<ScrollView | null>) {
  const content = useRef<View>(null);
  const at = useRef({ offset: 0, height: 0 });
  const reveal = useCallback(() => {
    // react-native-web's TextInput.State has no currentlyFocusedInput.
    const field = TextInput.State.currentlyFocusedInput?.();
    if (!field || !content.current) return;
    field.measureLayout(content.current, (_x, y, _w, h) => {
      const { offset, height } = at.current;
      if (y + h + CLEAR > offset + height) scroll.current?.scrollTo({ y: y + h + CLEAR - height, animated: true });
      else if (y < offset) scroll.current?.scrollTo({ y: Math.max(0, y - CLEAR), animated: true });
    }, () => {});
  }, [scroll]);
  return {
    // React Native's types want the ref never empty; it is filled once the content is up.
    innerViewRef: content as RefObject<View>,
    scrollEventThrottle: 16,
    // An iPhone's number pad has no key that closes it: a drag of the page does.
    keyboardDismissMode: Platform.OS === "ios" ? ("on-drag" as const) : ("none" as const),
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { at.current.offset = e.nativeEvent.contentOffset.y; },
    onLayout: (e: LayoutChangeEvent) => {
      const height = e.nativeEvent.layout.height;
      const shrank = height < at.current.height;
      at.current.height = height;
      // After the smaller frame is on screen, so the scroll isn't held to the old one.
      if (shrank) setTimeout(reveal, 80);
    },
  };
}

/** A screen's scrolling body in a KeyboardRoom, with the field being typed in
 * kept in view, and a bar beneath it (`footer`) that rides above the keyboard. */
export function KeyboardScroll({ scrollRef, footer, children, onScroll, onLayout, ...props }: ScrollViewProps & { scrollRef?: RefObject<ScrollView | null>; footer?: ReactNode }) {
  const own = useRef<ScrollView>(null);
  const scroll = scrollRef ?? own;
  const fieldInView = useFieldInView(scroll);
  return (
    <KeyboardRoom>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" {...props} {...fieldInView}
        onScroll={(e) => { fieldInView.onScroll(e); onScroll?.(e); }}
        onLayout={(e) => { fieldInView.onLayout(e); onLayout?.(e); }}>
        {children}
      </ScrollView>
      {footer}
    </KeyboardRoom>
  );
}
