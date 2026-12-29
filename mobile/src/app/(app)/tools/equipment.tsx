// Resuscitation equipment sizes by age (the web's reference table).
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { ReadingText } from "@/components/ReadingText";
import { Chip } from "@/components/ui";
import equipment from "@/reference/equipment.json";
import { colors, gutter, page } from "@/lib/theme";

const GROUPS = equipment.ageGroups as Record<string, Record<string, string>>;
const FIELDS: [string, string][] = [
  ["ett", "ETT (mm)"], ["blade", "Laryngoscope blade"], ["lma", "LMA"], ["glidescope", "Glidescope"], ["bvm", "Bag-valve mask"],
  ["oral", "Oral airway"], ["nasal", "Nasal airway"], ["iv", "IV catheter"], ["cvl", "Central line"], ["ngt", "NG tube"],
  ["chest", "Chest tube"], ["foley", "Urinary catheter"],
];

export default function Equipment() {
  const keys = Object.keys(GROUPS);
  const [key, setKey] = useState(keys[3] || keys[0]);
  const g = GROUPS[key];
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Equipment sizes" />
      <ScrollView contentContainerStyle={{ ...page, padding: gutter, gap: 12, paddingBottom: 40 }}>
        <View style={st.chips}>{keys.map((k) => <Chip key={k} label={GROUPS[k].label} on={k === key} onPress={() => setKey(k)} />)}</View>
        <View style={st.card}>
          <Text style={st.title}>{g.label}</Text>
          {FIELDS.filter(([f]) => g[f]).map(([f, label]) => (
            <View key={f} style={st.row}><Text style={st.k}>{label}</Text><Text style={st.v}>{g[f]}</Text></View>
          ))}
        </View>
        <ReadingText selectable style={st.src}>{equipment.source}</ReadingText>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 9 },
  title: { color: colors.text, fontSize: 18, fontWeight: "800" },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  k: { color: colors.muted, fontSize: 15 },
  v: { color: colors.text, fontSize: 15.5, fontWeight: "700", textAlign: "right", flexShrink: 1 },
  src: { color: colors.subtle, fontSize: 12.5 },
});
