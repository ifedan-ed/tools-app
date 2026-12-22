// ED Encounter, the website's multi-stage tab (public/js/ed-encounters.js):
// one stage at a time — Listen In records the stage, "Write the stage N note"
// writes it with its don't-miss points, Add more (next stage) moves on and
// starts Listen In for it (an app convenience; the label is the website's).
// Refine latest and Shorter only ever touch the latest stage, as the
// website's refine bar does. Save & Done (with MDM) consolidates every stage
// into one final note with the 2023 E/M MDM and locks the stages; the final
// note is copied as it stands, with no Refine. Saved as the website's ED tab
// saves it (status draft, then final; partial_data.stages), so either side
// resumes the other's.
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";

import { Icon } from "@/components/Icon";
import { ReadingText } from "@/components/ReadingText";
import { Button, haptic, tap } from "@/components/ui";
import { edOf } from "@/lib/scribe/details";
import type { Draft } from "@/lib/scribe/drafts";
import { recordFor } from "@/lib/scribe/capture";
import { addStage, canRedo, canUndo, finalizeDraft, stepNote, unwrittenStage } from "@/lib/scribe/write";
import { colors } from "@/lib/theme";
import { BarButton } from "../ActionBar";
import { Checks } from "../NoteCard";
import { sc } from "../styles";
import type { BarCtx, SectionCtx, TypeSection } from "./index";

const hhmm = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };

function Stages({ ctx, locked }: { ctx: SectionCtx; locked?: boolean }) {
  const d = ctx.draft;
  const ed = edOf(d);
  if (!ed.stages.length) return null;
  const last = ed.stages.length - 1;
  const copy = async (text: string) => { tap(); await Clipboard.setStringAsync(text.trim()); ctx.toast("Copied"); };
  const editStage = (i: number, note: string) => ctx.edit((cur) => {
    const e = edOf(cur);
    const stages = e.stages.map((s, j) => (j === i ? { ...s, note } : s));
    return { details: { ...cur.details, ed: { ...e, stages } }, ...(i === e.stages.length - 1 && !e.finalized ? { note } : {}) };
  });
  return (
    <>
      {ed.stages.map((s, i) => (
        <View key={i} style={sc.card} testID={`ed-stage-${i + 1}`}>
          <View style={st.head}>
            <Text style={sc.title}>Stage {i + 1} {locked ? "draft" : "Note"}{s.generatedAt ? ` · ${hhmm(s.generatedAt)}` : ""}</Text>
            {s.model ? <Text style={st.pill} numberOfLines={1}>{s.model.split("/").pop()}</Text> : null}
            <View style={{ flex: 1 }} />
            {i === last && !locked && canUndo(d) ? <IconBtn icon="reset" label="Undo" onPress={() => stepNote(d.id, "undo")} /> : null}
            {i === last && !locked && canRedo(d) ? <IconBtn icon="refresh" label="Redo" onPress={() => stepNote(d.id, "redo")} /> : null}
            <IconBtn icon="copy" label={`Copy stage ${i + 1} note`} onPress={() => copy(s.note)} />
          </View>
          <TextInput style={[st.note, locked && st.readOnly]} value={s.note} onChangeText={locked ? undefined : (t) => editStage(i, t)} editable={!locked && !ed.finalized} multiline
            accessibilityLabel={`Stage ${i + 1} note`} />
          {locked && !!s.transcript?.trim() ? <>
            <Text style={sc.cap}>Stage {i + 1} dictation</Text>
            <ReadingText selectable style={st.mdmLine}>{s.transcript}</ReadingText>
          </> : null}
          {i === last && !locked ? <Checks dropped={(d.checks?.dropped || []).filter(Boolean)} issues={(d.checks?.template?.issues || []).filter(Boolean)} /> : null}
          {s.dontMiss?.length ? (
            <View style={st.dontMiss}>
              <Text style={st.dontMissTitle}>Don&apos;t miss — Stage {i + 1}</Text>
              {s.dontMiss.map((p, j) => (
                <View key={j}>
                  <ReadingText selectable style={st.point}>• {p.point}</ReadingText>
                  {p.why ? <ReadingText selectable style={st.why}>{p.why}</ReadingText> : null}
                </View>
              ))}
            </View>
          ) : null}
          {i === last && !locked && !ed.finalized ? (
            <View style={sc.wrap}>
              <Button small kind="primary" icon="edit" label="Refine latest" disabled={!!ctx.busy} onPress={ctx.openRefine} />
            </View>
          ) : null}
        </View>
      ))}
    </>
  );
}

