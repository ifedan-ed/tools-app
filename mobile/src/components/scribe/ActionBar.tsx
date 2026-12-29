// The note page's next action, in a bar at the bottom of the page that rides
// above the keyboard: Start Recording, Pause and Stop, Write the …, Copy note
// and Refine. Buttons are 56 pt, r14.
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { colors, page } from "@/lib/theme";
import { Icon, type IconName } from "../Icon";
import { tap } from "../ui";

export function ActionBar({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <View style={st.bar}>
      {hint}
      <View style={st.row}>{children}</View>
    </View>
  );
}

type Kind = "danger" | "primary" | "quiet" | "navy" | "success";
const LOOK: Record<Kind, { bg: string; fg: string; border?: string }> = {
  danger: { bg: colors.danger, fg: "#fff" },
  primary: { bg: colors.primary, fg: "#fff" },
  quiet: { bg: colors.card, fg: colors.text, border: colors.border },
  navy: { bg: colors.navy, fg: "#fff" },
  success: { bg: colors.ok, fg: "#fff" },
};

/** `wrap`: a long label (two side by side) on up to two lines rather than cut short. */
export function BarButton({ label, icon, kind = "quiet", onPress, disabled, busy, flex = 1, testID, a11y, wrap }: {
  label: string; icon?: IconName; kind?: Kind; onPress?: () => void; disabled?: boolean; busy?: boolean; flex?: number; testID?: string; a11y?: string; wrap?: boolean;
}) {
  const look = LOOK[kind];
  return (
    <Pressable onPress={() => { tap(); onPress?.(); }} disabled={disabled || busy} testID={testID}
      style={({ pressed }) => [st.btn, { flex, backgroundColor: look.bg }, look.border ? { borderWidth: 1, borderColor: look.border } : null,
        (disabled || busy) && { opacity: 0.55 }, pressed && { opacity: 0.85 }]}
      accessibilityRole="button" accessibilityLabel={a11y || label} accessibilityState={{ disabled: !!(disabled || busy) }}>
      {busy ? <ActivityIndicator color={look.fg} /> : icon ? <Icon name={icon} size={20} color={look.fg} /> : null}
      <Text style={[st.text, wrap && st.wrapText, { color: look.fg }]} numberOfLines={wrap ? 2 : 1}>{label}</Text>
    </Pressable>
  );
}

/** The one disabled bar while a recording is on its way to a transcript. */
export function BarWaiting({ label }: { label: string }) {
  return (
    <View style={st.waiting} accessibilityRole="text">
      <ActivityIndicator color={colors.muted} />
      <Text style={st.waitingText} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  bar: { backgroundColor: colors.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, gap: 8 },
  row: { ...page, flexDirection: "row", gap: 10 },
  btn: { minHeight: 56, borderRadius: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 14 },
  text: { fontSize: 16, fontWeight: "700" },
  wrapText: { fontSize: 15, lineHeight: 19, textAlign: "center", flexShrink: 1 },
  waiting: { flex: 1, minHeight: 56, borderRadius: 14, backgroundColor: colors.bg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 12 },
  waitingText: { color: colors.muted, fontSize: 15, fontWeight: "700", flexShrink: 1 },
});
