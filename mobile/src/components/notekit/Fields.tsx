// Small fields the note pages share: a date chosen from a month calendar
// (YYYY-MM-DD, as the website's date inputs give it), and a box of text with
// Dictate, which adds what was said on a new line as the website's does.
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Sheet } from "@/components/Sheet";
import { Button, tap, useToast } from "@/components/ui";
import { colors } from "@/lib/theme";
import { useDictation } from "@/lib/useDictation";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};
const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

export function DateField({ label, value, onChange }: { label: string; value: string; onChange: (iso: string) => void }) {
  const [open, setOpen] = useState(false);
  const start = parse(value) || new Date();
  const [month, setMonth] = useState(() => new Date(start.getFullYear(), start.getMonth(), 1));
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(month.getDay()).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const shown = parse(value);
  return (
    <>
      <Pressable onPress={() => { tap(); setOpen(true); }} style={st.field} accessibilityRole="button" accessibilityLabel={`${label}: ${value || "not set"}`}>
        <Icon name="calendar" size={18} color={colors.muted} />
        <Text style={[st.fieldText, !value && { color: colors.subtle }]}>{shown ? shown.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : label}</Text>
        {value ? <Pressable onPress={() => { tap(); onChange(""); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Clear ${label}`}><Icon name="x" size={16} color={colors.muted} /></Pressable> : null}
      </Pressable>
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        <View style={{ padding: 14, gap: 10 }}>
          <View style={st.monthHead}>
            <Pressable onPress={() => { tap(); setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1)); }} style={st.monthBtn} accessibilityRole="button" accessibilityLabel="Previous month"><Icon name="left" size={20} /></Pressable>
            <Text style={st.monthName}>{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</Text>
            <Pressable onPress={() => { tap(); setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1)); }} style={st.monthBtn} accessibilityRole="button" accessibilityLabel="Next month"><Icon name="right" size={20} /></Pressable>
          </View>
          <View style={st.grid}>
            {WEEKDAYS.map((d, i) => <Text key={`w${i}`} style={st.weekday}>{d}</Text>)}
            {cells.map((d, i) => {
              if (d == null) return <View key={`x${i}`} style={st.day} />;
              const day = iso(new Date(month.getFullYear(), month.getMonth(), d));
              const on = day === value;
              return (
                <Pressable key={day} onPress={() => { tap(); onChange(day); setOpen(false); }} style={[st.day, on && st.dayOn]} accessibilityRole="button" accessibilityLabel={day} accessibilityState={{ selected: on }}>
                  <Text style={[st.dayText, on && { color: "#fff" }]}>{d}</Text>
                </Pressable>
              );
            })}
          </View>
          <Button small label="Today" onPress={() => { onChange(iso(new Date())); setOpen(false); }} />
        </View>
      </Sheet>
    </>
  );
}

/** Text with a Dictate button: what is said is transcribed by the server (module as the website's) and added on a new line.
 * A dictation cut off by a kill goes into Scribe's list at the next launch (lib/useDictation.ts `survives`).
 * The Scribe's Hospital Course records through the app-wide recorder instead (components/scribe/TargetMic). */
export function DictateField({ value, onChange, module, placeholder, label, minHeight = 110 }: {
  value: string; onChange: (text: string) => void; module: string; placeholder: string; label: string; minHeight?: number;
}) {
  const toast = useToast();
  const dictation = useDictation((text) => {
    const words = text.trim();
    if (!words) return;
    const before = value.replace(/\s+$/, "");
    onChange(before ? `${before}\n${words}` : words);
  }, (message) => toast(message, { error: true }), { module, what: "dictating", use: "recording", survives: true });
  const recording = dictation.state === "recording";
  return (
    <View style={{ gap: 6 }}>
      <TextInput style={[st.box, { minHeight }]} value={value} onChangeText={onChange} multiline textAlignVertical="top" placeholder={placeholder}
        placeholderTextColor={colors.subtle} accessibilityLabel={label} />
      <View style={{ flexDirection: "row" }}>
        <Button small kind={recording ? "danger" : "quiet"} icon={recording ? "stop" : "mic"} busy={dictation.state === "transcribing"}
          label={recording ? "Stop" : dictation.state === "transcribing" ? "Transcribing" : "Dictate"} onPress={() => (recording ? dictation.finish() : dictation.start())} />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  field: { flexDirection: "row", alignItems: "center", gap: 8, height: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, backgroundColor: colors.card },
  fieldText: { flex: 1, color: colors.text, fontSize: 15 },
  box: { borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 10, fontSize: 15, lineHeight: 21, color: colors.text, backgroundColor: colors.card },
  monthHead: { flexDirection: "row", alignItems: "center" },
  monthBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  monthName: { flex: 1, textAlign: "center", color: colors.text, fontSize: 16.5, fontWeight: "800" },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  weekday: { width: `${100 / 7}%`, textAlign: "center", color: colors.subtle, fontWeight: "700", fontSize: 12.5, paddingVertical: 4 },
  day: { width: `${100 / 7}%`, aspectRatio: 1, alignItems: "center", justifyContent: "center", borderRadius: 999 },
  dayOn: { backgroundColor: colors.primary },
  dayText: { color: colors.text, fontSize: 15.5, fontWeight: "600" },
});
