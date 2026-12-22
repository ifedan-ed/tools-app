// Review of systems or the physical examination, as on the website's note
// pages: each shown system is WNL / Normal, Abnormal (with what was found) or
// Not reviewed / Not examined, pressed again to clear. Fill blanks, Clear and
// Add system for one the chief complaint didn't call for.
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { Confirm } from "@/components/Confirm";
import { Icon } from "@/components/Icon";
import { Sheet } from "@/components/Sheet";
import { Button, tap } from "@/components/ui";
import { hasFinding, setAll, toggleStatus, type Status, type System, type SystemsData } from "@/lib/notekit/systems";
import { colors } from "@/lib/theme";

type Labels = { wnl: string; abnormal: string; notrev: string };

export function SystemsEditor({ title, systems, all, data, labels, onChange }: {
  title: string; systems: System[]; all: System[]; data: SystemsData; labels: Labels;
  onChange: (data: SystemsData, systems: System[]) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [clearing, setClearing] = useState(false);
  const entered = systems.filter((s) => hasFinding(data, s.key)).length;
  const clearLabel = "Clear " + title.toLowerCase();
  const missing = all.filter((s) => !systems.some((x) => x.key === s.key));
  const press = (key: string, status: Status) => { tap(); onChange(toggleStatus(data, key, status), systems); };
  return (
    <View style={st.card}>
      <Text style={st.title} accessibilityRole="header">{title}</Text>
      <View style={st.head}>
        <Button small label={`${labels.wnl} for blanks`} style={st.fill} disabled={entered === systems.length}
          onPress={() => onChange(setAll(data, systems, "wnl"), systems)} />
        <Button small label="Clear" accessibilityLabel={clearLabel} style={st.clear}
          disabled={!entered} onPress={() => setClearing(true)} />
      </View>
      <Confirm open={clearing} title={clearLabel + "?"} message="This removes the selected statuses and typed findings in this section only."
        destructive confirmLabel="Clear" onCancel={() => setClearing(false)}
        onConfirm={() => { setClearing(false); onChange(setAll(data, systems, ""), systems); }} />
      {systems.map((sys) => {
        const status = (data[`${sys.key}_status`] || "") as Status;
        return (
          <View key={sys.key} style={st.row}>
            <Text style={st.name}>{sys.label}</Text>
            <Text style={st.detail}>{sys.detail}</Text>
            <View style={st.buttons}>
              {(["wnl", "abnormal", "notrev"] as const).map((s) => (
                <Pressable key={s} onPress={() => press(sys.key, s)} style={[st.status, status === s && STATUS_ON[s]]}
                  accessibilityRole="button" accessibilityState={{ selected: status === s }} accessibilityLabel={`${sys.label}: ${labels[s]}`}>
                  <Text style={[st.statusText, status === s && { color: STATUS_TEXT[s] }]}>{labels[s]}</Text>
                </Pressable>
              ))}
            </View>
            {status === "abnormal" ? (
              <TextInput style={st.note} value={data[`${sys.key}_note`] || ""} placeholder="Describe..." placeholderTextColor={colors.subtle}
                onChangeText={(t) => onChange({ ...data, [`${sys.key}_note`]: t }, systems)} accessibilityLabel={`${sys.label} finding`} />
            ) : null}
          </View>
        );
      })}
      {missing.length ? (
        <Pressable onPress={() => { tap(); setAdding(true); }} style={st.add} accessibilityRole="button" accessibilityLabel={`Add a system to ${title}`}>
          <Icon name="plus" size={18} color={colors.primary} />
          <Text style={st.addText}>Add system</Text>
        </Pressable>
      ) : null}
      <Sheet open={adding} title="Add system" onClose={() => setAdding(false)} tall={missing.length > 6}>
        <ScrollView contentContainerStyle={{ paddingVertical: 6, paddingBottom: 20 }}>
          {missing.map((s) => (
            <Pressable key={s.key} style={st.option} accessibilityRole="button" accessibilityLabel={s.label}
              onPress={() => { tap(); setAdding(false); onChange(data, [...systems, s]); }}>
              <Text style={st.optionName}>{s.label}</Text>
              <Text style={st.detail}>{s.detail}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const STATUS_ON = {
  wnl: { backgroundColor: colors.okSoft, borderColor: colors.ok },
  abnormal: { backgroundColor: colors.dangerSoft, borderColor: colors.danger },
  notrev: { backgroundColor: colors.bg, borderColor: colors.subtle },
};
const STATUS_TEXT = { wnl: "#047857", abnormal: colors.dangerFg, notrev: colors.muted };

const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 10 },
  head: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { color: colors.text, fontSize: 16.5, fontWeight: "800" },
  fill: { flex: 1, minHeight: 44 },
  clear: { minHeight: 44 },
  row: { gap: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  name: { color: colors.text, fontSize: 15, fontWeight: "700" },
  detail: { color: colors.muted, fontSize: 12.5 },
  buttons: { flexDirection: "row", gap: 6 },
  status: { flex: 1, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center", padding: 4 },
  statusText: { color: colors.muted, fontSize: 13.5, fontWeight: "700", textAlign: "center", flexShrink: 1 },
  note: { minHeight: 42, borderRadius: 10, borderWidth: 1, borderColor: colors.dangerBd, paddingHorizontal: 10, fontSize: 15, color: colors.text, backgroundColor: colors.card },
  add: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  addText: { color: colors.primary, fontWeight: "700", fontSize: 15 },
  option: { paddingHorizontal: 18, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 2 },
  optionName: { color: colors.text, fontSize: 16, fontWeight: "600" },
});
