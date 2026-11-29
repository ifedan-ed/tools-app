// By Visit Age, as the website's Well Visit tab shows it (public/js/
// wellVisit.js renderVisitPanel): billing codes, what's due at this visit —
// measurements, vaccines, screens, oral health — expected growth and
// feeding, expected reflexes, the BMI classification table, any note, and
// anticipatory guidance for this age. Reference content: nothing here calls
// the server. Given/Refused/Deferred and Done/Refused/Not Due are kept on
// the phone, as the website keeps them in localStorage.
import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { Picker } from "@/components/Sheet";
import { Button, useToast } from "@/components/ui";
import {
  BMI_CLASSIFICATION, clearVisit, copyVisitToNoteLines, reflexStatusColor, setVisitStatusNote, statusKey, toggleVisitStatus,
  VISITS_BY_ERA, visitDetail, type StatusItem, type VisitStatuses,
} from "@/lib/wellVisitByVisit";
import { colors } from "@/lib/theme";

const STORAGE_KEY = "pa:wellVisitStatuses";
const VACCINE_STATUSES = ["Given", "Refused", "Deferred", "Already Done"];
const SCREEN_STATUSES = ["Done", "Refused", "Not Due / N/A"];
const STATUS_COLOR: Record<string, string> = { Given: colors.ok, Done: colors.ok, Refused: colors.danger, Deferred: colors.subtle, "Not Due / N/A": colors.subtle, "Already Done": colors.primary };

function StatusRow({ visitId, itemKey, label, detail, statuses, options, onChange }: {
  visitId: string; itemKey: string; label: string; detail?: string; statuses: VisitStatuses; options: string[]; onChange: (statuses: VisitStatuses) => void;
}) {
  const key = statusKey(visitId, itemKey);
  const current = statuses[key]?.status || "";
  const note = statuses[key]?.note || "";
  return (
    <View style={st.statusRow}>
      <Text style={st.statusLabel}>{label}{detail ? <Text style={st.statusDetail}> — {detail}</Text> : null}</Text>
      <View style={st.statusBtns}>
        {options.map((opt) => {
          const on = current === opt;
          const color = STATUS_COLOR[opt] || colors.primary;
          return (
            <Button key={opt} small label={opt} style={on ? { backgroundColor: color, borderColor: color } : undefined}
              onPress={() => onChange(toggleVisitStatus(statuses, key, opt))} />
          );
        })}
      </View>
      {current ? (
        <TextInput style={st.noteInput} value={note} onChangeText={(t) => onChange(setVisitStatusNote(statuses, key, t))}
          placeholder="Notes…" placeholderTextColor={colors.subtle} accessibilityLabel={`${label} notes`} />
      ) : null}
    </View>
  );
}

function ScreenSection({ title, items, visitId, statuses, onChange }: { title: string; items: StatusItem[]; visitId: string; statuses: VisitStatuses; onChange: (s: VisitStatuses) => void }) {
  if (!items.length) return null;
  return (
    <View style={st.section}>
      <Text style={st.sectionTitle}>{title}</Text>
      {items.map((item) => (
        <View key={item.key} style={st.screenItem}>
          <Text style={[st.badge, item.status === "dot" ? st.badgeDot : item.status === "range" ? st.badgeRange : st.badgeRisk]}>{item.statusText}</Text>
          <StatusRow visitId={visitId} itemKey={item.key} label={item.label} statuses={statuses} options={SCREEN_STATUSES} onChange={onChange} />
        </View>
      ))}
    </View>
  );
}

