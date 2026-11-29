// The top bar of a page opened from a tab: back, a title (with an optional
// line under it, such as a note's save state), actions on the right — and,
// while a Scribe recording runs and the keyboard is up (which hides the
// now-recording bar), the red recording pill (RecordingPill), so the
// recording is never out of sight.
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";

import { colors } from "@/lib/theme";
import { Icon, type IconName } from "./Icon";
import { RecordingPill } from "./RecordingPill";

export function Header({ title, right, onBack, subtitle, subtitleColor }: {
  title?: string; right?: ReactNode; onBack?: () => void; subtitle?: string; subtitleColor?: string;
}) {
  return (
    <View style={st.head}>
      <Pressable onPress={onBack || (() => (router.canGoBack() ? router.back() : router.replace("/")))} style={st.iconBtn} accessibilityLabel="Back" hitSlop={6}>
        <Icon name="left" />
      </Pressable>
      <View style={st.titles}>
        <Text style={st.title} numberOfLines={1}>{title || ""}</Text>
        {subtitle ? <Text style={[st.subtitle, subtitleColor ? { color: subtitleColor } : null]} numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      <RecordingPill />
      <View style={st.right}>{right}</View>
    </View>
  );
}

export function HeaderButton({ icon, label, onPress, color }: { icon: IconName; label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} style={st.iconBtn} accessibilityLabel={label} hitSlop={6}>
      <Icon name={icon} color={color || colors.text} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6, paddingVertical: 4, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  titles: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 17.5, fontWeight: "800" },
  subtitle: { color: colors.muted, fontSize: 12.5, marginTop: 1 },
  right: { flexDirection: "row", alignItems: "center" },
});
