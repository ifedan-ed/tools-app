// "Draw on": what a resource is written from, as the website asks it. The
// library is always offered; PubMed and the web only when an administrator
// has turned them on, so nothing can be ticked and refused. Figures (charts,
// flowcharts, labelled diagrams drawn from the model's spec, no picture model)
// are always offered: the server says so (imagesAvailable).
import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/lib/theme";
import type { ResourceOptions, Sources } from "@/lib/resources";
import { Icon } from "./Icon";
import { tap } from "./ui";

export function DrawOn({ value, onChange, options }: { value: Sources; onChange: (s: Sources) => void; options?: ResourceOptions }) {
  const rows: [keyof Sources, string, boolean][] = [
    ["useCorpus", "The clinical library", true],
    ["withPubmed", "PubMed", !!options?.pubmedAvailable],
    ["withWebSearch", "The web", !!options?.webSearchAvailable],
    ["withImages", "Add figures", !!options?.imagesAvailable],
  ];
  return (
    <View style={{ gap: 4 }}>
      <Text style={st.label}>Draw on</Text>
      {rows.filter(([, , shown]) => shown).map(([key, label]) => {
        const on = value[key];
        return (
          <Pressable key={key} onPress={() => { tap(); onChange({ ...value, [key]: !on }); }} style={st.row}
            accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label}>
            <View style={[st.box, on && st.boxOn]}>{on ? <Icon name="check" size={16} color="#ffffff" strokeWidth={3} /> : null}</View>
            <Text style={st.text}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  label: { color: colors.muted, fontSize: 13.5, fontWeight: "700", marginBottom: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.card },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  text: { color: colors.text, fontSize: 16 },
});
