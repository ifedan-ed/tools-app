// Recordings waiting to be transcribed. A recording is kept on the phone (the
// app's own private folder) until the server has turned it into text, so a
// visit recorded with no signal is not lost: it is sent as soon as there is a
// connection, oldest first, and the audio is deleted once its transcript is
// back. The transcript then waits here until it is handed to the note it was
// recorded for (lib/scribe/store.ts: `draftId`, and where in that note it
// belongs, `target`), which happens whether or not the note's page is open,
// and the recording then leaves this list (deliverTranscripts). Until then it
// stays on the phone with no expiry, until the person removes it or signs out
// (clearRecordings; a session the server ended keeps them, lib/kept.ts) — unlike the server's copies (24 hours for the audio, the
// auto-delete days for the saved encounter). docs/mobile-app.md.
//
// While a recording goes up, how much of it has gone is heard (lib/api.ts
// upload with onProgress) and kept in memory only — "Uploading 64%" — never
// written to the phone. A transcription the server couldn't do still leaves
// the recording on the server for 24 hours (its backupId), so it can be
// transcribed again from there (Use server backup, lib/scribe/backups.ts).
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { requireOptionalNativeModule } from "expo";
import { Directory, File, Paths } from "expo-file-system";

import { ApiError, upload } from "./api";
import { filePart } from "./filePart";
import { isOnline } from "./net";
import { recordingSaved, transcriptSettled } from "./transcriptNotice";

export type Kind = "encounter" | "dictation";

export type Recording = {
  id: string;
  uri: string;
  kind: Kind;
  at: number;
  durationMs: number;
  status: "waiting" | "sending" | "failed" | "ready";
  transcript?: string;
  error?: string;
  backupId?: number | null;
  /** The note written from it, once there is one, and the saved encounter. */
  note?: string;
  /** Which note it becomes (lib/noteTypes.ts): chosen on Scribe before it was
   * recorded, changeable on the Record screen until the note is written.
   * Missing on a recording from before the choice: the HPI. */
  noteType?: NoteType;
  encounterId?: number;
  /** The Scribe note it belongs to (lib/scribe/drafts.ts); missing on one from before the redesign. */
  draftId?: string;
  /** Where in that note its words go: the transcript, an ED stage, a Hospital Course field, SSHADESS. */
  target?: Target;
  /** /transcribe's module, the website's name for where it was recorded (the server backup's label). */
  module?: string;
};

/** Where a recording's transcript lands in its note: "transcript", "stage:2" (an ED stage),
 * "field:hp" (a Hospital Course document) or "shadess" (the Well Visit's SSHADESS). */
export type Target = "transcript" | "shadess" | `stage:${number}` | `field:${string}`;

export type NoteType = "hpi" | "soap" | "subjective" | "picu" | "sickvisit" | "wellvisit" | "ed";

const KEY = "pa:recordings";
const web = Platform.OS === "web";
let items: Recording[] = [];
let loaded = false;
let running: Promise<void> | null = null;
const listeners = new Set<() => void>();

async function load() {
  if (loaded) return;
  // Recordings already waiting are left out of backups too.
  if (!web) { try { recordingsDir(); } catch { /* made when the first recording is kept */ } }
  try { items = JSON.parse((await AsyncStorage.getItem(KEY)) || "[]"); } catch { items = []; }
  // A send cut off by the app closing is simply sent again.
  items = items.map((r) => (r.status === "sending" ? { ...r, status: "waiting" } : r));
  loaded = true;
}

// Whether the last write of the list reached the phone. Each write is the
// whole list, so once one succeeds the phone holds everything in it; until
// then (Android's storage is capped at 6 MB, and refuses a write once full)
// the list is in memory only, and a kill loses what was added since.
let written = true;

async function persist() {
  // Let go of (dropRecordings): what a send still going has to say is not this list's.
  if (!loaded) return;
  items = [...items];
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(items));
    written = true;
  } catch {
    // Storage full: still in memory, and sent from there while the app runs.
    written = false;
  }
  listeners.forEach((l) => l());
}

/** Whether the queue on the phone holds every recording in it (false while the phone refuses to write
 * it): Scribe's note of a recording (lib/liveRecording.ts) is let go only then. */
export function queueSaved(): boolean {
  return written;
}

function update(id: string, patch: Partial<Recording>) {
  items = items.map((r) => (r.id === id ? { ...r, ...patch } : r));
  return persist();
}

// The app's own iOS module (modules/no-backup); absent on Android and the web.
const NoBackup = requireOptionalNativeModule<{ exclude(uri: string): boolean }>("NoBackup");

