// One vocabulary for where every Scribe note stands, read the same way by the
// list's status chips, the now-recording bar and the note's page: the
// recording going (lib/recorder.ts), the recordings waiting on the phone or
// being sent (lib/recordings.ts, with how much has gone up), and the drafts
// (lib/scribe/drafts.ts) with their transcript, note and save state.
//
// Every recording belongs to a draft: Start makes one, and a recording from
// before the redesign gets one made for it here, of the type it was recorded
// as. A transcript is handed to its draft — the place it was meant for: the
// transcript, an ED stage, a Hospital Course field, SSHADESS — as soon as it
// is back, whether or not the page is open (deliverTranscripts), and the
// recording, already without its audio, is then let go of.
import { useMemo, useSyncExternalStore } from "react";

import { isOnline, onOnlineChange, useOnline } from "../net";
import { fromLegacy, missing, noteType, type TypeId } from "../noteTypes";
import {
  discardRecording, getRecorderSnapshot, onRecorderChange, stopRecording, useRecorderBySecond, useRecorderStatus, type RecorderSnapshot,
} from "../recorder";
import {
  getRecordings, getUploadProgress, onRecordingsChange, onUploadProgress, recordingsLoaded, removeRecording, setRecordingDraft, useRecordings,
  useUploadProgress, type Recording,
} from "../recordings";
import { clock } from "../format";
import {
  blankPatient, draftsLoaded, getDraft, getDrafts, isEmpty, newDraft, onDraftsChange, removeDraft, updateDraft, useDraft, useDrafts, type Draft,
} from "./drafts";

export type Tone = "recording" | "attention" | "working" | "ready" | "failed" | "neutral";

/** Where a note stands. */
export type ItemState =
  | { k: "recording"; ms: number }
  | { k: "paused"; ms: number; interrupted: boolean }
  | { k: "unsaved"; ms: number }
  | { k: "saving" }
  | { k: "waiting" }
  | { k: "uploading"; pct: number }
  | { k: "transcribing" }
  | { k: "failed"; error: string; recId: string; backupId?: number | null }
  | { k: "ready"; opened: boolean }
  | { k: "needs"; field: "cc" | "age" }
  | { k: "writing" }
  | { k: "writeQueued" }
  | { k: "conflict" }
  | { k: "savesOnline" }
  | { k: "savingNote" }
  | { k: "edDraft"; stage: number }
  | { k: "edFinal" }
  | { k: "saved" }
  | { k: "empty" };

export type ScribeItem = {
  /** The draft's id: its page is /scribe/<id>. */
  id: string;
  draft: Draft;
  type: TypeId;
  /** Recordings for it not yet handed over (waiting, being sent, failed, or ready on the phone). */
  recordings: Recording[];
  state: ItemState;
  /** The patient label, or "Encounter HPI · 10:42" until it has one. */
  title: string;
  /** "Encounter HPI · 10:42 · 14 min" ("Encounter HPI · 14 min" when the title is the automatic one) */
  meta: string;
  /** A recording whose note was deleted while it ran (orphanItem): the bar's only way to stop it. */
  orphan?: boolean;
};

