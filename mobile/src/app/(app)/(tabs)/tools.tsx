// Bedside references and calculators that work without a connection (they
// ship with the app), and the person's pagers and extensions.
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, type Href } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/components/Icon";
import { tap } from "@/components/ui";
import { colors, gutter, page } from "@/lib/theme";

type Tool = { href: Href; icon: IconName; title: string; color: string };

const GROUPS: { title: string; tools: Tool[] }[] = [
  {
    title: "Emergency",
    tools: [
      { href: "/tools/bedside", icon: "hospital", title: "Bedside", color: colors.danger },
      { href: "/tools/calculators", icon: "calc", title: "Quick calculators", color: colors.primary },
      { href: "/tools/calc/resus", icon: "zap", title: "Resus drugs", color: colors.danger },
      { href: "/tools/equipment", icon: "syringe", title: "Equipment sizes", color: colors.teal },
    ],
  },
  {
    title: "Calculators",
    tools: [
      { href: "/tools/calc/growth", icon: "growth", title: "Growth", color: colors.ok },
      { href: "/tools/calc/bmi", icon: "scale", title: "BMI percentile", color: colors.ok },
      { href: "/tools/calc/bp", icon: "gauge", title: "Blood pressure percentile", color: colors.danger },
      { href: "/tools/calc/bilirubin", icon: "sun", title: "Bilirubin", color: "#d97706" },
      { href: "/tools/calc/gcs", icon: "brain", title: "Glasgow Coma Scale", color: colors.violet },
      { href: "/tools/calc/asthma", icon: "lungs", title: "Asthma assessment (GINA)", color: colors.teal },
      { href: "/tools/calc/dosing", icon: "pill", title: "Weight-based dosing", color: colors.violet },
      { href: "/tools/calc/bsa", icon: "user", title: "Body surface area", color: colors.teal },
    ],
  },
  {
    title: "Reference",
    tools: [
      { href: "/tools/vitals", icon: "heartPulse", title: "Vital signs by age", color: colors.danger },
      { href: "/tools/vaccines", icon: "calendar", title: "Vaccine schedule", color: colors.primary },
      { href: "/tools/catchup", icon: "history", title: "Catch-up schedule", color: colors.primary },
      { href: "/tools/exam", icon: "steth", title: "Exam guide", color: colors.violet },
      { href: "/tools/milestones", icon: "baby", title: "Milestones", color: colors.ok },
    ],
  },
  {
    title: "Contacts",
    tools: [{ href: "/tools/extensions", icon: "callOut", title: "Pagers & extensions", color: colors.warnFg }],
  },
];

export default function Tools() {
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ ...page, paddingBottom: 30 }}>
        <Text style={st.h1}>Tools</Text>
        {GROUPS.map((g) => (
          <View key={g.title}>
            <Text style={st.group}>{g.title}</Text>
            <View style={st.list}>
              {g.tools.map((t, i) => (
                <Pressable key={t.title} style={({ pressed }) => [st.row, i > 0 && st.rowLine, pressed && { backgroundColor: colors.bg }]} onPress={() => { tap(); router.push(t.href); }}>
                  <View style={[st.icon, { backgroundColor: `${t.color}18` }]}><Icon name={t.icon} size={22} color={t.color} /></View>
                  <Text style={[st.title, { flex: 1 }]}>{t.title}</Text>
                  <Icon name="right" size={18} color={colors.subtle} />
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  h1: { color: colors.navy, fontSize: 28, fontWeight: "800", paddingHorizontal: gutter, paddingTop: 10, paddingBottom: 4 },
  group: { color: colors.muted, fontSize: 13, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase", paddingHorizontal: gutter + 4, paddingTop: 18, paddingBottom: 8 },
  list: { marginHorizontal: gutter, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  rowLine: { borderTopWidth: 1, borderTopColor: colors.border },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  title: { color: colors.text, fontSize: 16, fontWeight: "700" },
});
