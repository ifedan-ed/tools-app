// How to examine each system at each age: what to do, what normal is, the
// pearls, and the grading scales (the web's exam guide, shipped with the app).
import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { ReadingText } from "@/components/ReadingText";
import { Chip, Segmented } from "@/components/ui";
import guide from "@/reference/pe-guide.json";
import { colors, gutter, page } from "@/lib/theme";

type Step = { label: string; method: string; normal: string };
type Component = { name: string; significance?: string; pearl?: string; steps: Step[] };
type System = { overview: string; components: Component[] };
type Sys = "msk" | "neuro" | "resp" | "cv";

const AGES = guide.peData as unknown as Record<string, { label: string } & Record<Sys, System>>;
const SCALES = guide.scales as unknown as Record<string, { title: string; rows: [string, string][] }>;
const SYSTEM_SCALES = guide.systemScales as unknown as Record<Sys, string[]>;
const MURMURS = guide.innocentMurmurs as unknown as { name: string; age: string; location: string; character: string; confirm: string }[];

export default function Exam() {
  const ages = Object.keys(AGES);
  const [age, setAge] = useState(ages[1] || ages[0]);
  const [sys, setSys] = useState<Sys>("resp");
  const system = AGES[age][sys];
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Exam guide" />
      <ScrollView contentContainerStyle={{ ...page, padding: gutter, gap: 12, paddingBottom: 40 }}>
        <View style={st.chips}>{ages.map((k) => <Chip key={k} label={AGES[k].label.replace(/\s*\(.*\)$/, "")} on={k === age} onPress={() => setAge(k)} />)}</View>
        <Segmented value={sys} onChange={setSys} options={[["resp", "Chest"], ["cv", "Heart"], ["neuro", "Neuro"], ["msk", "MSK"]]} />
        <Text style={st.ageLabel}>{AGES[age].label}</Text>
        <ReadingText selectable style={st.overview}>{system.overview}</ReadingText>
        {system.components.map((c) => (
          <View key={c.name} style={st.card}>
            <Text style={st.title}>{c.name}</Text>
            {c.significance ? <ReadingText selectable style={st.sig}>{c.significance}</ReadingText> : null}
            {c.steps.map((s) => (
              <View key={s.label} style={st.step}>
                <Text style={st.stepLabel}>{s.label}</Text>
                <ReadingText selectable style={st.method}>{s.method}</ReadingText>
                <ReadingText selectable style={st.normal}>Normal: {s.normal}</ReadingText>
              </View>
            ))}
            {c.pearl ? <View style={st.pearl}><ReadingText selectable style={st.pearlText}>{c.pearl}</ReadingText></View> : null}
          </View>
        ))}
        {(SYSTEM_SCALES[sys] || []).filter((k) => SCALES[k]).map((k) => (
          <View key={k} style={st.card}>
            <Text style={st.title}>{SCALES[k].title}</Text>
            {SCALES[k].rows.map(([grade, text]) => (
              <View key={grade} style={st.scaleRow}><Text style={st.grade}>{grade}</Text><ReadingText selectable style={st.scaleText}>{text}</ReadingText></View>
            ))}
          </View>
        ))}
        {sys === "cv" ? (
          <View style={st.card}>
            <Text style={st.title}>Innocent murmurs</Text>
            {MURMURS.map((m) => (
              <View key={m.name} style={st.step}>
                <Text style={st.stepLabel}>{m.name}</Text>
                <ReadingText selectable style={st.method}>{m.age} · {m.location}</ReadingText>
                <ReadingText selectable style={st.method}>{m.character}</ReadingText>
                <ReadingText selectable style={st.normal}>{m.confirm}</ReadingText>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  ageLabel: { color: colors.text, fontSize: 18, fontWeight: "800", marginTop: 4 },
  overview: { color: colors.muted, fontSize: 15, lineHeight: 21 },
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 10 },
  title: { color: colors.text, fontSize: 16.5, fontWeight: "800" },
  sig: { color: colors.muted, fontSize: 14, lineHeight: 19 },
  step: { gap: 3, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 9 },
  stepLabel: { color: colors.text, fontWeight: "700", fontSize: 15 },
  method: { color: colors.text, fontSize: 14.5, lineHeight: 20 },
  normal: { color: colors.ok, fontSize: 14, lineHeight: 19, fontWeight: "600" },
  pearl: { backgroundColor: colors.warnBg, borderRadius: 10, padding: 10 },
  pearlText: { color: colors.warnFg, fontSize: 14, lineHeight: 19 },
  scaleRow: { flexDirection: "row", gap: 10 },
  grade: { width: 74, color: colors.primary, fontWeight: "800", fontSize: 14.5 },
  scaleText: { flex: 1, color: colors.text, fontSize: 14.5, lineHeight: 20 },
});
