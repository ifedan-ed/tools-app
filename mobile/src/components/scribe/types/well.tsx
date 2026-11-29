// Well Visit, the website's tab (public/js/wellVisit.js, shadess.js,
// milestones.js): its subtabs — By Visit Age, Milestones, Lincoln, SSHADESS
// (12 years and older) and the Note — each the native panel the form had,
// unchanged. The panels stay mounted while another is shown, as the website's
// one page keeps them. On the Note: the visit age (needed), gender, note
// style, vitals, the encounter (Listen In), screenings and vaccines, the
// SSHADESS and Milestones carry-overs, the review of systems and exam, and the
// diagnoses. SSHADESS's own Listen In records into SSHADESS.
import { useSyncExternalStore } from "react";
import { ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { DxPicker } from "@/components/notekit/DxPicker";
import { SystemsEditor } from "@/components/notekit/SystemsEditor";
import { WellVisitByVisit } from "@/components/notekit/WellVisitByVisit";
import { WellVisitLincoln } from "@/components/notekit/WellVisitLincoln";
import { WellVisitMilestones } from "@/components/notekit/WellVisitMilestones";
import { WellVisitShadess } from "@/components/notekit/WellVisitShadess";
import { Chip, Segmented } from "@/components/ui";
import { PE_SYSTEMS, ROS_SYSTEMS } from "@/lib/notekit/systems";
import { shadessOf, wellOf } from "@/lib/scribe/details";
import { colors } from "@/lib/theme";
import { SSHADESS_VISITS } from "@/lib/wellVisitByVisit";
import { sc } from "../styles";
import { TargetMic } from "../TargetMic";
import type { SectionCtx, TypeSection } from "./index";

export type WellTab = "byvisit" | "milestones" | "lincoln" | "shadess" | "note";
const TABS: [WellTab, string][] = [["byvisit", "By Visit Age"], ["milestones", "Milestones"], ["lincoln", "Lincoln"], ["shadess", "SSHADESS (12+)"], ["note", "Note"]];

// Which subtab each Well Visit page shows (memory only: the page opens on the Note).
const tabs = new Map<string, WellTab>();
const listeners = new Set<() => void>();
export function setWellTab(id: string, tab: WellTab) {
  tabs.set(id, tab);
  listeners.forEach((l) => l());
}
export function useWellTab(id: string): WellTab {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => tabs.get(id) || "note", () => tabs.get(id) || "note");
}

const setWell = (ctx: SectionCtx, patch: Record<string, unknown>) =>
  ctx.edit((cur) => ({ details: { ...cur.details, well: { ...wellOf(cur), ...patch } } }));
const appendLines = (existing: string, added: string[]) => (existing.trim() ? `${existing.trim()}\n${added.join("\n")}` : added.join("\n"));

function Tabs(ctx: SectionCtx) {
  const tab = useWellTab(ctx.draft.id);
  const w = wellOf(ctx.draft);
  const teen = SSHADESS_VISITS.includes(w.visitId);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.tabs} style={{ flexGrow: 0, marginHorizontal: -16 }}>
      {TABS.filter(([id]) => id !== "shadess" || teen).map(([id, label]) => (
        <Chip key={id} label={label} on={tab === id} onPress={() => setWellTab(ctx.draft.id, id)} />
      ))}
    </ScrollView>
  );
}

/** By Visit Age, Milestones, Lincoln and SSHADESS: all mounted, the one chosen shown. */
export function WellPane(ctx: SectionCtx & { tab: WellTab }) {
  const d = ctx.draft;
  const w = wellOf(d);
  const shadess = shadessOf(d);
  const show = (tab: WellTab) => ({ display: ctx.tab === tab ? ("flex" as const) : ("none" as const), gap: 12 });
  return (
    <>
      <View style={show("byvisit")}>
        <WellVisitByVisit visitId={w.visitId} onVisitChange={(id) => setWell(ctx, { visitId: id })} onCopyToNote={(lines) => {
          // As the website's copyVisitStatusesToNote: only a box with something new is touched, added under what's there.
          setWell(ctx, {
            ...(lines.screenings.length ? { screenings: appendLines(w.screenings, lines.screenings) } : {}),
            ...(lines.vaccines.length ? { vaccines: appendLines(w.vaccines, lines.vaccines) } : {}),
          });
        }} />
      </View>
      <View style={show("milestones")}>
        <WellVisitMilestones onCopyToNote={(narrative) => setWell(ctx, { milestones: narrative })} />
      </View>
      <View style={show("lincoln")}>
        <WellVisitLincoln />
      </View>
      {SSHADESS_VISITS.includes(w.visitId) ? (
        <View style={show("shadess")}>
          <WellVisitShadess
            value={shadess}
            onChange={(next) => ctx.edit((cur) => ({ details: { ...cur.details, shadess: { ...shadessOf(cur), ...next } } }))}
            onGenerated={(assessment) => setWell(ctx, { shadessAssessment: assessment })}
            transcriptSlot={(
              <View style={sc.card}>
                <View style={sc.cardHead}>
                  <Text style={sc.title}>SSHADESS conversation</Text>
                  <TargetMic draftId={d.id} target="shadess" label="Listen In" />
                </View>
                <TextInput style={[sc.box, { minHeight: 110 }]} value={shadess.transcript} multiline
                  onChangeText={(t) => ctx.edit((cur) => ({ details: { ...cur.details, shadess: { ...shadessOf(cur), transcript: t } } }))}
                  placeholder="Dictate the SSHADESS conversation, or type notes" placeholderTextColor={colors.subtle} accessibilityLabel="SSHADESS conversation" />
              </View>
            )} />
        </View>
      ) : null}
    </>
  );
}

