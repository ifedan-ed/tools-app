// The written note, with every tool the website's note pages have
// (public/js/app.js): the note to edit in place, its model, Undo and Redo
// (twenty steps, the website's history), Read (refused while a recording is
// going — lib/mic.ts), a parent Handout, Hearth and Share; then what the
// checks found (facts from the input the note left out, template sections),
// Don't miss, and the billing codes (a tap copies one). Copy and Refine are
// in the page's action bar, so each page has one of each.
import { useState } from "react";
import { ActivityIndicator, Pressable, Share, StyleSheet, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useQuery } from "@tanstack/react-query";

import type { Features } from "@/lib/notekit/features";
import * as R from "@/lib/notekit/requests";
import { readAloud, stopReading } from "@/lib/notekit/speech";
import type { Draft } from "@/lib/scribe/drafts";
import { canRedo, canUndo } from "@/lib/scribe/write";
import { colors } from "@/lib/theme";
import { Icon, type IconName } from "../Icon";
import { ReadingText } from "../ReadingText";
import { tap, useToast } from "../ui";
import { sc } from "./styles";

export type NoteTools = {
  /** What the codes are suggested for (`/suggest-codes`); none when absent. */
  billing?: { noteType: string; patientAge: string; visitType?: string };
  /** Don't miss (`/dont-miss`), for the HPI and Sick Visit. */
  dontMiss?: { noteType: string; patientAge: string; chiefComplaint: string };
  /** Sent to Hearth as this kind of file ("hpi-encounter"). */
  nextcloudType?: string;
  /** What's Missing? (Hospital Course). */
  onMissing?: () => void;
};

export function NoteCard({ draft, title, text, onText, onUndo, onRedo, features, onHandout, tools, editable = true, busy }: {
  draft: Draft; title: string; text: string; onText: (t: string) => void; onUndo: () => void; onRedo: () => void;
  features: Features; onHandout: () => void; tools: NoteTools; editable?: boolean; busy?: string;
}) {
  const toast = useToast();
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const written = draft.writtenAt || 0;
  const codes = useQuery({
    queryKey: ["note-codes", draft.id, written], enabled: !!tools.billing && !!text.trim(), staleTime: Infinity, retry: false,
    queryFn: () => R.suggestCodes({ noteText: text, noteType: tools.billing!.noteType, patientAge: tools.billing!.patientAge, visitType: tools.billing!.visitType || "outpatient" }),
  });
  const missed = useQuery({
    queryKey: ["note-dont-miss", draft.id, written], enabled: !!tools.dontMiss && !!text.trim(), staleTime: Infinity, retry: false,
    queryFn: () => R.dontMiss({ noteText: text, noteType: tools.dontMiss!.noteType, patientAge: tools.dontMiss!.patientAge, chiefComplaint: tools.dontMiss!.chiefComplaint }),
  });

  const read = async () => {
    tap();
    if (reading) { stopReading(); setReading(false); return; }
    setReading(true);
    try { await readAloud(text.trim(), () => setReading(false)); } catch (e: any) { setReading(false); toast(e.message, { error: true }); }
  };
  const toNextcloud = async () => {
    if (!tools.nextcloudType || !text.trim()) return;
    setSending(true);
    try {
      const r = await R.exportToNextcloud(text.trim(), tools.nextcloudType);
      toast(r.success ? r.message || "Sent to Hearth" : r.error || "Export failed", { error: !r.success });
    } catch { toast("Hearth isn't connected", { error: true }); }
    setSending(false);
  };

  const dropped = (draft.checks?.dropped || []).filter(Boolean);
  const issues = (draft.checks?.template?.issues || []).filter(Boolean);
  const points = missed.data?.success ? missed.data.points || [] : [];
  const model = draft.noteModel ? draft.noteModel.split("/").pop() : "";

  return (
    <>
      <View style={sc.card} testID="note-card">
        <View style={st.head}>
          <Text style={sc.title} numberOfLines={1}>{title}</Text>
          {model ? <Text style={st.pill} numberOfLines={1}>{model}</Text> : null}
          <View style={{ flex: 1 }} />
          {busy ? <ActivityIndicator color={colors.primary} /> : null}
          {editable && canUndo(draft) ? <IconButton icon="reset" label="Undo" onPress={onUndo} /> : null}
          {editable && canRedo(draft) ? <IconButton icon="refresh" label="Redo" onPress={onRedo} /> : null}
        </View>
        <TextInput style={[st.note, !editable && st.readOnly]} value={text} onChangeText={editable ? onText : undefined} multiline editable={editable} accessibilityLabel="The note" testID="note-text" />
        <View style={sc.wrap}>
          {features.read_aloud ? <Tool icon={reading ? "stop" : "wave"} label={reading ? "Stop" : "Read"} onPress={read} /> : null}
          <Tool icon="user" label="Handout" onPress={onHandout} />
          {tools.nextcloudType && features.nextcloud ? <Tool icon="upload" label="Hearth" onPress={toNextcloud} busy={sending} /> : null}
          <Tool icon="share" label="Share" onPress={() => { Share.share({ message: text }).catch(() => {}); }} />
          {tools.onMissing ? <Tool icon="info" label="What's Missing?" onPress={tools.onMissing} busy={busy === "clarify"} /> : null}
        </View>
      </View>
      <Checks dropped={dropped} issues={issues} />
      {tools.dontMiss && (missed.isLoading || points.length) ? (
        <View style={[sc.card, st.dontMiss]}>
          <Text style={sc.title}>Don&apos;t miss</Text>
          {missed.isLoading ? <Text style={sc.muted}>Checking what not to miss…</Text> : points.map((p, i) => (
            <View key={i} style={{ gap: 2 }}>
              <ReadingText selectable style={st.point}>• {p.point}</ReadingText>
              {p.why ? <ReadingText selectable style={st.why}>{p.why}</ReadingText> : null}
            </View>
          ))}
        </View>
      ) : null}
      {codes.data?.success && (codes.data.icd10?.length || codes.data.cpt?.length)
        ? <Billing codes={{ ...codes.data, icd10: codes.data.icd10 || [], cpt: codes.data.cpt || [] }} /> : null}
    </>
  );
}

