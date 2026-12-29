// Normal vital signs by age (the web's reference table, shipped with the app).
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { ReadingText } from "@/components/ReadingText";
import { Chip } from "@/components/ui";
import vitals from "@/reference/vitals.json";
import { colors, gutter, page } from "@/lib/theme";

type Group = { label: string; hr: { awake: string; sleeping: string }; rr: string; sbp: string; dbp: string; temp: string; weight: string; spo2: string; notes?: string[] };
const GROUPS = vitals.ageGroups as Record<string, Group>;

export default function Vitals() {
  const keys = Object.keys(GROUPS);
  const [key, setKey] = useState(keys[4] || keys[0]);
  const g = GROUPS[key];
  const rows: [string, string][] = [
    ["Heart rate, awake", `${g.hr.awake} /min`],
    ["Heart rate, asleep", `${g.hr.sleeping} /min`],
    ["Breathing rate", `${g.rr} /min`],
    ["Systolic BP", `${g.sbp} mmHg`],
    ["Diastolic BP", `${g.dbp} mmHg`],
    ["SpO₂", g.spo2],
    ["Temperature", `${g.temp} °C`],
    ["Typical weight", g.weight],
  ];
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Vital signs by age" />
      <ScrollView contentContainerStyle={{ ...page, padding: gutter, gap: 12, paddingBottom: 40 }}>
        <View style={st.chips}>{keys.map((k) => <Chip key={k} label={GROUPS[k].label} on={k === key} onPress={() => setKey(k)} />)}</View>
        <View style={st.card}>
          <Text style={st.title}>{g.label}</Text>
          {rows.map(([k, v]) => (
            <View key={k} style={st.row}><Text style={st.k}>{k}</Text><Text style={st.v}>{v}</Text></View>
          ))}
        </View>
        {g.notes?.length ? (
          <View style={st.card}>
            {g.notes.map((n, i) => <ReadingText key={i} selectable style={st.note}>•  {n}</ReadingText>)}
          </View>
        ) : null}
        <ReadingText selectable style={st.src}>{vitals.source}</ReadingText>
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
  v: { color: colors.text, fontSize: 15.5, fontWeight: "700", fontVariant: ["tabular-nums"] },
  note: { color: colors.text, fontSize: 14.5, lineHeight: 20 },
  src: { color: colors.subtle, fontSize: 12.5 },
});