function Box({ title, hint, value, onChange, placeholder, label }: { title: string; hint?: string; value: string; onChange: (t: string) => void; placeholder: string; label: string }) {
  return (
    <View style={sc.card}>
      <Text style={sc.title}>{title}</Text>
      {hint ? <Text style={sc.meta}>{hint}</Text> : null}
      <TextInput style={[sc.box, { minHeight: 80 }]} value={value} onChangeText={onChange} multiline placeholder={placeholder}
        placeholderTextColor={colors.subtle} accessibilityLabel={label} />
    </View>
  );
}

export const wellSection: TypeSection = {
  agePlaceholder: "Visit age, e.g. 9 years",
  top: (ctx) => <Tabs {...ctx} />,
  patientFields: (ctx) => {
    const w = wellOf(ctx.draft);
    return (
      <>
        <Text style={sc.label}>Note style</Text>
        <Segmented value={w.noteStyle} onChange={(v) => setWell(ctx, { noteStyle: v })}
          options={[["full", "Full SOAP", "Full Encounter Note"], ["short", "Brief SOAP", "Brief SOAP"]]} />
      </>
    );
  },
  body: (ctx) => {
    const w = wellOf(ctx.draft);
    return (
      <>
        <Box title="Vitals & Measurements" value={w.vitals} onChange={(t) => setWell(ctx, { vitals: t })} label="Vitals and measurements"
          placeholder={"e.g., Temp 98.6, HR 78, RR 18, BP 106/68, O2 99%\nHt: 135cm (50th%), Wt: 32kg (55th%), BMI: 17.6 (60th%)"} />
        <View style={sc.card}>
          <Text style={sc.title}>Screenings &amp; Vaccines</Text>
          <Text style={sc.meta}>Screenings completed today</Text>
          <TextInput style={[sc.box, { minHeight: 70 }]} value={w.screenings} onChangeText={(t) => setWell(ctx, { screenings: t })} multiline
            placeholder="e.g., Depression screen (PHQ-A): negative, Vision screen: 20/20 bilateral, Lead level: 2 ug/dL" placeholderTextColor={colors.subtle}
            accessibilityLabel="Screenings completed today" />
          <Text style={sc.meta}>Vaccines given today</Text>
          <TextInput style={[sc.box, { minHeight: 70 }]} value={w.vaccines} onChangeText={(t) => setWell(ctx, { vaccines: t })} multiline
            placeholder="e.g., Tdap #1, Meningococcal (MenACWY) #1, HPV #1" placeholderTextColor={colors.subtle} accessibilityLabel="Vaccines given today" />
        </View>
        <Box title="SSHADESS Assessment" hint="From the SSHADESS tab (age 12+)" value={w.shadessAssessment} onChange={(t) => setWell(ctx, { shadessAssessment: t })}
          placeholder="Paste a SSHADESS assessment here, or it fills in from the SSHADESS tab…" label="SSHADESS assessment" />
        <Box title="Developmental Assessment" hint="From the Milestones tab" value={w.milestones} onChange={(t) => setWell(ctx, { milestones: t })}
          placeholder="Fills in from Copy to Note on the Milestones tab…" label="Developmental assessment" />
        <SystemsEditor title="Review of Systems" systems={w.ros} all={ROS_SYSTEMS} data={w.rosData} labels={{ wnl: "WNL", abnormal: "Abnormal", notrev: "Not reviewed" }}
          onChange={(data, systems) => setWell(ctx, { rosData: data, ros: systems })} />
        <SystemsEditor title="Physical Examination" systems={w.pe} all={PE_SYSTEMS} data={w.peData} labels={{ wnl: "Normal", abnormal: "Abnormal", notrev: "Not examined" }}
          onChange={(data, systems) => setWell(ctx, { peData: data, pe: systems })} />
        <DxPicker value={w.dx} onChange={(dx) => setWell(ctx, { dx })} />
      </>
    );
  },
  tools: (d) => ({ billing: { noteType: "wellvisit", patientAge: d.patient.age }, nextcloudType: "well-visit" }),
};

const st = StyleSheet.create({
  tabs: { gap: 8, paddingHorizontal: 16, paddingBottom: 2 },
});