/** What the checks found: facts from the input left out, and template sections missing or out of order. */
export function Checks({ dropped, issues }: { dropped: string[]; issues: string[] }) {
  const [open, setOpen] = useState(true);
  const n = dropped.length + issues.length;
  if (!n) return null;
  return (
    <View style={st.checks}>
      <Pressable onPress={() => { tap(); setOpen((o) => !o); }} style={st.checksHead} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Icon name="warn" size={16} color={colors.warnFg} />
        <Text style={st.checksTitle}>{n} {n === 1 ? "thing" : "things"} to check</Text>
        <Icon name={open ? "up" : "down"} size={18} color={colors.warnFg} />
      </Pressable>
      {open ? (
        <>
          {dropped.length ? <Text style={st.checksSub}>In the input but not in the note:</Text> : null}
          {dropped.map((d, i) => <ReadingText key={`d${i}`} selectable style={st.checksItem}>• {d}</ReadingText>)}
          {issues.length ? <Text style={st.checksSub}>Template:</Text> : null}
          {issues.map((d, i) => <ReadingText key={`t${i}`} selectable style={st.checksItem}>• {d}</ReadingText>)}
        </>
      ) : null}
    </View>
  );
}

function Billing({ codes }: { codes: R.Codes }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const summary = [...codes.icd10.slice(0, 2).map((c) => c.code), ...(codes.emLevel?.level ? [codes.emLevel.level] : codes.cpt.slice(0, 1).map((c) => c.code))].join(" · ");
  const copy = async (code: string) => { tap(); await Clipboard.setStringAsync(code); toast(`Copied ${code}`); };
  return (
    <View style={sc.card}>
      <Pressable onPress={() => { tap(); setOpen((o) => !o); }} style={st.billingHead} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`Billing codes, ${summary}`}>
        <Text style={sc.title}>Billing codes</Text>
        <Text style={st.billingSummary} numberOfLines={1}>{summary}</Text>
        <Icon name={open ? "up" : "down"} size={18} color={colors.muted} />
      </Pressable>
      {open ? (
        <View style={{ gap: 10 }}>
          {codes.icd10.length ? <CodeChips label="ICD-10" items={codes.icd10.map((x) => [x.code, x.name || ""])} onCopy={copy} /> : null}
          {codes.cpt.length ? <CodeChips label="CPT / E&M" items={codes.cpt.map((x) => [x.code, x.desc || ""])} onCopy={copy} /> : null}
          {codes.emLevel ? (
            <Text style={sc.meta}>E/M level {codes.emLevel.level} · MDM {codes.emLevel.complexity} · {codes.emLevel.diagnosisCount} dx · {codes.emLevel.rosCount} ROS · {codes.emLevel.peCount} PE</Text>
          ) : null}
          <Text style={sc.meta}>Tap a code to copy it</Text>
        </View>
      ) : null}
    </View>
  );
}

