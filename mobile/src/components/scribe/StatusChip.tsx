// Where a Scribe note stands, as a small chip: the same words as the bar and
// the page (lib/scribe/store.ts chipFor). Colour says the state — red while
// recording, amber when it needs the person or waits for signal, blue while
// it works (with a spinner), green when a transcript is ready, red for a
// failure, grey for a plain fact (Stage 2 draft, Final).
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import type { Tone } from "@/lib/scribe/store";
import { colors } from "@/lib/theme";
import { Icon } from "../Icon";

const LOOK: Record<Tone, { bg: string; fg: string; border?: string }> = {
  recording: { bg: colors.dangerSoft, fg: colors.dangerFg },
  attention: { bg: colors.warnBg, fg: colors.warnFg },
  working: { bg: colors.primarySoft, fg: colors.primary },
  ready: { bg: colors.okSoft, fg: colors.okFg },
  failed: { bg: colors.dangerSoft, fg: colors.dangerFg },
  neutral: { bg: colors.bg, fg: colors.muted, border: colors.border },
};

export function StatusChip({ label, tone }: { label: string; tone: Tone }) {
  const look = LOOK[tone];
  return (
    <View style={[st.chip, { backgroundColor: look.bg }, look.border ? { borderWidth: 1, borderColor: look.border } : null]} accessibilityLabel={label}>
      {tone === "recording" ? <View style={st.dot} /> : null}
      {tone === "working" ? <ActivityIndicator size="small" color={look.fg} style={st.spin} /> : null}
      {tone === "ready" ? <Icon name="check" size={14} color={look.fg} strokeWidth={2.6} /> : null}
      {tone === "failed" ? <Icon name="info" size={14} color={look.fg} /> : null}
      <Text style={[st.text, { color: look.fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 5, height: 24, paddingHorizontal: 10, borderRadius: 999, maxWidth: 180 },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.danger },
  spin: { transform: [{ scale: 0.6 }], width: 12, height: 12 },
  text: { fontSize: 12.5, fontWeight: "700", flexShrink: 1 },
});
