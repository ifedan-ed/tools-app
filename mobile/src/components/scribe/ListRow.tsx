// One encounter in Scribe's list: its type's tile, the patient label (or the
// type and time until it has one), what it is and when, the note's first
// line, and where it stands (a status chip, or a chevron). A transcript ready
// to review gets Review; a failed transcription gets Try again. A tap opens
// its page; a long press, its menu.
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Row } from "@/lib/scribe/groups";
import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { tap } from "../ui";
import { StatusChip } from "./StatusChip";
import { TypeTile } from "./TypeTile";

export function ListRow({ row, first, onOpen, onMenu, onRetry }: {
  row: Row; first: boolean; onOpen: () => void; onMenu: () => void; onRetry?: () => void;
}) {
  const state = row.item?.state.k;
  return (
    <Pressable onPress={() => { tap(); onOpen(); }} onLongPress={() => { tap(); onMenu(); }}
      style={({ pressed }) => [st.row, pressed && { backgroundColor: colors.bg }]} accessibilityRole="button"
      accessibilityLabel={`${row.title}, ${row.meta}${row.chip ? `, ${row.chip.label}` : ""}`} accessibilityHint="Hold for more"
      accessibilityActions={[{ name: "longpress", label: "More" }]} onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "longpress") onMenu(); }}>
      {first ? null : <View style={st.line} />}
      <TypeTile type={row.type} />
      <View style={st.text}>
        <Text style={st.title} numberOfLines={2}>{row.title}</Text>
        <Text style={st.meta} numberOfLines={2}>{row.meta}</Text>
        {row.preview ? <Text style={st.preview} numberOfLines={1}>{row.preview}</Text> : null}
      </View>
      {row.chip ? (
        <View style={st.right}>
          <StatusChip label={row.chip.label} tone={row.chip.tone} />
          {state === "ready" ? <Small label="Review" onPress={onOpen} /> : null}
          {state === "failed" && onRetry ? <Small label="Try again" icon onPress={onRetry} /> : null}
        </View>
      ) : <Icon name="right" size={20} color={colors.subtle} />}
    </Pressable>
  );
}

function Small({ label, onPress, icon }: { label: string; onPress: () => void; icon?: boolean }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={st.small} hitSlop={4} accessibilityRole="button" accessibilityLabel={label}>
      {icon ? <Icon name="refresh" size={16} color={colors.text} /> : null}
      <Text style={st.smallText}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 12, paddingHorizontal: 14 },
  line: { position: "absolute", top: 0, right: 0, left: 66, height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
  text: { flex: 1, minWidth: 0 },
  title: { color: colors.text, fontSize: 16, fontWeight: "700", lineHeight: 21 },
  meta: { color: colors.muted, fontSize: 13.5, marginTop: 2 },
  preview: { color: colors.subtle, fontSize: 13.5, marginTop: 2 },
  right: { alignItems: "flex-end", gap: 6, maxWidth: 170 },
  small: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  smallText: { color: colors.text, fontSize: 14, fontWeight: "700" },
});
