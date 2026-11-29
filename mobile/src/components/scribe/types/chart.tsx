// Chart Review (precharting), the website's tab (public/js/chartReview.js):
// written from earlier notes, not a recording — the patient's PMH and the
// kind of review, each visit or note (outpatient, subspecialty with the
// specialist and specialty, or ED; pasted or typed, with one-tap Paste) with
// its labs, more labs, and instructions.
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";

import { Icon } from "@/components/Icon";
import { DateField } from "@/components/notekit/Fields";
import { Picker } from "@/components/Sheet";
import { Button, tap } from "@/components/ui";
import { REVIEW_TYPES, VISIT_TYPES, type Visit } from "@/lib/notekit/chartReview";
import { blankVisit, chartDetails, type ChartDetails } from "@/lib/scribe/details";
import { colors } from "@/lib/theme";
import { sc } from "../styles";
import type { SectionCtx, TypeSection } from "./index";

const setChart = (ctx: SectionCtx, patch: Partial<ChartDetails> | ((c: ChartDetails) => Partial<ChartDetails>)) =>
  ctx.edit((cur) => {
    const c = chartDetails(cur);
    return { details: { ...cur.details, chart: { ...c, ...(typeof patch === "function" ? patch(c) : patch) } } };
  });

export const chartSection: TypeSection = {
  noTranscript: true,
  patientFields: (ctx) => (
    <>
      <Text style={sc.label}>PMH</Text>
      <TextInput style={sc.field} value={ctx.draft.patient.pmh || ""} onChangeText={(t) => ctx.edit((cur) => ({ patient: { ...cur.patient, pmh: t } }))}
        placeholder="e.g., hypothyroidism, vitiligo" placeholderTextColor={colors.subtle} accessibilityLabel="PMH" />
      <Picker label="Review Type" value={chartDetails(ctx.draft).type} options={REVIEW_TYPES.map(([value, name]) => ({ value, name }))} onChange={(v) => setChart(ctx, { type: v })} />
    </>
  ),
  body: (ctx) => {
    const c = chartDetails(ctx.draft);
    const setVisit = (i: number, patch: Partial<Visit>) => setChart(ctx, (cur) => ({ visits: cur.visits.map((v, j) => (j === i ? { ...v, ...patch } : v)) }));
    const setLab = (i: number, patch: Partial<ChartDetails["labs"][number]>) => setChart(ctx, (cur) => ({ labs: cur.labs.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
    return (
      <>
        {c.visits.map((v, i) => (
          <View key={i} style={sc.card}>
            <View style={sc.cardHead}>
              <Text style={[sc.title, { flex: 1 }]}>Visit / Note #{i + 1}</Text>
              <Pressable onPress={() => { tap(); setChart(ctx, (cur) => ({ visits: cur.visits.filter((_, j) => j !== i) })); }} hitSlop={8}
                accessibilityRole="button" accessibilityLabel={`Remove visit ${i + 1}`}>
                <Icon name="trash" size={20} color={colors.muted} />
              </Pressable>
            </View>
            <DateField label="Visit date" value={v.date} onChange={(d) => setVisit(i, { date: d })} />
            <Picker label="Type" value={v.type} options={VISIT_TYPES.map(([value, name]) => ({ value, name }))} onChange={(t) => setVisit(i, { type: t as Visit["type"] })} />
            {v.type === "subspecialty" ? (
              <>
                <TextInput style={sc.field} value={v.specialist} onChangeText={(t) => setVisit(i, { specialist: t })} placeholder="Specialist name (if subspecialty)"
                  placeholderTextColor={colors.subtle} accessibilityLabel="Specialist name" />
                <TextInput style={sc.field} value={v.specialty} onChangeText={(t) => setVisit(i, { specialty: t })} placeholder="Specialty (e.g., Endocrinology)"
                  placeholderTextColor={colors.subtle} accessibilityLabel="Specialty" />
              </>
            ) : null}
            <TextInput style={[sc.box, { minHeight: 120 }]} value={v.content} onChangeText={(t) => setVisit(i, { content: t })} multiline
              placeholder="Paste note here..." placeholderTextColor={colors.subtle} accessibilityLabel={`Visit ${i + 1} note`} testID={`visit-note-${i + 1}`} />
            <View style={{ flexDirection: "row" }}>
              <Button small icon="copy" label="Paste" onPress={async () => {
                const text = await Clipboard.getStringAsync().catch(() => "");
                if (text) setVisit(i, { content: v.content.trim() ? `${v.content.trim()}\n${text}` : text });
              }} />
            </View>
            <TextInput style={[sc.box, { minHeight: 64 }]} value={v.labs} onChangeText={(t) => setVisit(i, { labs: t })} multiline
              placeholder="Labs from this visit (optional)" placeholderTextColor={colors.subtle} accessibilityLabel={`Visit ${i + 1} labs`} />
          </View>
        ))}
        <Button small icon="plus" label="Add Visit/Note" onPress={() => setChart(ctx, (cur) => ({ visits: [...cur.visits, blankVisit()] }))} />
        <View style={sc.card}>
          <View style={sc.cardHead}>
            <Text style={[sc.title, { flex: 1 }]}>Additional Labs</Text>
            <Button small icon="plus" label="Add" onPress={() => setChart(ctx, (cur) => ({ labs: [...cur.labs, { date: "", values: "" }] }))} />
          </View>
          {c.labs.map((l, i) => (
            <View key={i} style={{ gap: 6 }}>
              <View style={st.labHead}>
                <View style={{ flex: 1 }}><DateField label="Lab date" value={l.date} onChange={(d) => setLab(i, { date: d })} /></View>
                {c.labs.length > 1 ? (
                  <Pressable onPress={() => { tap(); setChart(ctx, (cur) => ({ labs: cur.labs.filter((_, j) => j !== i) })); }} hitSlop={8}
                    accessibilityRole="button" accessibilityLabel={`Remove lab ${i + 1}`}>
                    <Icon name="trash" size={20} color={colors.muted} />
                  </Pressable>
                ) : null}
              </View>
              <TextInput style={[sc.box, { minHeight: 64 }]} value={l.values} onChangeText={(t) => setLab(i, { values: t })} multiline
                placeholder="Lab results..." placeholderTextColor={colors.subtle} accessibilityLabel={`Lab results ${i + 1}`} />
            </View>
          ))}
        </View>
        <View style={sc.card}>
          <Text style={sc.title}>Instructions (optional)</Text>
          <TextInput style={[sc.box, { minHeight: 80 }]} value={c.instructions} onChangeText={(t) => setChart(ctx, { instructions: t })} multiline
            placeholder="e.g., 'Focus on thyroid management', 'Include medication changes'" placeholderTextColor={colors.subtle} accessibilityLabel="Instructions (optional)" />
        </View>
      </>
    );
  },
  tools: (d) => ({ billing: { noteType: "chart", patientAge: d.patient.age }, nextcloudType: "chart-review" }),
};

const st = StyleSheet.create({
  labHead: { flexDirection: "row", alignItems: "center", gap: 8 },
});
