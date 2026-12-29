// The immunization schedule from the web's table, by visit or by vaccine.
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { ReadingText } from "@/components/ReadingText";
import { Chip, Segmented } from "@/components/ui";
import { BY_VACCINE, VISITS, doseLabel, vaccineName } from "@/lib/schedule";
import { colors, gutter, page } from "@/lib/theme";

export default function Vaccines() {
  const [view, setView] = useState<"age" | "vaccine">("age");
  const [visitId, setVisitId] = useState(VISITS.find((v) => v.id === "2mo")?.id || VISITS[0].id);
  const visit = VISITS.find((v) => v.id === visitId) || VISITS[0];
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Vaccine schedule" />
      <View style={{ ...page, paddingHorizontal: gutter, paddingTop: 12 }}>
        <Segmented value={view} options={[["age", "By age"], ["vaccine", "By vaccine"]]} onChange={setView} />
      </View>
      {view === "age" ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ ...page, flexGrow: 0 }} contentContainerStyle={st.ages}>
            {VISITS.map((v) => <Chip key={v.id} label={v.label} on={v.id === visit.id} onPress={() => setVisitId(v.id)} />)}
          </ScrollView>
          <ScrollView contentContainerStyle={{ ...page, padding: gutter, paddingTop: 4, gap: 10, paddingBottom: 40 }}>
            <Text style={st.h2}>{visit.label}</Text>
            {visit.doses.map((d, i) => (
              <View key={d.vaccine + i} style={st.card}>
                <View style={st.top}>
                  <Text style={st.name}>{vaccineName(d.vaccine)}</Text>
                  <Text style={[st.dose, typeof d.dose === "number" ? st.doseNum : null]}>{doseLabel(d.dose)}</Text>
                </View>
                {d.notes ? <ReadingText selectable style={st.notes}>{d.notes}</ReadingText> : null}
              </View>
            ))}
            <ReadingText selectable style={st.src}>AAP/ACIP 2025</ReadingText>
          </ScrollView>
        </>
      ) : (
        <ScrollView contentContainerStyle={{ ...page, padding: gutter, gap: 10, paddingBottom: 40 }}>
          {BY_VACCINE.map((v) => (
            <View key={v.key} style={st.card}>
              <Text style={st.name}>{v.name}</Text>
              {v.visits.map((x, i) => (
                <View key={x.label + i} style={st.line}>
                  <Text style={st.when}>{x.label}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={[st.what, typeof x.dose === "number" ? st.doseNum : null]}>{doseLabel(x.dose)}</Text>
                    {x.notes ? <ReadingText selectable style={st.notes}>{x.notes}</ReadingText> : null}
                  </View>
                </View>
              ))}
            </View>
          ))}
          <ReadingText selectable style={st.src}>AAP/ACIP 2025</ReadingText>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  ages: { gap: 8, paddingHorizontal: gutter, paddingVertical: 12 },
  h2: { color: colors.text, fontSize: 20, fontWeight: "800", marginBottom: 2 },
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 8 },
  top: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  name: { flex: 1, color: colors.text, fontSize: 16, fontWeight: "800" },
  dose: { color: colors.muted, fontSize: 14, fontWeight: "700", textAlign: "right", maxWidth: "45%" },
  doseNum: { color: colors.primaryDark },
  notes: { color: colors.muted, fontSize: 14, lineHeight: 19 },
  line: { flexDirection: "row", gap: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  when: { width: 92, color: colors.text, fontSize: 14.5, fontWeight: "700" },
  what: { color: colors.text, fontSize: 14.5, fontWeight: "700" },
  src: { color: colors.subtle, fontSize: 12.5, marginTop: 4 },
});