function Review({ ctx }: { ctx: SectionCtx }) {
  const d = ctx.draft;
  const p = d.patient;
  const pending = d.transcript.trim();
  const separate = pending && !edOf(d).stages.some((s) => s.transcript?.trim() === pending);
  return <>
    <View style={sc.card}>
      <Text style={sc.cap}>Patient details</Text>
      <ReadingText selectable style={st.mdmLine}>{[d.label, p.age, p.gender, p.cc, p.pmh].filter(Boolean).join(" · ") || "No details entered"}</ReadingText>
      {separate ? <ReadingText selectable style={st.mdmLine}>{d.transcript}</ReadingText> : null}
      {d.clinicianNotes.trim() ? <ReadingText selectable style={st.mdmLine}>{d.clinicianNotes}</ReadingText> : null}
    </View>
    <Stages ctx={ctx} locked />
  </>;
}

// A rejected duplicate label can be corrected without unlocking the clinical text.
function LabelRetry({ ctx }: { ctx: SectionCtx }) {
  const d = ctx.draft;
  const [rename, setRename] = useState(false);
  if ((!d.labelTaken && !rename) || d.saveState === "saved" || d.saveState === "conflict") return null;
  return <View style={sc.card}>
    <Text style={sc.title}>Choose another patient label</Text>
    <Text style={sc.meta}>The original label is in use. The final note will stay the same.</Text>
    <TextInput style={sc.field} value={d.label} accessibilityLabel="Patient label"
      onChangeText={(label) => { setRename(true); ctx.edit({ label, labelTaken: undefined }); }} />
  </View>;
}

function Mdm({ ctx }: { ctx: SectionCtx }) {
  const m = edOf(ctx.draft).mdm;
  if (!m) return null;
  const text = [
    `Problems Addressed (${m.problemsAddressed}): ${m.problemsNarrative}`,
    `Data Reviewed (${m.dataReviewed}): ${m.dataNarrative}`,
    `Risk (${m.risk}): ${m.riskNarrative}`,
    `Suggested Level: ${m.suggestedLevel} — ${m.levelRationale}`,
  ].join("\n");
  return (
    <View style={[sc.card, { borderLeftWidth: 4, borderLeftColor: colors.ok }]} testID="ed-mdm">
      <View style={st.head}>
        <Text style={[sc.title, { flex: 1 }]}>Medical Decision Making (2023 E/M)</Text>
        <Text style={st.level}>{m.suggestedLevel}</Text>
      </View>
      <ReadingText selectable style={st.mdmLine}><ReadingText style={st.bold}>Problems Addressed</ReadingText> ({m.problemsAddressed}) — {m.problemsNarrative}</ReadingText>
      <ReadingText selectable style={st.mdmLine}><ReadingText style={st.bold}>Data Reviewed</ReadingText> ({m.dataReviewed}) — {m.dataNarrative}</ReadingText>
      <ReadingText selectable style={st.mdmLine}><ReadingText style={st.bold}>Risk</ReadingText> ({m.risk}) — {m.riskNarrative}</ReadingText>
      <Text style={sc.meta}>{m.levelRationale}</Text>
      <View style={sc.wrap}>
        <Button small kind="primary" icon="copy" label="Copy" onPress={async () => { await Clipboard.setStringAsync(text); ctx.toast("Copied"); }} />
      </View>
    </View>
  );
}

