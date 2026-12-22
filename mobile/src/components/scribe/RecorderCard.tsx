// The note page's recorder: what the recording is doing, in the same words as
// the now-recording bar (lib/scribe/store.ts). Ready, it says what the type's
// capture button does; recording, it is the page's one raised element — a
// navy card with the timer and a level meter; after Stop, "Getting the
// transcript" ticks off each step (Recorded, Uploading N%, Transcribing,
// Transcript ready to review); a failed transcription offers Try again, Use
// server backup and Delete recording; with the microphone refused, Open
// Settings; done, one line with Record more (which adds to the transcript).
// The buttons that drive the recording are in the page's action bar.
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { clock } from "@/lib/format";
import { noteType, writeObject } from "@/lib/noteTypes";
import { useRecorderSnapshot } from "@/lib/recorder";
import type { Draft } from "@/lib/scribe/drafts";
import type { ItemState } from "@/lib/scribe/store";
import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { Button, tap } from "../ui";
import { sc } from "./styles";

const BARS = 24;

/** The last 24 levels heard, newest on the right. */
function useLevels(live: boolean) {
  const snap = useRecorderSnapshot();
  const [levels, setLevels] = useState<number[]>(() => Array(BARS).fill(0));
  const last = useRef(-1);
  useEffect(() => {
    if (!live || snap.durationMs === last.current) return;
    last.current = snap.durationMs;
    setLevels((cur) => [...cur.slice(1), snap.level]);
  }, [live, snap.durationMs, snap.level]);
  return levels;
}

