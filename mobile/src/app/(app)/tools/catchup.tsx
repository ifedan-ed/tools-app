// The catch-up schedule from the web's table: minimum ages and intervals for
// each vaccine series, with its catch-up rules.
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { Icon } from "@/components/Icon";
import { ReadingText } from "@/components/ReadingText";
import { tap } from "@/components/ui";
import { CATCH_UP, doseLabel } from "@/lib/schedule";
import { colors, gutter, page } from "@/lib/theme";

export default function CatchUp() {
  const [open, setOpen] = useState<string | null>(CATCH_UP[0]?.key ?? null);
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Catch-up schedule" />
      <ScrollView contentContainerStyle={{ ...page, padding: gutter, gap: 10, paddingBottom: 40 }}>
        {CATCH_UP.map((v) => {
          const isOpen = open === v.key;
          return (
            <View key={v.key} style={st.card}>
              <Pressable onPress={() => { tap(); setOpen(isOpen ? null : v.key); }} style={st.head} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={st.name}>{v.name}</Text>
                  {/* Plain Text, not selectable: it sits in the header, a button that opens the card, and a long press
                      there would toggle the card when the finger lifts (Pressable fires onPress after a long press
                      it has no onLongPress for). */}
                  {v.minimumAgeForDose1 ? <Text style={st.min}>Minimum age for dose 1: {v.minimumAgeForDose1}</Text> : null}
                </View>
                <Icon name={isOpen ? "down" : "right"} size={18} color={colors.subtle} />
              </Pressable>
              {isOpen ? (
                <View style={{ gap: 10, paddingHorizontal: 14, paddingBottom: 14 }}>
                  {v.maxAgeForDose1 ? <Row k="Latest age for dose 1" v={v.maxAgeForDose1} /> : null}
                  {v.finalDoseMaxAge ? <Row k="Latest age for the last dose" v={v.finalDoseMaxAge} /> : null}
                  {v.series.map((s) => (
                    <View key={String(s.dose)} style={st.dose}>
                      <Text style={st.doseTitle}>{doseLabel(s.dose)}</Text>
                      <Row k="Minimum age" v={s.minimumAge || "—"} />
                      <Row k="Minimum interval" v={s.minimumIntervalToPrev || "—"} />
                      {s.notes ? <ReadingText selectable style={st.note}>{s.notes}</ReadingText> : null}
                    </View>
                  ))}
                  {v.notes.map((n, i) => <ReadingText key={i} selectable style={st.bullet}>•  {n}</ReadingText>)}
                </View>
              ) : null}
            </View>
          );
        })}
        <ReadingText selectable style={st.src}>CDC 2025 catch-up schedule</ReadingText>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <View style={st.row}>
      <Text style={st.k}>{k}</Text>
      <Text style={st.v}>{v}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: "hidden" },
  head: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14 },
  name: { color: colors.text, fontSize: 16, fontWeight: "800" },
  min: { color: colors.muted, fontSize: 14 },
  dose: { gap: 5, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  doseTitle: { color: colors.primaryDark, fontSize: 15, fontWeight: "800" },
  row: { flexDirection: "row", gap: 12 },
  k: { width: 140, color: colors.muted, fontSize: 14 },
  v: { flex: 1, color: colors.text, fontSize: 14.5, fontWeight: "600" },
  note: { color: colors.muted, fontSize: 14, lineHeight: 19 },
  bullet: { color: colors.text, fontSize: 14, lineHeight: 20 },
  src: { color: colors.subtle, fontSize: 12.5, marginTop: 4 },
});