function bar(b: BarCtx) {
  const d: Draft = b.draft;
  const ed = edOf(d);
  if (ed.finalized) return (<>
    {d.saveState === "error" ? <BarButton label="Retry save" icon="download" onPress={b.manualSave} /> : null}
    <BarButton label={b.copied ? "Copied ✓" : "Copy note"} icon="copy" kind="primary" onPress={b.copy} />
  </>);
  if (!ed.stages.length) return null;
  if (unwrittenStage(d)) {
    return <BarButton wrap label={`Write the stage ${ed.stage} note`} icon="sparkles" kind="primary"
      busy={b.busy === "write"} disabled={b.recordingPending || (!!b.busy && b.busy !== "write")} onPress={b.write} />;
  }
  const done = (
    <BarButton wrap label="Save & Done (with MDM)" icon="check" kind="success" busy={b.busy === "finalize"} disabled={b.recordingPending || (!!b.busy && b.busy !== "finalize")}
      onPress={async () => {
        try { await finalizeDraft(d.id, b.model); haptic("success"); b.toast("Encounter finalized and saved."); } catch (e: any) { b.toast(e?.message || "Finalize failed", { error: true }); }
      }} />
  );
  if (ed.stages.length >= ed.stage) {
    return (<>
      <BarButton wrap label="Add more (next stage)" icon="plus" disabled={b.recordingPending || !!b.busy} onPress={async () => {
        if (!addStage(d.id)) { b.toast("Write the current stage before adding more", { error: true }); return; }
        // The next stage is listened to at once.
        if (await recordFor(d.id, `stage:${ed.stage + 1}`)) haptic("start");
      }} />
      {done}
    </>);
  }
  return (<>
    {d.transcript.trim()
      ? <BarButton label={`Write the stage ${ed.stage} note`} icon="sparkles" kind="primary" busy={b.busy === "write"} onPress={b.write} />
      : <BarButton label="Listen In" icon="mic" kind="danger" onPress={b.capture} />}
    {done}
  </>);
}

export function edSection(d: Draft): TypeSection {
  const ed = edOf(d);
  return {
    subtitle: (x) => (edOf(x).finalized ? "ED Encounter · Final" : `ED Encounter · Stage ${edOf(x).stage}`),
    noteTitle: () => "Final note",
    transcriptTitle: `Stage ${ed.stage} Recording / Dictation`,
    target: (x) => `stage:${edOf(x).stage}`,
    flipped: (x) => edOf(x).finalized && !!edOf(x).finalNote,
    noteEditable: () => false,
    refineTitle: "Refine latest",
    body: (ctx) => <Stages ctx={ctx} />,
    afterNote: (ctx) => <><LabelRetry key={ctx.draft.id} ctx={ctx} /><Mdm ctx={ctx} /></>,
    review: (ctx) => <Review ctx={ctx} />,
    tools: () => ({ nextcloudType: "ed-encounter" }),
    actionBar: bar,
  };
}

function IconBtn({ icon, label, onPress }: { icon: "reset" | "refresh" | "copy"; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={st.iconBtn} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}>
      <Icon name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40 },
  pill: { color: colors.muted, fontSize: 12.5, fontWeight: "700", backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 8, height: 22, lineHeight: 20, overflow: "hidden", maxWidth: 120 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  note: { minHeight: 160, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 12, fontSize: 15.5, lineHeight: 22, color: colors.text, textAlignVertical: "top" },
  readOnly: { minHeight: 64 },
  dontMiss: { borderLeftWidth: 4, borderLeftColor: colors.amber, paddingLeft: 10, gap: 3 },
  dontMissTitle: { color: colors.text, fontWeight: "800", fontSize: 14 },
  point: { color: colors.text, fontSize: 14, fontWeight: "600" },
  why: { color: colors.muted, fontSize: 12.5, marginLeft: 10 },
  level: { color: colors.okFg, fontWeight: "800", fontSize: 14 },
  mdmLine: { color: colors.text, fontSize: 14, lineHeight: 20 },
  bold: { fontWeight: "800" },
});