export function WellVisitByVisit({ visitId, onVisitChange, onCopyToNote }: {
  visitId: string; onVisitChange: (id: string) => void;
  /** "Copy to Visit Note": append these vaccine/screening lines, as the website's button does. */
  onCopyToNote: (lines: { vaccines: string[]; screenings: string[] }) => void;
}) {
  const toast = useToast();
  const [statuses, setStatuses] = useState<VisitStatuses>({});
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((raw) => { if (raw) try { setStatuses(JSON.parse(raw)); } catch { /* corrupt, start fresh */ } }).catch(() => {});
  }, []);
  const update = (next: VisitStatuses) => { setStatuses(next); AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {}); };

  const detail = visitDetail(visitId);
  const options = VISITS_BY_ERA.flatMap((g) => g.visits.map((v) => ({ value: v.id, name: v.label, about: g.label })));

  return (
    <View style={{ gap: 12 }}>
      <Picker label="Select Visit Age" value={visitId} options={options} onChange={onVisitChange} />
      {!detail ? <Text style={st.empty}>No data for this visit.</Text> : (
        <>
          {detail.codes ? (
            <View style={st.section}>
              <Text style={st.sectionTitle}>Billing Codes</Text>
              <View style={st.billingRow}>
                <Text style={st.code}>ICD-10 {detail.codes.icd10}</Text>
                <Text style={st.code}>CPT {detail.codes.cpt}</Text>
              </View>
              <Text style={st.billingDesc}>{detail.codes.description}</Text>
            </View>
          ) : null}

          {detail.measurements.length ? (
            <View style={st.section}>
              <Text style={st.sectionTitle}>Measurements</Text>
              <View style={st.chipRow}>
                {detail.measurements.map((m) => <Text key={m} style={st.chip}>{m}{detail.measurementsRange.has(m) ? " (range)" : ""}</Text>)}
              </View>
            </View>
          ) : null}

          {detail.vaccines.length ? (
            <View style={st.section}>
              <Text style={st.sectionTitle}>Vaccines Due</Text>
              {detail.vaccines.map((v) => (
                <View key={v.key} style={st.vaxItem}>
                  <Text style={st.vaxName}>{v.fullName}{v.dose ? ` — Dose ${v.dose}` : ""}</Text>
                  {v.notes ? <Text style={st.vaxNote}>{v.notes}</Text> : null}
                  <StatusRow visitId={visitId} itemKey={v.key} label="" statuses={statuses} options={VACCINE_STATUSES} onChange={update} />
                </View>
              ))}
            </View>
          ) : null}

          <ScreenSection title="Sensory Screens" items={detail.sensory} visitId={visitId} statuses={statuses} onChange={update} />
          <ScreenSection title="Developmental / Behavioral Screens" items={detail.developmental} visitId={visitId} statuses={statuses} onChange={update} />
          <ScreenSection title="Labs & Procedures" items={detail.procedures} visitId={visitId} statuses={statuses} onChange={update} />
          <ScreenSection title="Oral Health" items={detail.oralHealth} visitId={visitId} statuses={statuses} onChange={update} />

          {detail.growth ? (
            <View style={st.section}>
              <Text style={st.sectionTitle}>Expected Growth</Text>
              {detail.growth.weight ? <Text style={st.growthItem}>Weight — {detail.growth.weight}</Text> : null}
              {detail.growth.length ? <Text style={st.growthItem}>Length/Height — {detail.growth.length}</Text> : null}
              {detail.growth.headCirc ? <Text style={st.growthItem}>Head Circumference — {detail.growth.headCirc}</Text> : null}
              {detail.growth.feeding?.length ? (
                <>
                  <Text style={[st.sectionTitle, { marginTop: 8 }]}>Feeding &amp; Nutrition Guidance</Text>
                  {detail.growth.feeding.map((f, i) => <Text key={i} style={st.bullet}>•  {f}</Text>)}
                </>
              ) : null}
            </View>
          ) : null}

          {detail.reflexes?.reflexes.length ? (
            <View style={st.section}>
              <Text style={st.sectionTitle}>Expected Reflexes</Text>
              {detail.reflexes.intro ? <Text style={st.reflexIntro}>{detail.reflexes.intro}</Text> : null}
              {detail.reflexes.reflexes.map((r, i) => (
                <View key={i} style={st.reflexRow}>
                  <View style={st.reflexHead}>
                    <Text style={st.reflexName}>{r.name}</Text>
                    <Text style={[st.reflexStatus, { color: reflexStatusColor(r.status) }]}>{r.status}</Text>
                  </View>
                  <Text style={st.reflexNote}>{r.note}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {detail.showBmiTable ? (
            <View style={st.section}>
              <Text style={st.sectionTitle}>BMI / Weight Classification (AAP 2023)</Text>
              {BMI_CLASSIFICATION.categories.map((c) => (
                <View key={c.label} style={[st.bmiRow, { borderLeftColor: c.color }]}>
                  <Text style={st.bmiLabel}>{c.label}</Text>
                  <Text style={st.bmiRange}>{c.range}</Text>
                  <Text style={st.bmiAction}>{c.action}</Text>
                </View>
              ))}
              <Text style={st.bmiNote}>{BMI_CLASSIFICATION.notes}</Text>
            </View>
          ) : null}

          {detail.guidance.length ? (
            <View style={st.section}>
              <Text style={st.sectionTitle}>Anticipatory Guidance</Text>
              {detail.guidance.map((g, i) => <Text key={i} style={st.bullet}>•  {g}</Text>)}
            </View>
          ) : null}

          {detail.notes ? <Text style={st.notesBox}>{detail.notes}</Text> : null}

          <View style={st.actions}>
            <Button small kind="primary" icon="download" label="Copy to Visit Note" onPress={() => {
              const lines = copyVisitToNoteLines(statuses, detail);
              if (!lines.vaccines.length && !lines.screenings.length) { toast("No statuses selected yet. Tap Given/Done/etc on each item first.", { error: true }); return; }
              onCopyToNote(lines);
              toast("Visit statuses copied to Visit Note tab");
            }} />
            <Button small kind="danger" icon="reset" label="Clear This Visit" onPress={() => { update(clearVisit(statuses, visitId)); toast("Visit statuses cleared"); }} />
          </View>
        </>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  empty: { color: colors.muted, fontSize: 14.5, textAlign: "center", padding: 20 },
  section: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 },
  sectionTitle: { color: colors.text, fontSize: 15.5, fontWeight: "800" },
  billingRow: { flexDirection: "row", gap: 10 },
  code: { color: colors.primary, fontWeight: "800", fontSize: 13.5 },
  billingDesc: { color: colors.muted, fontSize: 13 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderRadius: 999, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, paddingVertical: 5, color: colors.text, fontSize: 13 },
  vaxItem: { gap: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  vaxName: { color: colors.text, fontSize: 14.5, fontWeight: "700" },
  vaxNote: { color: colors.muted, fontSize: 12.5 },
  statusRow: { gap: 6 },
  statusLabel: { color: colors.text, fontSize: 14, fontWeight: "600" },
  statusDetail: { color: colors.muted, fontWeight: "400" },
  statusBtns: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  noteInput: { height: 38, borderRadius: 8, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, fontSize: 13.5, color: colors.text },
  screenItem: { gap: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  badge: { alignSelf: "flex-start", fontSize: 11, fontWeight: "800", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  badgeDot: { backgroundColor: colors.primarySoft, color: colors.primary },
  badgeRange: { backgroundColor: colors.okSoft, color: colors.ok },
  badgeRisk: { backgroundColor: colors.warnBg, color: colors.warnFg },
  growthItem: { color: colors.text, fontSize: 13.5 },
  bullet: { color: colors.text, fontSize: 13.5, lineHeight: 19 },
  reflexIntro: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
  reflexRow: { gap: 2, paddingTop: 6 },
  reflexHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  reflexName: { color: colors.text, fontSize: 14, fontWeight: "700" },
  reflexStatus: { fontSize: 11.5, fontWeight: "700" },
  reflexNote: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
  bmiRow: { borderLeftWidth: 4, paddingLeft: 8, gap: 1 },
  bmiLabel: { color: colors.text, fontSize: 13.5, fontWeight: "800" },
  bmiRange: { color: colors.muted, fontSize: 12.5 },
  bmiAction: { color: colors.text, fontSize: 12.5 },
  bmiNote: { color: colors.muted, fontSize: 11.5, marginTop: 4 },
  notesBox: { backgroundColor: colors.warnBg, color: colors.warnFg, borderRadius: 10, padding: 10, fontSize: 13.5 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