/** Leaves a folder of raw visit audio out of iCloud and computer backups (iPhone only; best effort):
 * this queue's folder, and the one Scribe records into (lib/liveRecording.ts). */
export function excludeFromBackup(uri: string): void {
  try { NoBackup?.exclude(uri); } catch { /* kept, only not excluded */ }
}

export const RECORDINGS_DIR = "recordings";

function recordingsDir(): Directory {
  const dir = new Directory(Paths.document, RECORDINGS_DIR);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  // Raw visit audio stays out of iCloud and computer backups: the folder is
  // kept on the phone (the system never clears it) but never copied off it.
  excludeFromBackup(dir.uri);
  return dir;
}

/** A file's ending, ".aac" or ".m4a"; none: "". */
export const extensionOf = (uri: string) => /\.[A-Za-z0-9]{1,5}$/.exec(uri.split(/[?#]/)[0])?.[0].toLowerCase() ?? "";

// The same file, however its address was written (file:/// or file:/, %20 or a space).
const pathOf = (uri: string) => { try { return decodeURI(uri.replace(/^file:\/*/, "/")); } catch { return uri; } };

/** Moves the recorder's file somewhere the system won't clear, and queues it. `to` says which Scribe
 * note it belongs to and where in it, and the module it is transcribed under. The file keeps its
 * ending: ".aac" for Scribe's recordings (ADTS, lib/voice.ts SCRIBE_VOICE), ".m4a" for the
 * dictations and for a phone that refused ADTS. `at`: when it was recorded — a recording the app
 * lost to a kill and finds at its next launch (lib/liveRecording.ts) gives its file's last write,
 * and may already be in the queue's folder, killed between the move and the queue being saved. */
export async function addRecording(sourceUri: string, kind: Kind, durationMs: number, id: string, noteType?: NoteType,
  to: { draftId?: string; target?: Target; module?: string } = {}, at: number = Date.now()): Promise<Recording> {
  await load();
  let uri = sourceUri;
  if (!web) {
    const dest = new File(recordingsDir(), `${id}${extensionOf(sourceUri) || ".m4a"}`);
    if (pathOf(dest.uri) !== pathOf(sourceUri)) await new File(sourceUri).move(dest);
    uri = dest.uri;
  }
  const rec: Recording = {
    id, uri, kind, at, durationMs, status: "waiting", ...(noteType ? { noteType } : {}),
    ...(to.draftId ? { draftId: to.draftId } : {}), ...(to.target ? { target: to.target } : {}), ...(to.module ? { module: to.module } : {}),
  };
  items.push(rec);
  await persist();
  recordingSaved();
  processRecordings();
  return rec;
}

function deleteAudio(uri: string) {
  if (web) return;
  try { const f = new File(uri); if (f.exists) f.delete(); } catch { /* already gone */ }
}

// --- how much of each upload has gone (memory only) ---------------------------

let progress: Record<string, number> = {};
const progressListeners = new Set<() => void>();
function setProgress(id: string, fraction: number | null) {
  const next = { ...progress };
  if (fraction == null) delete next[id];
  else next[id] = fraction;
  progress = next;
  progressListeners.forEach((l) => l());
}

/** How much of each recording being sent has gone up, 0 to 1, by id. */
export function useUploadProgress(): Record<string, number> {
  return useSyncExternalStore(
    (fn) => { progressListeners.add(fn); return () => { progressListeners.delete(fn); }; },
    () => progress, () => progress,
  );
}

export function getUploadProgress(): Record<string, number> {
  return progress;
}

export function onUploadProgress(fn: () => void): () => void {
  progressListeners.add(fn);
  return () => { progressListeners.delete(fn); };
}

/** The module a recording is transcribed under: its own, or (from before the redesign) by what was recorded. */
export const moduleOf = (rec: Pick<Recording, "kind" | "module">) => rec.module || (rec.kind === "dictation" ? "dictation" : "encounter");

async function transcribe(rec: Recording) {
  const form = new FormData();
  let xhrForm: (() => FormData) | undefined;
  if (web) {
    const blob = await (await fetch(rec.uri)).blob();
    form.append("audio", blob, `${rec.id}.webm`);
  } else {
    // Scribe's ADTS (".aac") goes as what it is; the server makes it an .m4a
    // before the speech service sees it (src/utils/audioUpload.js).
    const [name, type] = extensionOf(rec.uri) === ".aac" ? [`${rec.id}.aac`, "audio/aac"] : [`${rec.id}.m4a`, "audio/mp4"];
    form.append("audio", filePart(rec.uri, name, type) as any);
    // React Native's own XMLHttpRequest reads a file part by its uri.
    xhrForm = () => {
      const f = new FormData();
      f.append("audio", { uri: rec.uri, name, type } as any);
      f.append("module", moduleOf(rec));
      if (rec.backupId) f.append("retry_of", String(rec.backupId));
      return f;
    };
  }
  form.append("module", moduleOf(rec));
  if (rec.backupId) form.append("retry_of", String(rec.backupId));
  try {
    return await upload<{ text: string; backupId?: number | null }>("/transcribe", form, { onProgress: (f) => setProgress(rec.id, f), xhrForm });
  } finally {
    setProgress(rec.id, null);
  }
}

/** Sends every recording still waiting, one at a time, while online. */
export function processRecordings(): Promise<void> {
  if (running) return running;
  running = (async () => {
    await load();
    for (const rec of items.filter((r) => r.status === "waiting")) {
      if (!isOnline()) break;
      await update(rec.id, { status: "sending", error: undefined });
      try {
        const got = await transcribe(rec);
        // Put aside meanwhile for its owner (lib/handover.ts), audio and all: it is sent again then.
        if (!getRecording(rec.id)) break;
        const text = String(got.text || "").trim();
        if (!text) {
          await update(rec.id, { status: "failed", error: "Nothing was heard in this recording", backupId: got.backupId ?? null });
          transcriptSettled(getRecording(rec.id));
          continue;
        }
        deleteAudio(rec.uri);
        await update(rec.id, { status: "ready", transcript: text, backupId: got.backupId ?? null });
        transcriptSettled(getRecording(rec.id));
      } catch (e: any) {
        const status = e instanceof ApiError ? e.status : 0;
        // The server kept the audio even so: a later try sends retry_of rather than keeping a second copy.
        const kept = e instanceof ApiError && e.data?.backupId ? { backupId: Number(e.data.backupId) } : {};
        // No connection, the session over, or the server busy: wait for the next chance.
        if (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500) {
          await update(rec.id, { status: "waiting", error: status === 0 || status === 401 ? undefined : e.message, ...kept });
          if (status === 0 || status === 401) break;
        } else {
          await update(rec.id, { status: "failed", error: e.message || "Transcription failed", ...kept });
          transcriptSettled(getRecording(rec.id));
        }
      }
    }
  })().finally(() => { running = null; });
  return running;
}

export function retryRecording(id: string) {
  return update(id, { status: "waiting", error: undefined }).then(() => processRecordings());
}

export function setTranscript(id: string, transcript: string) {
  return update(id, { transcript });
}

export function setNoteType(id: string, noteType: NoteType) {
  return update(id, { noteType });
}

/** A transcript got another way (the server's backup of the same audio): ready, and the phone's copy of the audio gone. */
export async function completeRecording(id: string, transcript: string, backupId?: number | null) {
  await load();
  const rec = items.find((r) => r.id === id);
  if (!rec) return;
  deleteAudio(rec.uri);
  await update(id, { status: "ready", transcript, error: undefined, ...(backupId ? { backupId } : {}) });
}

/** Ties a recording to its Scribe note (one from before the redesign gets a note made for it). */
export function setRecordingDraft(id: string, draftId: string, target: Target = "transcript") {
  return update(id, { draftId, target });
}

export function setNote(id: string, note: string, encounterId?: number, noteType?: NoteType) {
  return update(id, { note, ...(encounterId ? { encounterId } : {}), ...(noteType ? { noteType } : {}) });
}

export async function removeRecording(id: string) {
  await load();
  const rec = items.find((r) => r.id === id);
  if (rec) deleteAudio(rec.uri);
  items = items.filter((r) => r.id !== id);
  await persist();
}

export async function clearRecordings() {
  await load();
  items.forEach((r) => deleteAudio(r.uri));
  items = [];
  await persist();
}

/** The phone changing hands (lib/handover.ts): the list is let go of, then read again as storage has it. */
export function dropRecordings() {
  loaded = false;
  items = [];
}
export async function reloadRecordings() {
  await load();
  listeners.forEach((l) => l());
}

function snapshot() {
  return items;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function useRecordings(): Recording[] {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function getRecording(id: string): Recording | undefined {
  return items.find((r) => r.id === id);
}

/** Every recording on the phone, for code that isn't a component. */
export function getRecordings(): Recording[] {
  return items;
}

/** Called after every change to the list (and once it has been read from the phone). */
export function onRecordingsChange(fn: () => void): () => void {
  return subscribe(fn);
}

/** Resolves once the list has been read from the phone. */
export function recordingsLoaded(): Promise<void> {
  return load();
}

load().then(() => { listeners.forEach((l) => l()); processRecordings(); });
