// Hospital Course, the website's tab (public/js/hospitalCourse.js): written
// from documents, not one recording — the patient's PMH, the Unit, the LOS
// and the Format wanted; the ED note before admission (with its labs), the
// H&P, each progress note (with its type) and the labs by date, and any
// instructions. Each document's Dictate records into that document through
// the app-wide recorder (field:ed, field:hp, field:note:<n>), so it shows on
// the bar and its words land there with the page closed too. The course has
// What's Missing? (the server's questions for the physician).
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Icon } from "@/components/Icon";
import { DateField } from "@/components/notekit/Fields";
import { ReadingText } from "@/components/ReadingText";
import { Picker } from "@/components/Sheet";
import { Button, tap } from "@/components/ui";
import { FORMATS, NOTE_TYPES, SETTINGS } from "@/lib/notekit/hospitalCourse";
import { hospitalDetails, type HospitalDetails } from "@/lib/scribe/details";
import { colors } from "@/lib/theme";
import { sc } from "../styles";
import { TargetMic } from "../TargetMic";
import type { SectionCtx, TypeSection } from "./index";

const setHc = (ctx: SectionCtx, patch: Partial<HospitalDetails> | ((h: HospitalDetails) => Partial<HospitalDetails>)) =>
  ctx.edit((cur) => {
    const h = hospitalDetails(cur);
    return { details: { ...cur.details, hospital: { ...h, ...(typeof patch === "function" ? patch(h) : patch) } } };
  });