export function RecorderCard({ draft, state, micOff, lastMs, onRetry, onBackup, onDeleteRecording, onRecordMore }: {
  draft: Draft; state: ItemState; micOff?: boolean;
  /** How long the recording just stopped is (it is in the queue, not yet in the draft). */
  lastMs?: number;
  onRetry: () => void; onBackup?: () => void; onDeleteRecording: () => void; onRecordMore: () => void;
}) {
  const def = noteType(draft.type);
  const snap = useRecorderSnapshot();
  const live = state.k === "recording";
  const levels = useLevels(live);
  const recordedMs = draft.recorded.reduce((sum, r) => sum + r.durationMs, 0);

  if (state.k === "unsaved") {
    return (
      <View style={st.navy} testID="recorder-card" accessibilityLiveRegion="assertive">
        <Text style={[st.navyCap, { color: colors.amberOnNavy }]}>RECORDING NOT SAVED</Text>
        <Text style={st.timer}>{clock(state.ms)}</Text>
        <Text style={st.navyLine}>The microphone has stopped. Keep the app open and tap Retry save.</Text>
      </View>
    );
  }

  if (state.k === "recording" || state.k === "paused") {
    const paused = state.k === "paused";
    return (
      <View style={st.navy} testID="recorder-card">
        <View style={st.navyTop}>
          <View style={sc.row}>
            <View style={[st.dot, paused && { backgroundColor: colors.amberOnNavy }]} />
            <Text style={st.navyCap}>{paused ? (state.interrupted ? "RECORDING INTERRUPTED" : "PAUSED") : "RECORDING"}</Text>
          </View>
          <Text style={st.navyType}>{def.name}</Text>
        </View>
        {/* The recorder's own time (this card follows its ticks; the page around it doesn't). */}
        <Text style={st.timer} accessibilityLabel={`${paused ? "Paused" : "Recording"} ${clock(snap.durationMs)}`}>{clock(snap.durationMs)}</Text>
        {paused ? (
          <Text style={st.navyLine}>Resume to continue the same recording.</Text>
        ) : (
          <>
            <View style={st.meter} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {levels.map((l, i) => <View key={i} style={[st.meterBar, { height: Math.max(4, Math.round(28 * Math.min(1, l * 1.3))) }]} />)}
            </View>
            {snap.foregroundOnly ? (
              <Text style={[st.navyLine, { color: colors.amberOnNavy }]}>Pauses outside the app. Keep the app open and your phone unlocked.</Text>
            ) : (
              <Text style={st.navyLine}>Keeps recording if you leave this screen or lock the phone.</Text>
            )}
            {/* Only for a recording a kill would lose (the phone refused Scribe's own format, or it
                couldn't be noted: lib/recorder.ts lostIfKilled) — the line every recording had
                before they survived a swipe; nothing new. */}
            {snap.lostIfKilled ? <Text style={st.navySmall}>Don&apos;t swipe PedsHub Tools away while recording — the audio would be lost.</Text> : null}
          </>
        )}
      </View>
    );
  }

  if (state.k === "saving" || state.k === "uploading" || state.k === "transcribing" || state.k === "waiting") {
    const step = state.k === "saving" ? 0 : state.k === "uploading" || state.k === "waiting" ? 1 : 2;
    const ms = lastMs ?? draft.recorded.at(-1)?.durationMs ?? recordedMs;
    return (
      <View style={[sc.card, { borderRadius: 16 }]} testID="recorder-card">
        <Text style={st.makingTitle}>Getting the transcript</Text>
        <View style={{ gap: 2 }}>
          <Step done={step > 0} working={step === 0} label={step > 0 ? `Recorded ${clock(ms)}` : "Saving recording"} />
          {state.k === "waiting" ? (
            <Step warn label="Saved on this phone — waiting for a connection" />
          ) : (
            <Step done={step > 1} working={step === 1} label={state.k === "uploading" && state.pct > 0 ? `Uploading ${Math.round(state.pct * 100)}%` : "Uploading"} />
          )}
          {state.k === "uploading" ? <View style={st.progress}><View style={[st.progressFill, { width: `${Math.round(state.pct * 100)}%` }]} /></View> : null}
          <Step working={step === 2} label="Transcribing" />
          <Step label="Transcript ready to review" />
        </View>
        <Text style={sc.muted}>You can leave this screen. The transcript will be here when it&apos;s done; the note is written only when you tap {writeVerbFor(draft)}.</Text>
      </View>
    );
  }

  if (state.k === "failed") {
    return (
      <View style={st.failed} testID="recorder-card">
        <Text style={st.failedTitle}>Couldn&apos;t transcribe: {state.error}</Text>
        <View style={sc.wrap}>
          <Button small kind="primary" icon="refresh" label="Try again" onPress={onRetry} />
          {state.backupId && onBackup ? <Button small icon="download" label="Use server backup" onPress={onBackup} /> : null}
          <Button small kind="danger" icon="trash" label="Delete recording" onPress={onDeleteRecording} />
        </View>
        <Text style={st.failedLine}>The audio is still on this phone. A copy is kept on the server for 24 hours.</Text>
      </View>
    );
  }

  if (micOff) {
    return (
      <View style={st.failed} testID="recorder-card">
        <Text style={st.failedTitle}>Microphone access is off for PedsHub Tools.</Text>
        <View style={sc.wrap}>
          <Button small kind="primary" icon="gear" label="Open Settings" onPress={() => { Linking.openSettings().catch(() => {}); }} />
        </View>
      </View>
    );
  }

  if (draft.recorded.length) {
    const at = draft.transcribedAt ? new Date(draft.transcribedAt) : null;
    return (
      <View style={[sc.card, st.doneRow]} testID="recorder-card">
        <Icon name="tickFill" size={20} color={colors.ok} />
        <Text style={st.doneText} numberOfLines={2}>
          Recorded {clock(recordedMs)}{at ? ` · transcribed ${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}` : ""}
        </Text>
        {def.capture ? <Button small icon="mic" label="Record more" onPress={onRecordMore} /> : null}
      </View>
    );
  }

  return (
    <View style={st.ready} testID="recorder-card">
      <Icon name="mic" size={22} color={colors.primary} />
      <View style={{ flex: 1, gap: 8 }}>
        <Text style={st.readyText}>Starts when you tap {def.capture}. Keeps going if you switch screens or lock the phone — up to 50 minutes.</Text>
        {draft.transcript.trim() && def.capture ? (
          <Pressable onPress={() => { tap(); onRecordMore(); }} style={st.readyBtn} accessibilityRole="button" accessibilityLabel={`${def.capture}, added to the transcript`}>
            <Icon name="mic" size={16} color={colors.text} />
            <Text style={st.readyBtnText}>{def.capture}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const writeVerbFor = (d: Draft) => `Write ${writeObject(d.type, d.variant, d.details?.ed?.stage || 1)}`;

function Step({ label, done, working, warn }: { label: string; done?: boolean; working?: boolean; warn?: boolean }) {
  return (
    <View style={st.step}>
      {done ? <Icon name="tickFill" size={20} color={colors.ok} />
        : working ? <ActivityIndicator size="small" color={colors.primary} style={{ width: 20 }} />
        : warn ? <Icon name="download" size={18} color={colors.warnFg} />
        : <View style={st.hollow} />}
      <Text style={[st.stepText, done && { color: colors.text }, working && { color: colors.primary }, warn && { color: colors.warnFg }, !done && !working && !warn && { color: colors.subtle }]}>{label}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  navy: { backgroundColor: colors.navy, borderRadius: 16, padding: 18, gap: 10, shadowColor: "#111827", shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 5 },
  navyTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.liveDot },
  navyCap: { color: "rgba(255,255,255,0.7)", fontSize: 12.5, fontWeight: "800", letterSpacing: 0.6 },
  navyType: { color: "rgba(255,255,255,0.7)", fontSize: 12.5, fontWeight: "700" },
  timer: { color: "#fff", fontSize: 48, fontWeight: "300", textAlign: "center", fontVariant: ["tabular-nums"] },
  meter: { height: 28, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3 },
  meterBar: { width: 6, borderRadius: 3, backgroundColor: colors.levelOn },
  navyLine: { color: "rgba(255,255,255,0.75)", fontSize: 14, lineHeight: 19 },
  navySmall: { color: "rgba(255,255,255,0.55)", fontSize: 12.5, lineHeight: 17 },
  makingTitle: { color: colors.text, fontSize: 16.5, fontWeight: "800" },
  step: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 32 },
  stepText: { fontSize: 15, fontWeight: "600" },
  hollow: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: colors.border, margin: 1 },
  progress: { height: 4, borderRadius: 2, backgroundColor: colors.primarySoft, overflow: "hidden", marginLeft: 30, marginBottom: 4 },
  progressFill: { height: 4, backgroundColor: colors.primary },
  failed: { backgroundColor: colors.dangerSoft, borderRadius: 16, borderWidth: 1, borderColor: colors.dangerBd, padding: 16, gap: 12 },
  failedTitle: { color: colors.dangerFg, fontSize: 15.5, fontWeight: "700", lineHeight: 21 },
  failedLine: { color: colors.dangerFg, fontSize: 13, lineHeight: 18 },
  doneRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, paddingVertical: 8 },
  doneText: { flex: 1, color: colors.text, fontSize: 14.5, fontWeight: "600" },
  ready: { flexDirection: "row", gap: 12, backgroundColor: colors.primarySoft, borderRadius: 16, padding: 16 },
  readyText: { color: colors.text, fontSize: 14.5, lineHeight: 20 },
  readyBtn: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  readyBtnText: { color: colors.text, fontSize: 14.5, fontWeight: "700" },
});
