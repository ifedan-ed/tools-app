// A Scribe note's page (/scribe/<id>): the website's page for its type, in
// phone form, and the one place a note is recorded, reviewed, written and
// finished. Top to bottom before the note exists: the recorder, PATIENT INFO
// (open while recording, so details go in while the family talks), the
// transcript, the type's own sections; the next action is in the bar at the
// bottom. Transcript first: after Stop the transcript arrives for review and
// the bar offers "Write the …" — the note is written only when that is
// tapped. Once the note exists the page turns over: the note with its tools
// first, then the checks, Don't miss and the billing codes, and the
// transcript and patient details folded into one row.
//
// Everything is kept on the phone as it is typed and saved to the server by
// itself (lib/scribe/save.ts); ⋯ has Load saved…, New Patient, Use
// transcript in another note, Write again, Save now, Share, Discard
// recording and Delete encounter.
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, InteractionManager, Pressable, Share, StyleSheet, Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { getRecordingPermissionsAsync } from "expo-audio";
import { router, useIsFocused } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/lib/api";
import { isOnline, useOnline } from "@/lib/net";
import { missing, noteType, setNoteChoice, useTypeModel, writeVerb, type TypeId } from "@/lib/noteTypes";
import { useFeatures } from "@/lib/notekit/features";
import { noteModels } from "@/lib/notekit/requests";
import { discardRecording, pauseResumeRecording, stopRecording } from "@/lib/recorder";
import { removeRecording, retryRecording } from "@/lib/recordings";
import { rescueRecording } from "@/lib/scribe/backups";
import { recordFor } from "@/lib/scribe/capture";
import { getDraft, isEmpty, newDraft, updateDraft, type Draft, type Patient } from "@/lib/scribe/drafts";
import { notePage } from "@/lib/scribe/routes";
import {
  checkLatest, deleteEncounter, draftForEncounter, editDraft, loadLatest, saveConfirmed, saveNow, saveWords, whenSaved,
} from "@/lib/scribe/save";
import { forgetDraft, useScribeItem } from "@/lib/scribe/store";
import {
  clarifyNote, logCopy, needOf, refineNote, setMemoriesFeature, shortenNote, stepNote, useNoteBusy, withNote, writeDraft,
} from "@/lib/scribe/write";
import { colors, gutter, page } from "@/lib/theme";
import { Confirm } from "../Confirm";
import { Header, HeaderButton } from "../Header";
import { Icon, type IconName } from "../Icon";
import { KeyboardScroll } from "../KeyboardRoom";
import { useKeyboardShown } from "../RecordingPill";
import { Sheet } from "../Sheet";
import { Button, Empty, haptic, Loading, tap, useToast } from "../ui";
import { ActionBar, BarButton, BarWaiting } from "./ActionBar";
import { HandoutSheet } from "./HandoutSheet";
import { LoadSavedSheet } from "./LoadSavedSheet";
import { NoteCard, type NoteTools } from "./NoteCard";
import { NoteTypeSheet } from "./NoteTypeSheet";
import { PatientInfo, type PatientInfoHandle } from "./PatientInfo";
import { RecorderCard } from "./RecorderCard";
import { RefineSheet } from "./RefineSheet";
import { sc } from "./styles";
import { TranscriptCard, type TranscriptHandle } from "./TranscriptCard";
import { typeSection, type SectionCtx } from "./types";
import { useWellTab, WellPane } from "./types/well";

const COPIED_MS = 1500;

export function ScribePage({ id, focus }: { id: string; focus?: string }) {
  const show = useToast();
  const { bottom } = useSafeAreaInsets();
  // Keep the response above both the bottom tabs and the action it describes.
  const toast = useCallback<ReturnType<typeof useToast>>((text, opts) => {
    show(text, { ...opts, bottom: bottom + 154 });
  }, [show, bottom]);
  const qc = useQueryClient();
  const online = useOnline();
  const features = useFeatures();
  const busyAll = useNoteBusy();
  const item = useScribeItem(id);
  const [lookup, setLookup] = useState<string | null>(null);

  // /scribe/enc-31: a saved encounter, opened in the phone's draft of it.
  useEffect(() => {
    if (!id.startsWith("enc-")) return;
    draftForEncounter(Number(id.slice(4)))
      .then((d) => router.replace(notePage(d.id) as any))
      .catch((e) => setLookup(e?.message || "This encounter couldn't be opened"));
  }, [id]);
  useEffect(() => { setMemoriesFeature(features.memories); }, [features.memories]);
  useEffect(() => { whenSaved(() => qc.invalidateQueries({ queryKey: ["encounters"] })); }, [qc]);

  if (id.startsWith("enc-")) {
    return (
      <SafeAreaView edges={["top", "left", "right"]} style={st.screen}>
        <Header title="Encounter" />
        {lookup ? <Empty icon="info" title="Couldn't open it" text={lookup} /> : <Loading />}
      </SafeAreaView>
    );
  }
  if (!item) {
    return (
      <SafeAreaView edges={["top", "left", "right"]} style={st.screen}>
        <Header title="Scribe" />
        <Empty icon="note" title="This note is no longer on the phone" text="It may have been deleted, here or on the website." />
      </SafeAreaView>
    );
  }
  return <Page key={item.id} item={item} focus={focus} online={online} features={features} busy={busyAll[item.id]} toast={toast} />;
}