const hhmm = (at: number) => { const d = new Date(at); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
const minutes = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

export function titleOf(d: Draft): string {
  return d.label.trim() || `${noteType(d.type).name} · ${hhmm(d.createdAt)}`;
}

/** The row's second line: the type, the time (unless the title, being the automatic "Sick Visit · 9:58",
 * already says it) and how long was recorded — its recordings still on the phone (waiting, being sent,
 * failed) counted too. "Sick Visit · 6 min", "Bed 4 · Encounter HPI · 11:05 · 9 min". */
export function metaOf(d: Draft, recs: Pick<Recording, "id" | "durationMs">[] = []): string {
  const ms = d.recorded.reduce((sum, r) => sum + r.durationMs, 0)
    + recs.filter((r) => !d.recorded.some((x) => x.id === r.id)).reduce((sum, r) => sum + (r.durationMs || 0), 0);
  const automatic = !d.label.trim();
  return [noteType(d.type).name, automatic ? "" : hhmm(d.createdAt), ms ? minutes(ms) : ""].filter(Boolean).join(" · ");
}

/** The state a recording on the phone is in. */
function recordingState(r: Recording, online: boolean, pct: number | undefined): ItemState | null {
  if (r.status === "failed" || (r.status === "waiting" && r.error && online)) return { k: "failed", error: r.error || "Transcription failed", recId: r.id, backupId: r.backupId };
  if (r.status === "sending") return pct != null && pct < 1 ? { k: "uploading", pct } : pct != null ? { k: "transcribing" } : { k: "uploading", pct: 0 };
  if (r.status === "waiting") return online ? { k: "uploading", pct: 0 } : { k: "waiting" };
  return null;
}

// Which of a note's recordings speaks for it: the one needing the person most.
const RECORDING_RANK: Record<string, number> = { failed: 0, uploading: 1, transcribing: 2, waiting: 3 };

/** Where one note stands, from its draft, its recordings, the recorder and the connection. */
export function stateOf(d: Draft, recs: Recording[], snap: Pick<RecorderSnapshot, "phase" | "draftId" | "durationMs" | "interrupted">, online: boolean,
  progress: Record<string, number> = {}): ItemState {
  if (snap.draftId === d.id && snap.phase !== "idle") {
    if (snap.phase === "recording") return { k: "recording", ms: snap.durationMs };
    if (snap.phase === "paused") return { k: "paused", ms: snap.durationMs, interrupted: !!snap.interrupted };
    if (snap.phase === "unsaved") return { k: "unsaved", ms: snap.durationMs };
    return { k: "saving" };
  }
  const pending = recs.filter((r) => r.status !== "ready")
    .map((r) => recordingState(r, online, progress[r.id]))
    .filter((s): s is ItemState => !!s)
    .sort((a, b) => (RECORDING_RANK[a.k] ?? 9) - (RECORDING_RANK[b.k] ?? 9));
  if (pending.length) return pending[0];
  // A transcript still on the phone (ready, not yet handed to the draft) counts as the draft's, and so
  // does a note written from it there.
  const hasTranscript = !!d.transcript.trim() || recs.some((r) => r.status === "ready" && r.transcript && !r.note);
  const hasNote = !!d.note.trim() || recs.some((r) => !!r.note);
  if (d.saveState === "conflict") return { k: "conflict" };
  if (!hasNote) {
    if (d.pendingWrite) return { k: "writeQueued" };
    if (hasTranscript) {
      const need = noteType(d.type).needs;
      if (need && missing(d.type, { age: d.patient.age, cc: d.patient.cc })) return { k: "needs", field: need };
      return { k: "ready", opened: d.opened };
    }
  }
  if (d.dirty || d.saveState === "local" || d.saveState === "offline" || d.saveState === "error") {
    if (!hasNote && !hasTranscript && isEmpty(d)) return { k: "empty" };
    if (!d.note.trim()) return { k: "saved" };
    return d.saveState === "saving" ? { k: "savingNote" } : { k: "savesOnline" };
  }
  if (d.saveState === "saving") return { k: "savingNote" };
  if (d.type === "ed") {
    if (d.status === "final" || d.details?.ed?.finalized) return { k: "edFinal" };
    const stages = d.details?.ed?.stages?.length || 0;
    if (stages) return { k: "edDraft", stage: d.details?.ed?.stage || stages };
  }
  return { k: "saved" };
}

/** "Uploading 64%", or "Uploading…" until any of it is heard to have gone. */
export const uploadingWords = (pct: number) => (pct > 0 ? `Uploading ${Math.round(pct * 100)}%` : "Uploading…");

/** The list's chip for a state, or null for none (a chevron). */
export function chipFor(s: ItemState): { label: string; tone: Tone } | null {
  switch (s.k) {
    case "recording": return { label: `Recording ${clock(s.ms)}`, tone: "recording" };
    case "paused": return { label: "Paused", tone: "attention" };
    case "unsaved": return { label: "Recording not saved", tone: "attention" };
    case "saving": return { label: "Saving…", tone: "working" };
    case "waiting": return { label: "Waiting for signal", tone: "attention" };
    case "uploading": return { label: uploadingWords(s.pct), tone: "working" };
    case "transcribing": return { label: "Transcribing…", tone: "working" };
    case "failed": return { label: "Couldn't transcribe", tone: "failed" };
    case "ready": return { label: "Transcript ready", tone: "ready" };
    case "needs": return { label: s.field === "cc" ? "Needs chief complaint" : "Needs age", tone: "attention" };
    case "writing": return { label: "Writing…", tone: "working" };
    case "writeQueued": return { label: "Writes when online", tone: "attention" };
    case "conflict": return { label: "Changed elsewhere", tone: "failed" };
    case "savesOnline": return { label: "Saves when online", tone: "attention" };
    case "savingNote": return { label: "Saving…", tone: "working" };
    case "edDraft": return { label: `Stage ${s.stage} draft`, tone: "neutral" };
    case "edFinal": return { label: "Final", tone: "neutral" };
    default: return null;
  }
}

/** In progress, in the order the person needs them: what failed, what needs a field, transcripts to review,
 * what is being sent, what waits for signal, what waits to be saved. Null: not in progress (the date groups). */
export function progressRank(s: ItemState): number | null {
  switch (s.k) {
    case "recording": case "paused": case "unsaved": case "saving": return -1;
    case "failed": case "conflict": return 0;
    case "needs": return 1;
    case "ready": return 2;
    case "uploading": case "transcribing": case "writing": case "savingNote": return 3;
    case "waiting": case "writeQueued": return 4;
    case "savesOnline": return 5;
    default: return null;
  }
}

/** What the now-recording bar shows, most pressing first: the recording going, then a failed
 * transcription, a transcript ready to review (one whose note needs a field — Sick Visit's chief
 * complaint, Well Visit's age — first), one being transcribed, uploaded, or waiting for signal. */
export function barRank(s: ItemState, d: Draft): number | null {
  switch (s.k) {
    case "recording": case "paused": case "unsaved": case "saving": return 0;
    case "failed": return 1;
    case "needs": return !d.opened && !d.barDismissed ? 1.5 : null;
    case "ready": return !s.opened && !d.barDismissed ? 2 : null;
    case "transcribing": return 3;
    case "uploading": return 4;
    case "waiting": return 5;
    default: return null;
  }
}

/** The Scribe tab's number: transcripts ready to review (with or without a field still needed), recordings
 * that failed, and notes changed elsewhere. */
export function badgeCount(items: ScribeItem[]): number {
  return items.filter((i) => needsPerson(i)).length;
}

/** Whether a note waits for the person: counted on the Scribe tab. */
export function needsPerson(i: Pick<ScribeItem, "state" | "draft">): boolean {
  const s = i.state;
  return (s.k === "ready" && !s.opened) || (s.k === "needs" && !i.draft.opened) || s.k === "failed" || s.k === "conflict";
}

/** Every note, with where it stands. */
function buildItem(d: Draft, recordings: Recording[], snap: RecorderSnapshot, online: boolean, progress: Record<string, number>): ScribeItem {
  const recs = recordings.filter((r) => r.draftId === d.id);
  return { id: d.id, draft: d, type: d.type, recordings: recs, state: stateOf(d, recs, snap, online, progress), title: titleOf(d), meta: metaOf(d, recs) };
}

export function buildItems(drafts: Draft[], recordings: Recording[], snap: RecorderSnapshot, online: boolean, progress: Record<string, number>): ScribeItem[] {
  return drafts.map((d) => buildItem(d, recordings, snap, online, progress));
}

/** Every note, with where it stands — the time recorded to the second (the recorder's four ticks a second
 * don't re-render the list). */
export function useScribeItems(): ScribeItem[] {
  const drafts = useDrafts();
  const recordings = useRecordings();
  const snap = useRecorderBySecond();
  const online = useOnline();
  const progress = useUploadProgress();
  return useMemo(() => buildItems(drafts, recordings, snap, online, progress), [drafts, recordings, snap, online, progress]);
}

/** One note, with where it stands: changes only with that note (its draft, its recordings, the recorder's
 * phase), never with another note's edits or the recording's time — the recorder card reads that itself. */
export function useScribeItem(id: string | null | undefined): ScribeItem | undefined {
  const d = useDraft(id);
  const recordings = useRecordings();
  const snap = useRecorderStatus();
  const online = useOnline();
  const progress = useUploadProgress();
  return useMemo(() => (d ? buildItem(d, recordings, snap, online, progress) : undefined), [d, recordings, snap, online, progress]);
}

// The Scribe tab's number, worked out when anything it depends on changes, and a component re-rendered
// only when the number does (the tab bar isn't re-rendered with each keystroke or recorder tick).
let badgeVersion = 0;
let badgeAt = -1;
let badge = 0;
const bumpBadge = () => { badgeVersion += 1; };
function subscribeBadge(fn: () => void): () => void {
  const wrap = () => { bumpBadge(); fn(); };
  const offs = [onDraftsChange(wrap), onRecordingsChange(wrap), onRecorderChange(wrap), onOnlineChange(wrap), onUploadProgress(wrap)];
  return () => { offs.forEach((off) => { off(); }); };
}
function getBadge(): number {
  if (badgeAt !== badgeVersion) {
    badgeAt = badgeVersion;
    badge = badgeCount(currentItems(getRecorderSnapshot(), isOnline(), getUploadProgress()));
  }
  return badge;
}

export function useBadgeCount(): number {
  return useSyncExternalStore(subscribeBadge, getBadge, getBadge);
}

// --- recordings from before the redesign ---------------------------------------

/** Gives a recording with no note of its own a draft of the type it was recorded as. */
export function adoptRecording(r: Recording): string {
  if (r.draftId && getDraft(r.draftId)) return r.draftId;
  const { type, variant } = fromLegacy(r.kind, r.noteType);
  const d = newDraft(type, variant, {
    createdAt: r.at, recorded: [{ id: r.id, at: r.at, durationMs: r.durationMs }],
    ...(r.note ? { note: r.note, encounterId: r.encounterId, saveState: r.encounterId ? "saved" : "local", opened: true } : {}),
  });
  setRecordingDraft(r.id, d.id);
  return d.id;
}

// --- letting a note go ----------------------------------------------------------------

/** Whether the recorder is busy with this note right now (recording, paused, or saving its Stop). */
export function recordingFor(id: string): boolean {
  const snap = getRecorderSnapshot();
  return snap.phase !== "idle" && snap.draftId === id;
}

/** Lets a note go from the phone, with everything recorded for it: a recording running for it is
 * stopped and its audio thrown away (one being saved by Stop is let finish, then deleted), and its
 * recordings still on the phone are deleted — none is left to make a new note of itself later
 * (adoptRecording), and the microphone is never left on with nothing on screen to stop it. Every
 * place a note is deleted goes through here, never removeDraft alone. */
export async function forgetDraft(id: string): Promise<void> {
  const snap = getRecorderSnapshot();
  if (snap.draftId === id && snap.phase !== "idle") {
    if (snap.phase === "finishing") await stopRecording();
    // Stop can leave a closed file awaiting a retry. The user explicitly
    // deleted this note. A recorder started for another note must stay on.
    if (recordingFor(id)) await discardRecording();
  }
  await recordingsLoaded();
  for (const r of getRecordings()) if (r.draftId === id) await removeRecording(r.id);
  await removeDraft(id);
}

/** The bar's row for a recording whose note is gone from the phone (deleted while it ran): it
 * still shows, with Pause and Stop, so the microphone is never left on with no way to stop it. */
export function orphanItem(snap: RecorderSnapshot, drafts: Draft[]): ScribeItem | null {
  if (snap.phase === "idle" || (snap.draftId && drafts.some((d) => d.id === snap.draftId))) return null;
  const { type, variant } = fromLegacy(snap.kind || "encounter", snap.noteType || undefined);
  const now = Date.now();
  const draft: Draft = {
    id: snap.draftId || "recording", type, ...(variant ? { variant } : {}), createdAt: now, updatedAt: now, label: "", patient: blankPatient(),
    details: {}, transcript: "", clinicianNotes: "", note: "", idempotencyKey: "", saveState: "local", dirty: false, opened: false, delivered: [], recorded: [],
  };
  return { id: draft.id, draft, type, recordings: [], state: stateOf(draft, [], { ...snap, draftId: draft.id }, true), title: titleOf(draft), meta: "", orphan: true };
}

// --- handing transcripts to their notes ------------------------------------------

let delivering = false;

/** Two pieces of text as one, on a new paragraph. */
const joined = (before: string, words: string) => (before.trim() ? `${before.replace(/\s+$/, "")}\n\n${words}` : words);
/** A field's text and new words on a line of their own, as the website's Dictate adds them (recordingModules.js appendLine). */
const onNewLine = (before: string, words: string) => (before.trim() ? `${before.replace(/\s+$/, "")}\n${words}` : words);

/** A transcript with the clinician's notes typed while recording added under "Clinician notes:". */
export const joinedNotes = (transcript: string, notes: string) => (notes.trim() ? joined(transcript, `Clinician notes: ${notes.trim()}`) : transcript);

/** What a draft becomes once a recording's words are added where they were meant to go. */
export function withTranscript(d: Draft, r: Pick<Recording, "id" | "target" | "transcript" | "at" | "durationMs">): Partial<Draft> {
  const words = String(r.transcript || "").trim();
  const target = r.target || "transcript";
  const base: Partial<Draft> = {
    delivered: [...d.delivered, r.id],
    // A server backup transcribed again has no length on the phone: not listed as a recording made here.
    recorded: d.recorded.some((x) => x.id === r.id) || !r.durationMs ? d.recorded : [...d.recorded, { id: r.id, at: r.at, durationMs: r.durationMs }],
    transcribedAt: Date.now(),
  };
  if (target === "transcript") {
    return { ...base, transcript: joinedNotes(joined(d.transcript, words), d.clinicianNotes), clinicianNotes: "", opened: false, barDismissed: false };
  }
  if (target === "shadess") {
    const sh = d.details.shadess || {};
    return { ...base, details: { ...d.details, shadess: { ...sh, transcript: onNewLine(sh.transcript || "", words) } } };
  }
  if (target.startsWith("stage:")) {
    const n = Number(target.slice(6));
    const ed = d.details.ed || { stage: 1, stages: [] };
    if (n === (ed.stage || 1) || !ed.stages?.[n - 1]) {
      return { ...base, transcript: joinedNotes(joined(d.transcript, words), d.clinicianNotes), clinicianNotes: "", opened: false, barDismissed: false };
    }
    const stages = ed.stages.map((s: any, i: number) => (i === n - 1 ? { ...s, transcript: joined(s.transcript || "", words) } : s));
    return { ...base, details: { ...d.details, ed: { ...ed, stages } } };
  }
  // field:<name>: a Hospital Course document — "ed", "hp" or "note:<index>".
  const field = target.slice(6);
  const hc = d.details.hospital || {};
  if (field === "ed" || field === "hp") {
    const doc = hc[field] || {};
    return { ...base, details: { ...d.details, hospital: { ...hc, [field]: { ...doc, content: onNewLine(doc.content || "", words) } } } };
  }
  if (field.startsWith("note:")) {
    const i = Number(field.slice(5));
    const notes = [...(hc.notes || [])];
    while (notes.length <= i) notes.push({ date: "", type: "progress-attending", content: "" });
    notes[i] = { ...notes[i], content: onNewLine(notes[i].content || "", words) };
    return { ...base, details: { ...d.details, hospital: { ...hc, notes } } };
  }
  return { ...base, transcript: joined(d.transcript, words) };
}

/** Hands every transcript that is back to its note, page open or not, then lets the recording go. */
export async function deliverTranscripts(): Promise<void> {
  if (delivering) return;
  delivering = true;
  try {
    await Promise.all([recordingsLoaded(), draftsLoaded()]);
    for (const r of getRecordings()) {
      const id = r.draftId && getDraft(r.draftId) ? r.draftId : adoptRecording(r);
      if (r.status !== "ready" || !r.transcript) continue;
      const d = getDraft(id);
      if (!d) continue;
      if (!d.delivered.includes(r.id)) updateDraft(id, (cur) => withTranscript(cur, r), { edit: true });
      await removeRecording(r.id);
      onDelivered.forEach((fn) => fn(id));
    }
  } finally {
    delivering = false;
  }
}

const onDelivered = new Set<(draftId: string) => void>();
/** Told when a transcript has been added to a note (the save module saves it then). */
export function onTranscriptDelivered(fn: (draftId: string) => void): () => void {
  onDelivered.add(fn);
  return () => { onDelivered.delete(fn); };
}

/** Gives every recording a note of its own (one from before the redesign gets a draft made for it). */
export async function adoptRecordings(): Promise<void> {
  await Promise.all([recordingsLoaded(), draftsLoaded()]);
  for (const r of getRecordings()) if (!r.draftId || !getDraft(r.draftId)) adoptRecording(r);
}

/** Starts handing transcripts over as they come back. Called once, as the app starts. */
let started = false;
export function startScribeStore() {
  if (started) return;
  started = true;
  onRecordingsChange(() => { deliverTranscripts(); });
  deliverTranscripts();
}

// --- for code that isn't a component -----------------------------------------------

const noProgress: Record<string, number> = {};
export function currentItems(snap: RecorderSnapshot, online: boolean, progress: Record<string, number> = noProgress): ScribeItem[] {
  return buildItems(getDrafts(), getRecordings(), snap, online, progress);
}

// From the start: every recording has its note (one from before the redesign gets one made), and each
// transcript is handed to its note as soon as it is back.
startScribeStore();
