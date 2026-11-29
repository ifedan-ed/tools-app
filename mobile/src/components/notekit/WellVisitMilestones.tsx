// Milestones, as the website's Well Visit tab has it (public/js/milestones.js):
// an age group's checklist, each milestone Achieved, Not Achieved or left
// unassessed, then a developmental narrative (or a structured list) the
// server writes, with a three-sentence summary on top of it.
import { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery } from "@tanstack/react-query";

import { ModelPicker, useNoteModel } from "@/components/notekit/Encounter";
import { Picker } from "@/components/Sheet";
import { Button, useToast } from "@/components/ui";
import DOMAIN_ICONS from "@/reference/milestone-domains.json";
import BUILT_IN from "@/reference/milestones.json";
import { api } from "@/lib/api";
import {
  ageGroupOptions, allMilestonesYes, blankMilestoneState, clearAllMilestones, generateMilestoneNarrative, generateMilestoneSummary,
  OUTPUT_FORMATS, toggleMilestone, type MilestoneState,
} from "@/lib/notekit/milestoneNarrative";
import { readAloud, stopReading } from "@/lib/notekit/speech";
import { useFeatures } from "@/lib/notekit/features";
import { colors } from "@/lib/theme";

type Data = Record<string, Record<string, string[]>>;
const ICONS = DOMAIN_ICONS as Record<string, { icon: string; css: string }>;