type ItemOf = NonNullable<ReturnType<typeof useScribeItem>>;

function Page({ item, focus, online, features, busy, toast }: {
  item: ItemOf; focus?: string; online: boolean; features: ReturnType<typeof useFeatures>; busy?: string; toast: ReturnType<typeof useToast>;
}) {
  const qc = useQueryClient();
  const d = item.draft;
  const id = d.id;
  const def = noteType(d.type);
  const s = item.state;
  const models = useQuery({ queryKey: ["note-models"], queryFn: noteModels, staleTime: 10 * 60_000 });
  const list = models.data?.models || [];
  const [chosenModel, setModel] = useTypeModel(d.type);
  const model = chosenModel || models.data?.defaultModel || list[0]?.id || "";
  const patientRef = useRef<PatientInfoHandle>(null);
  const transcriptRef = useRef<TranscriptHandle>(null);
  // A tap on another field while navigation finishes takes priority over autofocus.
  const manualFocus = useRef(false);
  const keepFocus = () => { manualFocus.current = true; };
  const keyboardShown = useKeyboardShown();
  const [patientEditing, setPatientEditing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [refine, setRefine] = useState(false);
  const [handout, setHandout] = useState(false);
  const [another, setAnother] = useState(false);
  const [loadSaved, setLoadSaved] = useState(false);
  const [confirm, setConfirm] = useState<"" | "discard" | "delete" | "deleteRecording">("");
  const [details, setDetails] = useState(false);
  const [micOff, setMicOff] = useState(false);
  const [copied, setCopied] = useState(false);
  // "Add the chief complaint first": the field is brought into view and focused.
  const [askField, setAskField] = useState(0);
  useEffect(() => { if (askField) patientRef.current?.focus(def.needs === "age" ? "age" : "cc"); }, [askField, def.needs]);
  // Opened from the bar's "… needs a chief complaint": that field, once the page has come in.
  useEffect(() => {
    if (focus !== "need") return;
    const task = InteractionManager.runAfterInteractions(() => {
      if (!manualFocus.current) setAskField((n) => n + 1);
    });
    return () => task.cancel();
  }, [focus]);

  const live = s.k === "recording" || s.k === "paused" || s.k === "unsaved";
  const processing = s.k === "saving" || s.k === "uploading" || s.k === "transcribing" || s.k === "waiting";
  const hasNote = !!d.note.trim();
  // A recording of this note still on its way (any of its microphones): Write again waits for its words.
  const recordingPending = live || processing || item.recordings.some((r) => r.status !== "ready");
  const section = typeSection(d);
  // Once the note exists the page turns over (ED: once Save & Done has made the final note).
  const flipped = section.flipped ? section.flipped(d) : hasNote;
  const target = section.target?.(d) ?? "transcript";
  const wellTab = useWellTab(id);
  const need = needOf(d);
  const saveText = saveWords(d, online);
  const manualSave = async () => {
    setMenu(false);
    await saveNow(id);
    // Saving also resolves when offline, rejected or in conflict. A second
    // edit may already be waiting, so check the current draft after the await.
    const current = getDraft(id);
    if (!current) return;
    if (saveConfirmed(current)) {
      toast("Saved");
    } else if (current.saveState === "conflict") {
      toast("This note changed elsewhere. Review it before saving.", { error: true });
    } else if (current.saveState === "error") {
      toast("Save failed. Keep this note open and try again.", { error: true });
    } else {
      const state = saveWords(current, isOnline());
      toast(state.text, { error: state.warn });
    }
  };

  // Looked at: "Transcript ready · Review" leaves the bar and the badge — only once the page is on
  // screen. The page stays mounted in the Scribe tab's stack while the person is on another tab (or the
  // app is in the background), and a transcript arriving then must still be announced there.
  const focused = useIsFocused();
  const appActive = useAppActive();
  useEffect(() => {
    if (focused && appActive && (s.k === "ready" || s.k === "needs") && !d.opened) updateDraft(id, { opened: true, barDismissed: true });
  }, [focused, appActive, s.k, d.opened, id]);
  // Paste or type: typing into the transcript once the page has finished coming in.
  useEffect(() => {
    if (focus !== "transcript") return;
    const task = InteractionManager.runAfterInteractions(() => {
      if (!manualFocus.current) transcriptRef.current?.focus();
    });
    return () => task.cancel();
  }, [focus]);
  // A saved note opened: is the server's copy newer? Leaving the page: anything unsaved goes now.
  useEffect(() => {
    checkLatest(id);
    return () => { saveNow(id); };
  }, [id]);

  const onLabel = (label: string) => editDraft(id, { label, labelTaken: undefined });
  const onPatient = (p: Partial<Patient>) => editDraft(id, (cur) => ({ patient: { ...cur.patient, ...p } }));
  const capture = async () => {
    if (await recordFor(id, target)) { haptic("start"); setMicOff(false); return; }
    const perm = await getRecordingPermissionsAsync().catch(() => null);
    if (perm && !perm.granted) setMicOff(true);
  };
  const stop = async () => { if (await stopRecording()) haptic("success"); };
  const write = async () => {
    if (need) { if (missing(d.type, { age: d.patient.age, cc: d.patient.cc })) setAskField((n) => n + 1); else toast(need, { error: true }); return; }
    try {
      const r = await writeDraft(id, { model });
      if (r === "queued") toast(isOnline() ? "Couldn't reach the server. It tries again by itself." : "Writes when you're back online");
      else if (r === "written") haptic("success");
    } catch {
      // writeDraft puts the reason on this note. A second popup would
      // repeat it and obscure the text needed to fix it.
      if (!getDraft(id)?.writeError) toast("No note was returned. Review your draft and try again.", { error: true });
    }
  };
  const copy = async () => {
    await Clipboard.setStringAsync((section.copyText ? section.copyText(d) : d.note).trim());
    logCopy(d);
    setCopied(true);
    toast("Note copied");
    setTimeout(() => setCopied(false), COPIED_MS);
  };
  const useTranscriptIn = (type: TypeId, variant?: string) => {
    const nd = newDraft(type, variant, { transcript: d.transcript, patient: { ...d.patient }, opened: true, dirty: true });
    setNoteChoice(type, variant);
    router.push(notePage(nd.id) as any);
    saveNow(nd.id);
  };
  const newPatient = async () => {
    setMenu(false);
    await saveNow(id);
    const nd = newDraft(d.type, d.variant);
    router.replace(notePage(nd.id) as any);
  };
  const openSaved = async (encounterId: number) => {
    await saveNow(id);
    try {
      const nd = await draftForEncounter(encounterId);
      router.replace(notePage(nd.id) as any);
    } catch (e: any) { toast(e?.message || "This encounter couldn't be opened", { error: true }); }
  };
  const openTaken = async () => {
    const list = await api.get<{ encounters: { id: number; label: string }[] }>("/encounters/saved").catch(() => ({ encounters: [] }));
    const taken = (list.encounters || []).find((e) => e.label.toLowerCase() === (d.labelTaken || "").toLowerCase());
    if (taken) openSaved(taken.id);
  };
  const failedRec = s.k === "failed" ? s.recId : null;

  // --- the action bar -------------------------------------------------------------
  let bar: React.ReactNode;
  let hint: React.ReactNode = null;
  const sectionBar = section.actionBar && !live && !processing && s.k !== "failed"
    ? section.actionBar({ draft: d, busy, online, write, copy, copied, refine: () => setRefine(true), toast, capture, model, manualSave, recordingPending }) : null;
  if (sectionBar) {
    bar = sectionBar;
  } else if (s.k === "recording") {
    bar = (<>
      <BarButton label="Pause" icon="pause" onPress={pauseResumeRecording} />
      <BarButton label="Stop" icon="stop" kind="navy" flex={2} onPress={stop} a11y="Stop and transcribe" />
    </>);
  } else if (s.k === "unsaved") {
    bar = <BarButton label="Retry save" icon="refresh" kind="primary" onPress={stop} />;
  } else if (s.k === "paused") {
    bar = (<>
      <BarButton label="Resume" icon="mic" kind="danger" onPress={pauseResumeRecording} />
      <BarButton label="Stop" icon="stop" kind="navy" flex={2} onPress={stop} a11y="Stop and transcribe" />
    </>);
  } else if (processing) {
    bar = <BarWaiting label={s.k === "saving" ? "Saving recording…" : s.k === "waiting" ? "Transcribes when you're back online" : s.k === "uploading" ? "Uploading… you can leave this screen" : "Transcribing… you can leave this screen"} />;
  } else if (s.k === "failed") {
    bar = <BarButton label="Try again" icon="refresh" kind="primary" onPress={() => failedRec && retryRecording(failedRec)} />;
  } else if (flipped) {
    bar = (<>
      <BarButton label={copied ? "Copied ✓" : "Copy note"} icon="copy" kind="primary" flex={2} onPress={copy} />
      <BarButton label="Refine" icon="edit" onPress={() => setRefine(true)} />
    </>);
  } else if (d.transcript.trim() || d.clinicianNotes.trim() || !def.capture) {
    const verb = writeVerb(d.type, d.variant, d.details?.ed?.stage || 1);
    if (need) hint = <Text style={st.hint} onPress={() => setAskField((n) => n + 1)}>{need}</Text>;
    // Kept for a connection. Online (the server couldn't be reached), it is tried again by itself every
    // minute and on coming back to the app — and Try again does it now.
    if (d.pendingWrite && online) hint = <Text style={st.hint}>Couldn&apos;t reach the server. It tries again by itself.</Text>;
    // On a small screen the keyboard can put Write under the finger aiming for
    // Update ROS/PE. Finish patient entry first. Recording controls stay available.
    bar = keyboardShown && patientEditing && !d.pendingWrite && busy !== "write"
      ? <BarButton key="end-entry" label="Done editing" icon="check" onPress={() => patientRef.current?.blur()} />
      : d.pendingWrite
      ? online
        ? <BarButton label="Try again" icon="refresh" kind="primary" busy={busy === "write"} onPress={write} a11y={`${verb}: try again`} />
        : <BarButton label="Writes when online" icon="clock" disabled />
      : d.writeError && online
      ? <BarButton label="Try again" icon="refresh" kind="primary" busy={busy === "write"} disabled={!!need || recordingPending} onPress={write} />
      : <BarButton label={online ? verb : "Write when online"} icon="sparkles" kind="primary" busy={busy === "write"} disabled={!!need} onPress={write} a11y={online ? verb : `${verb} when online`} />;
  } else if (def.capture) {
    bar = <BarButton label={def.capture} icon="mic" kind="danger" onPress={capture} />;
  } else {
    bar = <BarButton label={writeVerb(d.type)} icon="sparkles" kind="primary" disabled />;
  }

  const recorder = def.capture ? (
    <RecorderCard draft={d} state={s} micOff={micOff} lastMs={item.recordings.find((r) => r.status !== "ready")?.durationMs}
      onRetry={() => failedRec && retryRecording(failedRec)}
      onBackup={async () => { if (!failedRec) return; try { await rescueRecording(failedRec); } catch (e: any) { toast(e?.message || "The server backup couldn't be transcribed", { error: true }); } }}
      onDeleteRecording={() => setConfirm("deleteRecording")} onRecordMore={capture} />
  ) : null;
  const ctx: SectionCtx = {
    draft: d, edit: (p) => editDraft(id, p), toast, record: (t) => recordFor(id, t), busy, model, openRefine: () => setRefine(true), capture,
  };
  const patient = (
    <PatientInfo ref={patientRef} draft={d} saveText={saveText.text} onPatient={onPatient} onLabel={onLabel}
      onFieldEditing={(editing) => { if (editing) keepFocus(); setPatientEditing(editing); }}
      onVariant={(v) => editDraft(id, { variant: v })} models={list} defaultModel={models.data?.defaultModel} model={chosenModel} onModel={setModel}
      onOpenTaken={openTaken} hideAge={section.hideAge} agePlaceholder={section.agePlaceholder}>
      {section.patientFields?.(ctx)}
    </PatientInfo>
  );
  const transcript = section.noTranscript ? null : (
    <TranscriptCard ref={transcriptRef} draft={d} phase={s.k === "unsaved" ? "unsaved" : live ? "recording" : processing ? "processing" : null} title={section.transcriptTitle}
      onText={(t) => editDraft(id, { transcript: t })} onNotes={(t) => editDraft(id, { clinicianNotes: t })} />
  );
  const sections = section.body?.(ctx);
  const missingNote = async () => { try { await clarifyNote(id, model); } catch (e: any) { toast(e?.message || "What's Missing? failed", { error: true }); } };
  const tools: NoteTools = { ...section.tools?.(d), ...(section.whatsMissing ? { onMissing: missingNote } : {}) };
  const summary = [d.label.trim(), d.patient.age.trim(), d.patient.gender, d.type === "encounter" || d.type === "dictation" ? d.patient.setting.replace(/^./, (c) => c.toUpperCase()) : "",
    `${d.transcript.trim().split(/\s+/).filter(Boolean).length} words`].filter(Boolean).join(" · ");

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={st.screen} onTouchStart={keepFocus}>
      <Header title={d.label.trim() || def.name} subtitle={`${section.subtitle?.(d) || def.name} · ${saveText.text}`} subtitleColor={saveText.warn ? colors.warnFg : undefined}
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/scribe"))}
        right={<HeaderButton icon="more" label="More" onPress={() => { tap(); setMenu(true); }} />} />
      <KeyboardScroll contentContainerStyle={st.body} footer={<ActionBar hint={hint}>{bar}</ActionBar>}>
        {d.saveState === "conflict" ? (
          <View style={st.conflict}>
            <Text style={st.conflictText}>Someone else changed this encounter. Load it again to see the latest.</Text>
            <View style={sc.wrap}>
              <Button small kind="primary" label="Load latest" icon="download" onPress={async () => { try { await loadLatest(id); } catch (e: any) { toast(e.message, { error: true }); } }} />
              <Button small label="Copy my version" icon="copy" onPress={async () => {
                await Clipboard.setStringAsync(d.note || d.transcript); toast("Your version is copied");
                try { await loadLatest(id); } catch (e: any) { toast(e.message, { error: true }); }
              }} />
            </View>
          </View>
        ) : null}
        {d.writeError ? (
          <View style={st.writeError}>
            <Text accessibilityLiveRegion="assertive" style={st.conflictText}>
              {d.writeError === "The note couldn't be written" ? "No note was returned. Your draft is still here." : d.writeError}
            </Text>
            {flipped && !need ? <Button small kind="primary" icon="refresh" label="Try again" disabled={recordingPending || !!busy} onPress={write} /> : null}
          </View>
        ) : null}
        {section.top?.(ctx)}
        {d.type === "wellvisit" ? <WellPane {...ctx} tab={wellTab} /> : null}
        {d.type === "wellvisit" && wellTab !== "note" ? null : flipped ? (
          <>
            <NoteCard draft={d} title={section.noteTitle?.(d) || def.noteTitle} text={d.note} onText={(t) => editDraft(id, (cur) => withNote(cur, t))}
              onUndo={() => stepNote(id, "undo")} onRedo={() => stepNote(id, "redo")} features={features} onHandout={() => setHandout(true)} tools={tools} busy={busy}
              editable={section.noteEditable ? section.noteEditable(d) : true} />
            {section.afterNote?.(ctx)}
            <View style={sc.card}>
              <Pressable onPress={() => { tap(); setDetails((v) => !v); }} style={st.fold} accessibilityRole="button" accessibilityState={{ expanded: details }}>
                <View style={{ flex: 1 }}>
                  <Text style={st.foldTitle}>{section.review ? "Review stage drafts and dictation" : section.noTranscript ? "Patient details" : "Transcript and patient details"}</Text>
                  <Text style={sc.meta} numberOfLines={2}>{section.review ? [d.label, d.patient.age, d.patient.gender, d.patient.cc].filter(Boolean).join(" · ") : summary}</Text>
                </View>
                <Icon name={details ? "up" : "down"} size={20} color={colors.subtle} />
              </Pressable>
            </View>
            {details ? section.review ? section.review(ctx) : (
              <>
                {recorder}
                {patient}
                {transcript}
                {sections}
                {need ? null : <Button icon="refresh" label="Write again" busy={busy === "write"} disabled={recordingPending} onPress={write} />}
              </>
            ) : null}
          </>
        ) : (
          <>
            {recorder}
            {patient}
            {transcript}
            {sections}
          </>
        )}
      </KeyboardScroll>

      <Sheet open={menu} title={def.name} onClose={() => setMenu(false)}>
        <View style={{ paddingVertical: 6 }}>
          <MenuRow icon="lists" label="Load saved…" onPress={() => { setMenu(false); setLoadSaved(true); }} />
          <MenuRow icon="plus" label="New Patient" onPress={newPatient} />
          {d.transcript.trim() ? <MenuRow icon="note" label="Use transcript in another note" onPress={() => { setMenu(false); setAnother(true); }} /> : null}
          {hasNote && !need && !recordingPending ? <MenuRow icon="refresh" label="Write again" onPress={() => { setMenu(false); write(); }} /> : null}
          {d.dirty || d.saveState !== "saved" ? <MenuRow icon="download" label={d.type === "ed" ? (d.details.ed?.finalized ? "Save final note" : "Save draft") : "Save now"} onPress={manualSave} /> : null}
          <MenuRow icon="share" label="Share" onPress={() => { setMenu(false); Share.share({ message: d.note || d.transcript }).catch(() => {}); }} />
          {live ? <MenuRow icon="trash" label="Discard recording" danger onPress={() => { setMenu(false); setConfirm("discard"); }} /> : null}
          <MenuRow icon="trash" label="Delete encounter" danger onPress={() => { setMenu(false); setConfirm("delete"); }} />
        </View>
      </Sheet>
      <RefineSheet open={refine} title={section.refineTitle || "Refine"} onClose={() => setRefine(false)} busy={busy}
        onRefine={(text) => refineNote(id, text, { model })}
        onShorter={() => shortenNote(id, { model })}
        onMissing={section.whatsMissing ? missingNote : undefined} />
      <HandoutSheet open={handout} onClose={() => setHandout(false)} note={section.copyText ? section.copyText(d) : d.note} age={d.patient.age} model={model || undefined} />
      <NoteTypeSheet open={another} onClose={() => setAnother(false)} title="Use transcript in another note" current={null}
        only={(t) => !!noteType(t).kind} onChoose={useTranscriptIn} />
      <LoadSavedSheet open={loadSaved} onClose={() => setLoadSaved(false)} type={d.type} onOpen={openSaved} />
      <Confirm open={confirm === "discard"} title="Discard this recording?" message="The audio is deleted and can't be recovered." confirmLabel="Discard" destructive
        onCancel={() => setConfirm("")} onConfirm={async () => {
          setConfirm("");
          await discardRecording();
          if (isEmpty(d)) { await forgetDraft(id); router.back(); }
        }} />
      <Confirm open={confirm === "delete"} title="Delete this encounter?" message="It's deleted here and on the website." confirmLabel="Delete for good" destructive
        onCancel={() => setConfirm("")} onConfirm={async () => {
          setConfirm("");
          // The recording running for it, if any, and its recordings on the phone go with it (forgetDraft).
          await deleteEncounter(id);
          qc.invalidateQueries({ queryKey: ["encounters"] });
          if (router.canGoBack()) router.back(); else router.replace("/scribe");
        }} />
      <Confirm open={confirm === "deleteRecording"} title="Delete this recording?" message="It hasn't been transcribed. A copy stays on the server for 24 hours." confirmLabel="Delete" destructive
        onCancel={() => setConfirm("")} onConfirm={async () => {
          setConfirm("");
          if (failedRec) await removeRecording(failedRec);
          if (isEmpty(d)) { await forgetDraft(id); if (router.canGoBack()) router.back(); else router.replace("/scribe"); }
        }} />
    </SafeAreaView>
  );
}

/** Whether the app is in front (not in the background or behind the app switcher). */
function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== "background" && AppState.currentState !== "inactive");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => setActive(next === "active"));
    return () => sub.remove();
  }, []);
  return active;
}

function MenuRow({ icon, label, onPress, danger }: { icon: IconName; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [sc.sheetRow, pressed && { backgroundColor: colors.bg }]} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name={icon} size={22} color={danger ? "#dc2626" : colors.text} />
      <Text style={[sc.sheetText, danger && sc.danger]}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { ...page, padding: gutter, gap: 12, paddingBottom: 24 },
  hint: { color: colors.warnFg, fontSize: 13.5, fontWeight: "600" },
  conflict: { backgroundColor: colors.dangerSoft, borderRadius: 12, borderWidth: 1, borderColor: colors.dangerBd, padding: 12, gap: 10 },
  writeError: { backgroundColor: colors.dangerSoft, borderRadius: 12, borderWidth: 1, borderColor: colors.dangerBd, padding: 12, gap: 10 },
  conflictText: { color: colors.dangerFg, fontSize: 14.5, fontWeight: "600", lineHeight: 20 },
  fold: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 },
  foldTitle: { color: colors.text, fontSize: 15.5, fontWeight: "700" },
});

export type { Draft };