function Doc({ title, value, onChange, placeholder, label, mic, onRemove }: {
  title: string; value: string; onChange: (t: string) => void; placeholder: string; label: string; mic: React.ReactNode; onRemove?: () => void;
}) {
  return (
    <>
      <View style={sc.cardHead}>
        <Text style={[sc.title, { flex: 1 }]}>{title}</Text>
        {onRemove ? (
          <Pressable onPress={() => { tap(); onRemove(); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${title}`}>
            <Icon name="trash" size={20} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      <TextInput style={[sc.box, { minHeight: 120 }]} value={value} onChangeText={onChange} multiline placeholder={placeholder}
        placeholderTextColor={colors.subtle} accessibilityLabel={label} />
      <View style={{ flexDirection: "row" }}>{mic}</View>
    </>
  );
}

export const hospitalSection: TypeSection = {
  noTranscript: true,
  patientFields: (ctx) => {
    const h = hospitalDetails(ctx.draft);
    return (
      <>
        <Text style={sc.label}>PMH</Text>
        <TextInput style={sc.field} value={ctx.draft.patient.pmh || ""} onChangeText={(t) => ctx.edit((cur) => ({ patient: { ...cur.patient, pmh: t } }))}
          placeholder="e.g., asthma, obesity" placeholderTextColor={colors.subtle} accessibilityLabel="PMH" />
        <Picker label="Unit" value={h.setting} options={SETTINGS.map(([value, name]) => ({ value, name }))} onChange={(v) => setHc(ctx, { setting: v })} />
        <Text style={sc.label}>LOS (days)</Text>
        <TextInput style={sc.field} value={h.los} onChangeText={(t) => setHc(ctx, { los: t.replace(/[^0-9]/g, "") })} keyboardType="number-pad"
          placeholder="e.g., 3" placeholderTextColor={colors.subtle} accessibilityLabel="LOS (days)" />
        <Picker label="Format" value={h.format} options={FORMATS.map(([value, name]) => ({ value, name }))} onChange={(v) => setHc(ctx, { format: v })} />
      </>
    );
  },
  body: (ctx) => {
    const d = ctx.draft;
    const h = hospitalDetails(d);
    const setNote = (i: number, patch: Partial<HospitalDetails["notes"][number]>) => setHc(ctx, (cur) => ({ notes: cur.notes.map((n, j) => (j === i ? { ...n, ...patch } : n)) }));
    const setLab = (i: number, patch: Partial<HospitalDetails["labs"][number]>) => setHc(ctx, (cur) => ({ labs: cur.labs.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
    return (
      <>
        <View style={sc.card}>
          <Doc title="ED Note (before admission)" value={h.ed.content} onChange={(t) => setHc(ctx, (cur) => ({ ed: { ...cur.ed, content: t } }))}
            placeholder="Paste or type ED note here..." label="ED note" mic={<TargetMic draftId={d.id} target="field:ed" label="Dictate" />} />
          <DateField label="ED date" value={h.ed.date} onChange={(v) => setHc(ctx, (cur) => ({ ed: { ...cur.ed, date: v } }))} />
          <TextInput style={sc.field} value={h.ed.labs} onChangeText={(t) => setHc(ctx, (cur) => ({ ed: { ...cur.ed, labs: t } }))}
            placeholder="ED Labs (e.g., WBC 15, BMP normal...)" placeholderTextColor={colors.subtle} accessibilityLabel="ED labs" />
        </View>
        <View style={sc.card}>
          <Doc title="H&P (Admission Note)" value={h.hp.content} onChange={(t) => setHc(ctx, (cur) => ({ hp: { ...cur.hp, content: t } }))}
            placeholder="Paste or type H&P here..." label="H&P" mic={<TargetMic draftId={d.id} target="field:hp" label="Dictate" />} />
          <DateField label="H&P date" value={h.hp.date} onChange={(v) => setHc(ctx, (cur) => ({ hp: { ...cur.hp, date: v } }))} />
        </View>
        {h.notes.map((n, i) => (
          <View key={i} style={sc.card}>
            <Doc title={`Progress Note #${i + 1}`} value={n.content} onChange={(t) => setNote(i, { content: t })} placeholder="Paste or type note..."
              label={`Progress note ${i + 1}`} mic={<TargetMic draftId={d.id} target={`field:note:${i}`} label="Dictate" />}
              onRemove={() => setHc(ctx, (cur) => ({ notes: cur.notes.filter((_, j) => j !== i) }))} />
            <DateField label="Note date" value={n.date} onChange={(v) => setNote(i, { date: v })} />
            <Picker label="Type" value={n.type} options={NOTE_TYPES.map(([value, name]) => ({ value, name }))} onChange={(v) => setNote(i, { type: v })} />
          </View>
        ))}
        <Button small icon="plus" label="Add Progress Note" onPress={() => setHc(ctx, (cur) => ({ notes: [...cur.notes, { date: "", type: "progress-attending", content: "" }] }))} />
        <View style={sc.card}>
          <View style={sc.cardHead}>
            <Text style={[sc.title, { flex: 1 }]}>Labs</Text>
            <Button small icon="plus" label="Add" onPress={() => setHc(ctx, (cur) => ({ labs: [...cur.labs, { date: "", values: "" }] }))} />
          </View>
          {h.labs.map((l, i) => (
            <View key={i} style={{ gap: 6 }}>
              <View style={st.labHead}>
                <View style={{ flex: 1 }}><DateField label="Lab date" value={l.date} onChange={(v) => setLab(i, { date: v })} /></View>
                {h.labs.length > 1 ? (
                  <Pressable onPress={() => { tap(); setHc(ctx, (cur) => ({ labs: cur.labs.filter((_, j) => j !== i) })); }} hitSlop={8}
                    accessibilityRole="button" accessibilityLabel={`Remove lab ${i + 1}`}>
                    <Icon name="trash" size={20} color={colors.muted} />
                  </Pressable>
                ) : null}
              </View>
              <TextInput style={[sc.box, { minHeight: 64 }]} value={l.values} onChangeText={(t) => setLab(i, { values: t })} multiline
                placeholder="e.g., WBC 12.5, H/H 10.2/31, BMP: Na 138, K 3.5, BUN 11, Cr 0.5" placeholderTextColor={colors.subtle} accessibilityLabel={`Lab results ${i + 1}`} />
            </View>
          ))}
        </View>
        <View style={sc.card}>
          <Text style={sc.title}>Additional Instructions (optional)</Text>
          <TextInput style={[sc.box, { minHeight: 80 }]} value={h.instructions} onChangeText={(t) => setHc(ctx, { instructions: t })} multiline
            placeholder="e.g., 'Focus on respiratory course', 'Patient was transferred from outside hospital'" placeholderTextColor={colors.subtle}
            accessibilityLabel="Additional Instructions (optional)" />
        </View>
      </>
    );
  },
  noteTitle: (d) => {
    const used = hospitalDetails(d).formatUsed;
    const name = FORMATS.find(([v]) => v === used)?.[1];
    return name && used !== "auto" ? `Hospital Course · ${name}` : "Hospital Course";
  },
  afterNote: (ctx) => {
    const missing = hospitalDetails(ctx.draft).missing;
    return missing ? (
      <View style={st.missing}>
        <Text style={st.missingTitle}>What&apos;s missing</Text>
        <ReadingText selectable style={st.missingText}>{missing}</ReadingText>
      </View>
    ) : null;
  },
  whatsMissing: true,
  tools: (d) => ({ billing: { noteType: "hospital", patientAge: d.patient.age, visitType: hospitalDetails(d).setting }, nextcloudType: "hospital-course" }),
};

const st = StyleSheet.create({
  labHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  missing: { backgroundColor: colors.warnBg, borderRadius: 12, padding: 12, gap: 4 },
  missingTitle: { color: colors.warnFg, fontWeight: "800", fontSize: 14 },
  missingText: { color: colors.warnFg, fontSize: 14, lineHeight: 20 },
});
