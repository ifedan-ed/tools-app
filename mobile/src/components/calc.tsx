// Pieces the calculator screens share: a number field with its unit, a row of
// choices, the coloured result header, label/value rows and a source line.
// A result's words (the verdict, each value, the source) can be selected in
// part and copied (ReadingText); labels, fields and choices can't.
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { KeyboardScroll } from "@/components/KeyboardRoom";
import { ReadingText } from "@/components/ReadingText";
import { tap } from "@/components/ui";
import { colors, gutter, page } from "@/lib/theme";

/** A calculator page: the header, then its panels in a scroll that stays clear of the keyboard. */
export function CalcScreen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={title} />
      <KeyboardScroll contentContainerStyle={{ ...page, padding: gutter, gap: 12, paddingBottom: 48 }}>
        {children}
      </KeyboardScroll>
    </SafeAreaView>
  );
}

/** A short line under the fields when the input can't be used (out of range, missing). */
export function Hint({ text }: { text: string }) {
  return <Text style={st.hint}>{text}</Text>;
}

/** A typed number, or null when the field is empty or not a number. Accepts a decimal comma. */
export function num(s: string): number | null {
  const v = parseFloat(s.replace(",", "."));
  return Number.isFinite(v) ? v : null;
}

export function Field({ label, a11y, value, onChange, unit, placeholder, keyboard = "decimal-pad", flex = 1 }: {
  label: string; a11y?: string; value: string; onChange: (s: string) => void; unit?: string; placeholder?: string; keyboard?: KeyboardTypeOptions; flex?: number;
}) {
  return (
    <View style={{ flex, gap: 5, minWidth: 0 }}>
      <Text style={st.label} numberOfLines={1}>{label.trim() ? label : "\u00a0"}</Text>
      <View style={st.field}>
        <TextInput style={st.input} value={value} onChangeText={onChange} keyboardType={keyboard} placeholder={placeholder}
          placeholderTextColor={colors.subtle} accessibilityLabel={a11y || label} returnKeyType="done"
          testID={`field-${(a11y || label).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} />
        {unit ? <Text style={st.unit}>{unit}</Text> : null}
      </View>
    </View>
  );
}

export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label?: string; value: T | null; options: [T, string][]; onChange: (v: T) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={st.label}>{label}</Text> : null}
      <View style={st.choices}>
        {options.map(([v, text]) => {
          const on = v === value;
          return (
            <Pressable key={String(v)} onPress={() => { tap(); onChange(v); }} style={[st.choice, on && st.choiceOn]}
              accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Text style={[st.choiceText, on && st.choiceTextOn]}>{text}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Panel({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <View style={st.panel}>
      {title ? <Text style={st.panelTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

/** The verdict in the result's own colour, as the web draws it. */
export function Verdict({ text, sub, color, bg }: { text: string; sub?: string; color: string; bg: string }) {
  return (
    <View style={[st.verdict, { backgroundColor: bg, borderColor: color }]} accessibilityRole="summary">
      <ReadingText selectable style={[st.verdictText, { color }]}>{text}</ReadingText>
      {sub ? <ReadingText selectable style={st.verdictSub}>{sub}</ReadingText> : null}
    </View>
  );
}

export function Row({ k, v, sub, strong, color }: { k: string; v: string; sub?: string; strong?: boolean; color?: string }) {
  return (
    <View style={st.row}>
      <Text style={st.k}>{k}</Text>
      <View style={{ alignItems: "flex-end", flexShrink: 1 }}>
        <ReadingText selectable style={[st.v, strong && st.vStrong, color ? { color } : null]}>{v}</ReadingText>
        {sub ? <ReadingText selectable style={st.sub}>{sub}</ReadingText> : null}
      </View>
    </View>
  );
}

export function Source({ text }: { text: string }) {
  return <ReadingText selectable style={st.source}>{text}</ReadingText>;
}

export const calcStyles = StyleSheet.create({
  fields: { flexDirection: "row", gap: 10 },
});

const st = StyleSheet.create({
  label: { color: colors.text, fontWeight: "800", fontSize: 14 },
  field: { flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg, paddingHorizontal: 12 },
  input: { flex: 1, minWidth: 0, height: 46, fontSize: 17, color: colors.text },
  unit: { color: colors.muted, fontWeight: "700" },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  choice: { minHeight: 40, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, justifyContent: "center" },
  choiceOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  choiceText: { color: colors.text, fontSize: 14.5, fontWeight: "600" },
  choiceTextOn: { color: colors.primaryDark, fontWeight: "800" },
  panel: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 12 },
  panelTitle: { color: colors.text, fontSize: 16.5, fontWeight: "800" },
  verdict: { borderRadius: 12, borderWidth: 1.5, paddingVertical: 12, paddingHorizontal: 14, gap: 3 },
  verdictText: { fontSize: 18, fontWeight: "800" },
  verdictSub: { color: colors.text, fontSize: 14 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 },
  k: { color: colors.muted, fontSize: 14.5, flexShrink: 1 },
  v: { color: colors.text, fontSize: 15.5, fontWeight: "700", textAlign: "right", fontVariant: ["tabular-nums"] },
  vStrong: { color: colors.primary, fontSize: 18 },
  sub: { color: colors.muted, fontSize: 12.5, textAlign: "right" },
  source: { color: colors.subtle, fontSize: 12.5, lineHeight: 17 },
  hint: { color: colors.warnFg, fontSize: 14, fontWeight: "600" },
});
