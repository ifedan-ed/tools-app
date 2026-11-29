// The quiet row under a finished answer: Copy (a tick for 1.5 s, and
// VoiceOver hears "Answer copied" — no toast), Translate (a spinner while it
// works, blue while a translation shows), Regenerate (the latest answer
// only, and not while an answer is being written), Patient take home and
// Export PDF (both of this answer alone, so an earlier answer in a long chat
// can go home with the patient), then "N sources".
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/lib/theme";
import { Icon, type IconName } from "../Icon";
import { tap } from "../ui";

/** How long Copy shows its tick: 1.5 s. */
export const COPY_TICK_MS = 1500;

export const sourcesLabel = (n: number) => `${n} source${n === 1 ? "" : "s"}`;

/** "4 sources": opens the Sources sheet with this answer's sources. */
export function SourcesPill({ count, onPress }: { count: number; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} hitSlop={8} style={({ pressed }) => [st.sources, pressed && { backgroundColor: colors.strong }]}
      accessibilityRole="button" accessibilityLabel={sourcesLabel(count)} testID="sources-pill">
      <Icon name="book" size={14} color={colors.secondary} />
      <Text style={st.sourcesText} maxFontSizeMultiplier={1.3}>{sourcesLabel(count)}</Text>
    </Pressable>
  );
}

function RoundButton({ icon, label, onPress, color = colors.muted, disabled, busy, testID }: {
  icon: IconName; label: string; onPress: () => void; color?: string; disabled?: boolean; busy?: boolean; testID?: string;
}) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} disabled={disabled || busy} hitSlop={4} style={({ pressed }) => [st.btn, pressed && { backgroundColor: colors.fill }]}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }} testID={testID}>
      {busy ? <ActivityIndicator size="small" color={colors.muted} /> : <Icon name={icon} size={18} color={disabled ? colors.subtle : color} />}
    </Pressable>
  );
}

export function ActionRow({ onCopy, onTranslate, translating, translatedOn, onRegenerate, regenerateDisabled, onTakeHome, onExportPdf, sourceCount, onSources }: {
  onCopy: () => void;
  onTranslate: () => void;
  translating?: boolean;
  /** A translation is showing. */
  translatedOn?: boolean;
  /** Only for the latest answer. */
  onRegenerate?: () => void;
  regenerateDisabled?: boolean;
  onTakeHome: () => void;
  onExportPdf: () => void;
  /** 0 when there are none, or the admin hides sources. */
  sourceCount: number;
  onSources: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = () => {
    onCopy();
    setCopied(true);
    AccessibilityInfo.announceForAccessibility("Answer copied");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPY_TICK_MS);
  };
  return (
    <View style={st.row}>
      <RoundButton icon={copied ? "check" : "copy"} label={copied ? "Answer copied" : "Copy answer"} onPress={copy} color={copied ? colors.primary : colors.muted} testID="answer-copy" />
      <RoundButton icon="web" label="Translate" onPress={onTranslate} busy={translating} color={translatedOn ? colors.primary : colors.muted} testID="answer-translate" />
      {onRegenerate ? <RoundButton icon="refresh" label="Regenerate" onPress={onRegenerate} disabled={regenerateDisabled} testID="answer-regenerate" /> : null}
      <RoundButton icon="heart" label="Patient take home" onPress={onTakeHome} testID="answer-takehome" />
      <RoundButton icon="filePdf" label="Export PDF" onPress={onExportPdf} testID="answer-export" />
      {sourceCount ? <View style={{ marginLeft: 6 }}><SourcesPill count={sourceCount} onPress={onSources} /></View> : null}
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", minHeight: 36, marginTop: 0, marginLeft: -9 },
  btn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  sources: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: colors.fill },
  sourcesText: { color: colors.secondary, fontSize: 13, fontWeight: "600" },
});