export function WellVisitMilestones({ onCopyToNote }: { onCopyToNote: (narrative: string) => void }) {
  const toast = useToast();
  const features = useFeatures();
  const q = useQuery({ queryKey: ["milestones"], queryFn: () => api.get<{ milestones: Data }>("/milestones-data").then((r) => r.milestones || {}), staleTime: 24 * 3600_000 });
  const data: Data = q.data && Object.keys(q.data).length ? q.data : (BUILT_IN as Data);

  const [patientAge, setPatientAge] = useState("");
  const [patientGender, setPatientGender] = useState("");
  const [ageGroup, setAgeGroup] = useState("");
  const [format, setFormat] = useState<"narrative" | "list">("narrative");
  const [model, setModel, models] = useNoteModel();
  const [state, setState] = useState<MilestoneState>({});
  const [busy, setBusy] = useState(false);
  const [narrative, setNarrative] = useState("");
  const [narrativeModel, setNarrativeModel] = useState("");
  const [summaryCounts, setSummaryCounts] = useState<{ achieved: number; notAchieved: number; notAssessed: number } | null>(null);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [summary, setSummary] = useState("");
  const [reading, setReading] = useState(false);

  const pick = (group: string) => {
    setAgeGroup(group);
    setState(group && data[group] ? blankMilestoneState(data[group]) : {});
    setNarrative(""); setSummary(""); setSummaryCounts(null);
  };

  const byDomain = Object.values(state).reduce<Record<string, string[]>>((acc, m) => { (acc[m.domain] ||= []).push(m.milestone); return acc; }, {});
  const idOf = (domain: string, milestone: string) => Object.keys(state).find((id) => state[id].domain === domain && state[id].milestone === milestone)!;

  const generate = async () => {
    if (!ageGroup) { toast("Select age group", { error: true }); return; }
    const assessed = Object.values(state).filter((m) => m.status !== null);
    if (!assessed.length) { toast("Assess at least one milestone", { error: true }); return; }
    setBusy(true);
    try {
      const r = await generateMilestoneNarrative(state, ageGroup, patientAge, patientGender, format, model);
      if (r.success) {
        setNarrative(r.narrative || ""); setNarrativeModel(r.model || ""); setSummaryCounts(r.summary || null); setSummary("");
        toast("Generated!");
      } else toast(r.error || "Failed", { error: true });
    } catch (e: any) { toast(e.message, { error: true }); }
    setBusy(false);
  };

  const quickSummary = async () => {
    if (!narrative.trim()) { toast("Generate narrative first", { error: true }); return; }
    setSummaryBusy(true);
    try {
      const r = await generateMilestoneSummary(narrative, ageGroup, patientAge, patientGender, model);
      if (r.success) { setSummary(r.summary || ""); toast("Summary generated!"); } else toast(r.error || "Failed", { error: true });
    } catch (e: any) { toast(e.message, { error: true }); }
    setSummaryBusy(false);
  };

  const read = async () => {
    if (reading) { stopReading(); setReading(false); return; }
    setReading(true);
    try { await readAloud(narrative.trim(), () => setReading(false)); } catch (e: any) { setReading(false); toast(e.message, { error: true }); }
  };

  useEffect(() => () => stopReading(), []);

  return (
    <View style={{ gap: 12 }}>
      <View style={st.card}>
        <View style={st.row}>
          <TextInput style={[st.input, { flex: 1 }]} value={patientAge} onChangeText={setPatientAge} placeholder="e.g., 9 months" placeholderTextColor={colors.subtle} accessibilityLabel="Patient age" />
          <Picker label="Gender" value={patientGender} options={[{ value: "", name: "Select" }, { value: "Male", name: "Male" }, { value: "Female", name: "Female" }]} onChange={setPatientGender} />
        </View>
        <Picker label="Age Group" value={ageGroup} options={[{ value: "", name: "Select age group" }, ...ageGroupOptions(data)]} onChange={pick} />
        <Picker label="Output Format" value={format} options={OUTPUT_FORMATS} onChange={(v) => setFormat(v as "narrative" | "list")} />
        <ModelPicker value={model} onChange={setModel} models={models} />
      </View>

      <View style={st.legend}>
        <Text style={st.legendItem}>✓ Achieved</Text>
        <Text style={st.legendItem}>✗ Not Achieved</Text>
        <Text style={st.legendItem}>— Not Assessed (omitted)</Text>
      </View>

      {ageGroup && Object.keys(byDomain).length ? (
        <>
          {Object.entries(byDomain).map(([domain, items]) => (
            <View key={domain} style={st.card}>
              <View style={st.domainHead}>
                <Text style={st.domainIcon}>{ICONS[domain]?.icon || "📋"}</Text>
                <Text style={st.domainTitle}>{domain}</Text>
                <Text style={st.domainBadge}>
                  {items.filter((m) => state[idOf(domain, m)].status).length > 0
                    ? `${items.filter((m) => state[idOf(domain, m)].status === "yes").length}✓ ${items.filter((m) => state[idOf(domain, m)].status === "no").length}✗ / ${items.length}`
                    : `${items.length} items`}
                </Text>
              </View>
              {items.map((milestone) => {
                const id = idOf(domain, milestone);
                const status = state[id].status;
                return (
                  <View key={id} style={st.msRow}>
                    <Text style={st.msText}>{milestone}</Text>
                    <View style={st.msToggle}>
                      <Button small kind={status === "yes" ? "success" : "quiet"} label="✓" onPress={() => setState((s) => toggleMilestone(s, id, "yes"))} />
                      <Button small kind={status === "no" ? "danger" : "quiet"} label="✗" onPress={() => setState((s) => toggleMilestone(s, id, "no"))} />
                    </View>
                  </View>
                );
              })}
            </View>
          ))}

          <View style={st.actionsRow}>
            <Button small label="All Yes" onPress={() => setState(allMilestonesYes)} />
            <Button small label="Clear All" onPress={() => { setState(clearAllMilestones); setNarrative(""); }} />
            <Button small kind="primary" icon="sparkles" label="Generate Narrative" busy={busy} onPress={generate} />
          </View>
        </>
      ) : <Text style={st.empty}>{ageGroup ? "No milestones for this age group." : "Select an age group."}</Text>}

      {narrative ? (
        <View style={st.card}>
          <View style={st.row}>
            <Text style={st.sectionTitle}>Developmental Assessment</Text>
            {narrativeModel ? <Text style={st.modelTag} numberOfLines={1}>{narrativeModel.split("/").pop()}</Text> : null}
          </View>
          {summaryCounts ? (
            <View style={st.summaryBar}>
              <Text style={st.summaryItem}>Achieved: {summaryCounts.achieved}</Text>
              <Text style={st.summaryItem}>Not Yet: {summaryCounts.notAchieved}</Text>
              <Text style={st.summaryItem}>Not Assessed: {summaryCounts.notAssessed} (omitted)</Text>
            </View>
          ) : null}
          <TextInput style={st.output} value={narrative} onChangeText={setNarrative} multiline textAlignVertical="top" accessibilityLabel="Developmental assessment" />
          <View style={st.actionsRow}>
            <Button small kind="primary" icon="copy" label="Copy to Note" onPress={() => { onCopyToNote(narrative); toast("Copied to Visit Note tab"); }} />
            {features.read_aloud ? <Button small icon={reading ? "stop" : "wave"} label={reading ? "Stop" : "Read"} onPress={read} /> : null}
            <Button small icon="sort" label={summary ? "Regenerate Summary" : "3-Sentence Summary"} busy={summaryBusy} onPress={quickSummary} />
          </View>
          {summary ? (
            <View style={st.summaryCard}>
              <Text style={st.sectionTitle}>Quick Summary</Text>
              <TextInput style={st.output} value={summary} onChangeText={setSummary} multiline textAlignVertical="top" accessibilityLabel="Quick summary" />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  input: { height: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, fontSize: 15, color: colors.text },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  legendItem: { color: colors.muted, fontSize: 12.5 },
  domainHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  domainIcon: { fontSize: 16 },
  domainTitle: { flex: 1, color: colors.text, fontSize: 15.5, fontWeight: "800" },
  domainBadge: { color: colors.muted, fontSize: 12, fontWeight: "700" },
  msRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  msText: { flex: 1, color: colors.text, fontSize: 14 },
  msToggle: { flexDirection: "row", gap: 6 },
  actionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  empty: { color: colors.muted, fontSize: 14, textAlign: "center", padding: 20 },
  sectionTitle: { flex: 1, color: colors.text, fontSize: 15.5, fontWeight: "800" },
  modelTag: { color: colors.muted, fontSize: 12, fontWeight: "700", maxWidth: 140 },
  summaryBar: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  summaryItem: { color: colors.muted, fontSize: 12.5, fontWeight: "700" },
  output: { minHeight: 140, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 10, fontSize: 15, lineHeight: 21, color: colors.text },
  summaryCard: { gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
});
