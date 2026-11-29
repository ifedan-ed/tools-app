// Placeholders in the shape of what is coming: grey blocks where a list's
// rows will be, shown while there is nothing saved on the phone yet and the
// server has not answered (a first start, or a list never opened before). A
// screen is never blank and never says "nothing here" before it knows (the
// lists used to say "No encounters yet" or show nothing at all while their
// rows were on their way, or while offline with none saved). They breathe
// gently (opacity 1 to 0.55 and back, 0.9 s each way), and stand still
// under Reduce Motion.
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Platform, StyleSheet, View, type DimensionValue, type ViewStyle } from "react-native";

import { colors, gutter } from "@/lib/theme";

import { Empty } from "./ui";

const PULSE_MS = 900;

function usePulse(): Animated.Value {
  const [v] = useState(() => new Animated.Value(1));
  useEffect(() => {
    // Still in the web build: there the loop runs on JavaScript frames, and
    // the browser tests' fake clock (page.clock) then never gets idle. The
    // web build exists for those tests only.
    if (Platform.OS === "web") return;
    let loop: Animated.CompositeAnimation | null = null;
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!live || reduce) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(v, { toValue: 0.55, duration: PULSE_MS, useNativeDriver: true }),
        Animated.timing(v, { toValue: 1, duration: PULSE_MS, useNativeDriver: true }),
      ]));
      loop.start();
    }).catch(() => {});
    return () => { live = false; loop?.stop(); };
  }, [v]);
  return v;
}

/** One grey block. */
export function Bone({ style }: { style?: ViewStyle | ViewStyle[] }) {
  const opacity = usePulse();
  return <Animated.View style={[{ backgroundColor: colors.strong, borderRadius: 8, opacity }, style]} />;
}

/** A list's rows to come: `rows` cards with a title line and a shorter one.
 * `plain`: bare lines (the chats drawer), not cards. */
export function SkeletonList({ rows = 5, inset = true, plain = false }: { rows?: number; inset?: boolean; plain?: boolean }) {
  return (
    <View style={[{ gap: plain ? 18 : 10, paddingTop: 6 }, inset && { paddingHorizontal: gutter }]} accessibilityLabel="Loading" accessible testID="skeleton">
      {Array.from({ length: rows }, (_, i) => {
        const width = `${78 - (i % 3) * 14}%` as DimensionValue;
        return plain ? (
          <Bone key={i} style={{ height: 14, width }} />
        ) : (
          <View key={i} style={st.row}>
            <Bone style={st.icon} />
            <View style={{ flex: 1, gap: 8 }}>
              <Bone style={{ height: 14, width }} />
              <Bone style={{ height: 11, width: "40%" }} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  icon: { width: 36, height: 36, borderRadius: 10 },
});

/** A list not known yet: its placeholder rows while the server is being
 * asked; offline with nothing saved (the query paused) a plain word that it
 * comes with the connection, rather than placeholders breathing for ever. */
export function NotYet({ paused, rows, inset }: { paused: boolean; rows?: number; inset?: boolean }) {
  return paused ? <Empty icon="plug" title="Offline" text="This loads when you're back online." /> : <SkeletonList rows={rows} inset={inset} />;
}
