// The visit's timer, small and red, for a header while the keyboard is up.
// The now-recording bar sits above the tab bar, and the keyboard hides both,
// so a screen with a text box shows this pill in its header instead: "● 12:41"
// while the app-wide recorder is recording or paused (useRecorderSnapshot),
// and only while the keyboard is shown. A tap opens /record, which takes the
// person to that recording's own page. The dot pulses while recording, and
// holds still when paused or when the phone asks for less motion.
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Keyboard, Platform, Pressable, StyleSheet, Text } from "react-native";
import { router } from "expo-router";

import { clock } from "@/lib/format";
import { useRecorderSnapshot } from "@/lib/recorder";
import { colors } from "@/lib/theme";
import { tap } from "./ui";

/** Whether the on-screen keyboard is up. In the browser build there is no
 * keyboard to hear about, so a focused text box counts as one (what the
 * browser tests can see). */
export function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(() => Platform.OS !== "web" && Keyboard.isVisible());
  useEffect(() => {
    if (Platform.OS === "web") {
      if (typeof document === "undefined") return;
      const isField = (el: Element | null) => {
        const tag = el?.tagName;
        return tag === "INPUT" || tag === "TEXTAREA" || !!(el as HTMLElement | null)?.isContentEditable;
      };
      const update = () => setShown(isField(document.activeElement));
      // Focus moves out of one field before it reaches the next: read it once it has landed.
      const later = () => setTimeout(update, 0);
      document.addEventListener("focusin", update);
      document.addEventListener("focusout", later);
      update();
      return () => {
        document.removeEventListener("focusin", update);
        document.removeEventListener("focusout", later);
      };
    }
    // An iPhone says before the keyboard moves (so the pill arrives with it); Android only after.
    const showing = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setShown(true));
    const hiding = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setShown(false));
    return () => { showing.remove(); hiding.remove(); };
  }, []);
  return shown;
}

/** Whether the phone asks for less motion (Settings › Accessibility › Motion). */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (live) setReduce(v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => { live = false; sub.remove(); };
  }, []);
  return reduce;
}

// One pulse of the dot, out and back: 1.4 s, the recording bar's own rhythm.
const PULSE_MS = 700;

export function RecordingPill() {
  const snapshot = useRecorderSnapshot();
  const keyboard = useKeyboardShown();
  const reduce = useReduceMotion();
  const [glow] = useState(() => new Animated.Value(1));
  const unsaved = snapshot.phase === "unsaved";
  const live = snapshot.phase === "recording" || snapshot.phase === "paused" || unsaved;
  const pulsing = live && keyboard && snapshot.phase === "recording" && !reduce;
  useEffect(() => {
    if (!pulsing) { glow.setValue(1); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 0.25, duration: PULSE_MS, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(glow, { toValue: 1, duration: PULSE_MS, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulsing, glow]);
  if (!live || !keyboard) return null;
  const time = clock(snapshot.durationMs);
  const paused = snapshot.phase === "paused";
  return (
    <Pressable
      testID="recording-pill"
      onPress={() => { tap(); router.push("/record"); }}
      style={({ pressed }) => [st.pill, pressed && { opacity: 0.8 }]}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`${unsaved ? "Recording not saved" : paused ? "Recording paused" : "Recording"}, ${time}. Open the recording`}
    >
      <Animated.View style={[st.dot, (paused || unsaved) && st.dotPaused, { opacity: glow }]} />
      <Text style={st.time} maxFontSizeMultiplier={1.3}>{unsaved ? "Not saved" : time}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.dangerSoft },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.danger },
  dotPaused: { backgroundColor: "#f59e0b" },
  time: { color: colors.dangerFg, fontSize: 13, fontWeight: "800", fontVariant: ["tabular-nums"] },
});
