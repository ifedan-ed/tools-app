// Bedside: the web's sixteen weight-based areas, shipped with the app. The
// weight typed here opens with every area.
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Field, num } from "@/components/calc";
import { Header } from "@/components/Header";
import { Icon } from "@/components/Icon";
import { KeyboardScroll } from "@/components/KeyboardRoom";
import { tap } from "@/components/ui";
import { AREAS, bedsideWeight } from "@/lib/bedside";
import { calc } from "@/lib/calc";
import { colors, gutter, page } from "@/lib/theme";

export default function Bedside() {
  const [weight, setWeightText] = useState(bedsideWeight.get);
  const [years, setYears] = useState("");
  const [months, setMonths] = useState("");
  const setWeight = (v: string) => { setWeightText(v); bedsideWeight.set(v); };

  const y = num(years);
  const m = num(months);
  const ageMonths = y == null && m == null ? null : Math.max(0, (y || 0) * 12 + (m || 0));
  const estimate = ageMonths != null ? calc.estimateWeightFromAgeMonths(ageMonths) : null;

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Bedside" />
      <KeyboardScroll contentContainerStyle={{ ...page, padding: gutter, gap: 14, paddingBottom: 40 }}>
        <View style={st.box}>
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}>
            <Field label="Weight" value={weight} onChange={setWeight} unit="kg" />
            {weight ? (
              <Pressable onPress={() => { tap(); setWeight(""); }} style={st.clear} accessibilityLabel="Clear weight" hitSlop={4}>
                <Icon name="x" size={20} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Field label="Age" a11y="Age in years" value={years} onChange={setYears} unit="years" />
            <Field label=" " a11y="Age in months" value={months} onChange={setMonths} unit="months" />
          </View>
          {estimate ? (
            <View style={st.estimates}>
              {([["APLS", estimate.all.apls], ["Best Guess", estimate.all.bestGuess]] as [string, number | null][]).filter((e): e is [string, number] => e[1] != null).map(([label, kg]) => (
                <Pressable key={label} onPress={() => { tap(); setWeight(String(kg)); }} style={st.estimate} accessibilityRole="button" accessibilityLabel={`Use ${kg} kg, ${label}`}>
                  <Text style={st.estimateKg}>{kg} kg</Text>
                  <Text style={st.estimateBy}>{label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        <View style={st.list}>
          {AREAS.map((a, i) => (
            <Pressable key={a.key} style={({ pressed }) => [st.row, i > 0 && st.rowLine, pressed && { backgroundColor: colors.bg }]}
              onPress={() => { tap(); router.push({ pathname: "/tools/bedside/[section]", params: { section: a.key } }); }}>
              <View style={st.icon}><Icon name={a.icon} size={21} color={colors.danger} /></View>
              <Text style={st.title}>{a.title}</Text>
              <Icon name="right" size={18} color={colors.subtle} />
            </Pressable>
          ))}
        </View>
      </KeyboardScroll>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  box: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 12 },
  clear: { width: 46, height: 46, borderRadius: 12, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg },
  estimates: { flexDirection: "row", gap: 10 },
  estimate: { flex: 1, borderRadius: 12, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primarySoft, paddingVertical: 9, paddingHorizontal: 12 },
  estimateKg: { color: colors.primaryDark, fontSize: 17, fontWeight: "800", fontVariant: ["tabular-nums"] },
  estimateBy: { color: colors.primaryDark, fontSize: 13 },
  list: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  rowLine: { borderTopWidth: 1, borderTopColor: colors.border },
  icon: { width: 38, height: 38, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: `${colors.danger}14` },
  title: { flex: 1, color: colors.text, fontSize: 16, fontWeight: "700" },
});
