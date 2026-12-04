// Resuscitation drugs for a weight: the web's list and dose arithmetic
// (Harriet Lane / AHA PALS 2020).
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { CalcScreen, Field, Panel, Source, num } from "@/components/calc";
import { ReadingText } from "@/components/ReadingText";
import { resusDose, resusMeds } from "@/lib/calcs";
import { colors } from "@/lib/theme";

export default function ResusDrugs() {
  const [weight, setWeight] = useState("");
  const w = num(weight);
  return (
    <CalcScreen title="Resus drugs">
      <Panel>
        <Field label="Weight" value={weight} onChange={setWeight} unit="kg" />
      </Panel>
      {w && w > 0 ? (
        <>
          {resusMeds.medications.map((med) => {
            const r = resusDose(med.formula, w);
            const color = resusMeds.categories[med.category]?.color || colors.muted;
            return (
              <View key={med.name} style={[st.card, { borderColor: `${color}55` }]}>
                <View style={[st.head, { backgroundColor: `${color}12` }]}>
                  <Text style={[st.name, { color }]}>{med.name}</Text>
                  <ReadingText selectable style={st.ind}>{med.indication}</ReadingText>
                </View>
                <View style={st.body}>
                  <ReadingText selectable style={st.dose}>{r.dose}</ReadingText>
                  {r.extra ? <ReadingText selectable style={st.extra}>{r.extra}</ReadingText> : null}
                  <ReadingText selectable style={st.meta}>{r.max}</ReadingText>
                  <ReadingText selectable style={st.meta}><ReadingText style={st.metaKey}>Route </ReadingText>{med.route}</ReadingText>
                </View>
              </View>
            );
          })}
          <Source text={resusMeds.source} />
        </>
      ) : null}
    </CalcScreen>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1.5, overflow: "hidden" },
  head: { paddingHorizontal: 14, paddingVertical: 10, gap: 1 },
  name: { fontSize: 16, fontWeight: "800" },
  ind: { color: colors.muted, fontSize: 13 },
  body: { paddingHorizontal: 14, paddingVertical: 12, gap: 5 },
  dose: { color: colors.text, fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },
  extra: { color: colors.text, fontSize: 14, lineHeight: 19 },
  meta: { color: colors.muted, fontSize: 13.5 },
  metaKey: { fontWeight: "800", color: colors.muted },
});
