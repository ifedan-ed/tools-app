// Which slide of a deck a change is for, on the phone (the website's
// Modify list, public/js/resourceEdits.js): every slide in drawing order,
// "1 · Title", "2 · …", read from the deck (GET /my-resources/{id}/edits),
// so a slide can be picked whether or not its pages could be drawn. A
// slide's marks sit beside its number: "Changed" (it differs from what the
// edited copy was made from) and "!" (the layout check still finds a fault
// on it). The chosen slide's fault line and Fix it are the screen's.
import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/lib/theme";
import { slideLabel, type ResourceEdits } from "@/lib/resources";
import { tap } from "./ui";

export function SlidePicker({ edits, value, onChange }: { edits: ResourceEdits; value: number | null; onChange: (slide: number) => void }) {
  return (
    <View style={st.list} accessibilityRole="radiogroup" accessibilityLabel="Slide">
      {edits.slides.map(({ slide }) => {
        const on = slide === value;
        const changed = edits.changed.includes(slide);
        const flagged = edits.flags.some((f) => f.slide === slide);
        const label = slideLabel(edits, slide);
        return (
          <Pressable key={slide} onPress={() => { if (!on) { tap(); onChange(slide); } }} style={[st.row, on && st.rowOn]}
            accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on}
            accessibilityLabel={label + (changed ? ", changed" : "") + (flagged ? ", needs fixing" : "")}>
            <Text style={[st.text, on && st.textOn]} numberOfLines={1}>{label}</Text>
            {changed ? <Text style={st.changed}>Changed</Text> : null}
            {flagged ? <View style={st.flag}><Text style={st.flagText}>!</Text></View> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const st = StyleSheet.create({
  list: { borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowOn: { backgroundColor: colors.primarySoft },
  text: { flex: 1, color: colors.text, fontSize: 15 },
  textOn: { fontWeight: "700" },
  changed: { color: "#166534", backgroundColor: colors.okSoft, fontSize: 12, fontWeight: "700", paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, overflow: "hidden" },
  flag: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.amber, alignItems: "center", justifyContent: "center" },
  flagText: { color: "#ffffff", fontSize: 11, fontWeight: "800" },
});
