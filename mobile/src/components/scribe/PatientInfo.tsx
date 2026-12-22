// PATIENT INFO, in the website's words: the patient label, Age, Gender (Male
// | Female, with Other on Sick Visit and ED — "Non-binary/Other"; tapping the
// chosen one clears it, as the website's "Select"), the HPI's Setting,
// Dictation HPI's "Generate as" and SOAP Note's "Generate", the Chief
// Complaint where the note needs one, each type's own fields, and the Model
// (shown when the server offers two or more; kept per type). It stays open
// while recording, so details can be filled in while the family talks. A
// required field keeps its label while typing so controls below do not jump.
import { forwardRef, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";

import { genderOptions, noteType, SETTINGS, type Setting } from "@/lib/noteTypes";
import type { Model } from "@/lib/notekit/requests";
import type { Draft, Patient } from "@/lib/scribe/drafts";
import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { Sheet } from "../Sheet";
import { Segmented, tap } from "../ui";
import { sc } from "./styles";

export type PatientInfoHandle = { focus: (field: "cc" | "age" | "label") => void; blur: () => void };

export const PatientInfo = forwardRef<PatientInfoHandle, {
  draft: Draft; saveText: string; onPatient: (p: Partial<Patient>) => void; onLabel: (label: string) => void; onVariant: (v: string) => void;
  models: Model[]; defaultModel?: string; model: string; onModel: (m: string) => void; onOpenTaken?: () => void;
  ccPlaceholder?: string; children?: ReactNode; hideAge?: boolean; agePlaceholder?: string; onFieldEditing?: (editing: boolean) => void;
}>(function PatientInfo({ draft, saveText, onPatient, onLabel, onVariant, models, defaultModel, model, onModel, onOpenTaken, ccPlaceholder, children, hideAge, agePlaceholder, onFieldEditing }, ref) {
  const def = noteType(draft.type);
  const p = draft.patient;
  const cc = useRef<TextInput>(null);
  const age = useRef<TextInput>(null);
  const label = useRef<TextInput>(null);
  const [active, setActive] = useState("");
  const { width, fontScale } = useWindowDimensions();
  const enter = (field: string) => { setActive(field); onFieldEditing?.(!!field); };
  useImperativeHandle(ref, () => ({
    focus: (f) => (f === "cc" ? cc : f === "age" ? age : label).current?.focus(),
    blur: () => { for (const field of [cc, age, label]) if (field.current?.isFocused()) field.current.blur(); },
  }));
  const needCc = def.needs === "cc" && !p.cc.trim();
  const needAge = def.needs === "age" && !p.age.trim();
  const hpiSetting = draft.type === "encounter" || (draft.type === "dictation" && (draft.variant || "hpi") === "hpi");
  return (
    <View style={sc.card} testID="patient-info">
      <View style={sc.cardHead}>
        <Text style={sc.cap}>Patient info</Text>
        <Text style={sc.capRight}>{saveText}</Text>
      </View>
      <View style={[sc.field, st.labelField, active === "label" && sc.fieldFocused]}>
        <Icon name="flag" size={18} color={colors.muted} />
        <TextInput ref={label} style={st.labelInput} value={draft.label} onChangeText={onLabel}
          placeholder={width / fontScale < 540 ? "Patient label (optional)" : def.labelPlaceholder}
          onFocus={() => enter("label")} onBlur={() => enter("")}
          placeholderTextColor={colors.subtle} accessibilityLabel="Patient label" returnKeyType="next" />
      </View>
      {draft.labelTaken ? (
        <Text style={st.taken}>
          You already have an encounter called “{draft.labelTaken}”. Use another label, or open that one.{" "}
          {onOpenTaken ? <Text style={st.link} onPress={() => { tap(); onOpenTaken(); }} accessibilityRole="link">Open it</Text> : null}
        </Text>
      ) : null}
      {hideAge ? null : (
        <>
          <Text style={sc.label}>{def.needs === "age" ? "Age (required)" : "Age"}</Text>
          <TextInput ref={age} style={[sc.field, needAge && sc.fieldNeeded, active === "age" && sc.fieldFocused]} value={p.age} onChangeText={(t) => onPatient({ age: t })}
            onFocus={() => enter("age")} onBlur={() => enter("")}
            placeholder={agePlaceholder || def.agePlaceholder} placeholderTextColor={colors.subtle} accessibilityLabel="Age" />
        </>
      )}
      <Text style={sc.label}>Gender</Text>
      <Segmented value={p.gender} onChange={(g) => onPatient({ gender: g })} options={genderOptions(def.genders)} clearable />
      {def.needs === "cc" ? (
        <>
          <Text style={sc.label}>Chief Complaint (required)</Text>
          <TextInput ref={cc} style={[sc.field, needCc && sc.fieldNeeded, active === "cc" && sc.fieldFocused]} value={p.cc} onChangeText={(t) => onPatient({ cc: t })}
            onFocus={() => enter("cc")} onBlur={() => enter("")} testID="chief-complaint"
            placeholder={ccPlaceholder || (draft.type === "ed" ? "e.g., abdominal pain, head injury, fever in infant" : "e.g., fever, ear pain, cough")}
            placeholderTextColor={colors.subtle} accessibilityLabel="Chief complaint" />
        </>
      ) : null}
      {hpiSetting ? (
        <>
          <Text style={sc.label}>Setting</Text>
          <Segmented<Setting> value={p.setting} onChange={(s) => onPatient({ setting: s })} options={SETTINGS} />
        </>
      ) : null}
      {def.variants ? (
        <>
          <Text style={sc.label}>{draft.type === "dictation" ? "Generate as" : "Generate"}</Text>
          <Segmented value={draft.variant || def.variants[0].id} onChange={onVariant} options={def.variants.map((v) => [v.id, v.label, v.full])} compact />
        </>
      ) : null}
      {children}
      <ModelRow models={models} defaultModel={defaultModel} value={model} onChange={onModel} />
    </View>
  );
});

/** The note's model, a row that opens the list: shown only when the server offers more than one. */
export function ModelRow({ models, defaultModel, value, onChange }: { models: Model[]; defaultModel?: string; value: string; onChange: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  if (models.length < 2) return null;
  const dflt = models.find((m) => m.id === defaultModel) || models[0];
  const current = value ? models.find((m) => m.id === value) : null;
  const shown = current ? current.name : `Default (${dflt?.name || "server"})`;
  const options = [{ id: "", name: `Default (${dflt?.name || "server"})` }, ...models];
  return (
    <>
      <Pressable onPress={() => { tap(); setOpen(true); }} style={st.modelRow} accessibilityRole="button" accessibilityLabel={`Model: ${shown}`}>
        <Text style={st.modelLabel}>Model</Text>
        <Text style={st.modelValue} numberOfLines={1}>{shown}</Text>
        <Icon name="right" size={18} color={colors.subtle} />
      </Pressable>
      <Sheet open={open} title="Model" onClose={() => setOpen(false)}>
        <ScrollView contentContainerStyle={{ paddingVertical: 6, paddingBottom: 20 }}>
          {options.map((m) => {
            const on = (m.id || "") === (value || "");
            return (
              <Pressable key={m.id || "default"} onPress={() => { tap(); onChange(m.id); setOpen(false); }} style={[sc.sheetRow, on && { backgroundColor: colors.primarySoft }]}
                accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={m.name}>
                <Text style={[sc.sheetText, on && { color: colors.primary }]}>{m.name}</Text>
                {on ? <Icon name="check" size={20} color={colors.primary} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </Sheet>
    </>
  );
}

const st = StyleSheet.create({
  labelField: { flexDirection: "row", alignItems: "center", gap: 10 },
  labelInput: { flex: 1, minHeight: 46, fontSize: 16, color: colors.text },
  taken: { color: colors.dangerFg, fontSize: 13.5, lineHeight: 19, marginTop: -4 },
  link: { color: colors.primary, fontWeight: "700", textDecorationLine: "underline" },
  modelRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: 2, paddingTop: 6 },
  modelLabel: { color: colors.text, fontSize: 15.5, fontWeight: "700" },
  modelValue: { flex: 1, textAlign: "right", color: colors.muted, fontSize: 15 },
});