function CodeChips({ label, items, onCopy }: { label: string; items: [string, string][]; onCopy: (code: string) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={st.codesLabel}>{label}</Text>
      <View style={sc.wrap}>
        {items.map(([code, name]) => (
          <Pressable key={code} onPress={() => onCopy(code)} style={st.chip} accessibilityRole="button" accessibilityLabel={`Copy ${code}${name ? `, ${name}` : ""}`}>
            <Text style={st.chipCode}>{code}</Text>
            {name ? <Text style={st.chipName} numberOfLines={2}>{name}</Text> : null}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Tool({ icon, label, onPress, busy }: { icon: IconName; label: string; onPress: () => void; busy?: boolean }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} disabled={busy} style={({ pressed }) => [st.tool, pressed && { opacity: 0.8 }, busy && { opacity: 0.55 }]}
      accessibilityRole="button" accessibilityLabel={label}>
      {busy ? <ActivityIndicator size="small" color={colors.text} /> : <Icon name={icon} size={18} color={colors.text} />}
      <Text style={st.toolText}>{label}</Text>
    </Pressable>
  );
}

function IconButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={st.iconBtn} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}>
      <Icon name={icon} size={22} color={colors.text} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40 },
  pill: { color: colors.muted, fontSize: 12.5, fontWeight: "700", backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: 8, height: 22, lineHeight: 20, overflow: "hidden", maxWidth: 140 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  note: { minHeight: 240, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 12, fontSize: 16, lineHeight: 24, color: colors.text, textAlignVertical: "top" },
  readOnly: { minHeight: 80 },
  tool: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  toolText: { color: colors.text, fontSize: 14.5, fontWeight: "700" },
  checks: { backgroundColor: colors.warnBg, borderRadius: 12, padding: 12, gap: 4 },
  checksHead: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 },
  checksTitle: { flex: 1, color: colors.warnFg, fontSize: 13.5, fontWeight: "800" },
  checksSub: { color: colors.warnFg, fontSize: 13, marginTop: 2 },
  checksItem: { color: colors.warnFg, fontSize: 13.5 },
  dontMiss: { borderLeftWidth: 4, borderLeftColor: colors.amber },
  point: { color: colors.text, fontSize: 14.5, fontWeight: "600" },
  why: { color: colors.muted, fontSize: 12.5, marginLeft: 10 },
  billingHead: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 32 },
  billingSummary: { flex: 1, textAlign: "right", color: colors.muted, fontSize: 13.5 },
  codesLabel: { color: colors.muted, fontSize: 13, fontWeight: "700" },
  chip: { borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, paddingVertical: 6, maxWidth: "100%", backgroundColor: colors.bg },
  chipCode: { color: colors.primary, fontWeight: "800", fontSize: 13.5 },
  chipName: { color: colors.text, fontSize: 12.5 },
});
