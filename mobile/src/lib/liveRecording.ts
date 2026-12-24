// The recordings being made right now, noted on the phone as they start, so
// that one cut off by the app being swiped away, killed or crashing — or by
// the phone restarting — is not lost: Scribe's
// (components/RecorderProvider.tsx), and the dictations that survive a kill
// (a form's Dictate and Listen in, My Notes' dictation; lib/useDictation.ts
// `survives`). Each records ADTS (lib/voice.ts SCRIBE_VOICE), a file that is
// whole up to its last frame whenever it stops, so at the next launch the
// app finds the note and the file and queues the recording as if Stop had
// been tapped then
// (lib/recordings.ts addRecording): sent to be transcribed, kept 24 hours
// in the server's Audio Backups like any recording, its transcript handed
// to the note it was recorded for, and the note written only when the
// clinician taps "Write the …". A kill loses only what the phone had not yet
// written to the file (docs/mobile-app.md, "Recording").
//
// A dictation's words were going to a place that does not outlive a kill —
// a form's unsaved text, an unsaved note open in My Notes — so one found
// after a kill goes where a dictation that could not be sent goes
// (lib/dictation.ts keepClip): into Scribe's list, as a recording with no
// note of its own, which gets a Dictation note made for it (its transcript
// shown there; nothing written until asked). A note saved in My Notes is
// never written over. Scribe's own Dictate and Listen In are Scribe's
// recorder, and go back to their note's field.
//
// What is noted (AsyncStorage "pa:recording-live", a list): for each file
// being recorded into, or recorded into and not yet seen queued or sent, the
// recording's id, its file's name, its kind, note type, Scribe note, target
// and module, and when it started — written once, before the recorder
// records into that file; nothing is written while it records (its length is
// read from the file's size). A list, not one slot: a recording whose
// recovery failed stays noted while the next one is made, and is tried again
// at the following launch; and a dictation may record while a Scribe
// recording is paused. A note goes once the queue on the phone holds its
// recording (Stop; a recovery; a dictation that could not be sent) — a queue
// the phone could not write (Android's storage is capped at 6 MB) is in
// memory only, so the note stays and still finds the recording after a kill —
// once a dictation's words are back (its file deleted), and on Discard and on
// sign-out, which also empties the folder.
//
// iPhone: should the phone's media services reset mid-recording, expo-audio
// prepares a new recorder on a new file (its handleMediaServicesReset), and
// the recording shows as paused. Resume notes the new file as a part of the
// same recording before it records into it, the earlier file still noted;
// Stop queues each part in order (each a recording of its own, for the same
// note and place, as two recordings made into a note are), and a kill leaves
// every part to the next launch (components/RecorderProvider.tsx).
//
// The file is looked for by its name in the documents folder ("ExpoAudio" on
// an iPhone, "Audio" on Android, LIVE_DIR), because the full path of an
// iPhone app's folder can change between launches; the address it had is
// the second place looked.
//
// Nothing here runs on the app's web build. The website keeps its own
// recordings through a closed tab (public/js/recordingPieces.js).
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Directory, File, Paths } from "expo-file-system";

import { asideFiles } from "./kept";
import {
  addRecording, excludeFromBackup, extensionOf, getRecording, queueSaved, recordingsLoaded, RECORDINGS_DIR,
  type Kind, type NoteType, type Target,
} from "./recordings";

export const LIVE_KEY = "pa:recording-live";

/** The folder in the app's documents expo-audio writes SCRIBE_VOICE into (its ios/AudioUtils.swift
 * createRecordingUrl, Android's AudioRecorder.kt createRecordingFilePath). Only the recordings that
 * survive a kill are written there (Scribe's, and the dictations that do). */
export const liveDirName = () => (Platform.OS === "ios" ? "ExpoAudio" : "Audio");

// A file this small (about half a second) has nothing to transcribe: deleted, not sent.
export const MIN_BYTES = 4096;
// A file changed this recently may still be being written as the app comes
// back: read once more after this long.
export const SETTLE_MS = 2000;
// SCRIBE_VOICE's bytes per millisecond (64 kbit/s and the frames' headers),
// for the length shown on a recording found after a kill (Recorded 4:12);
// the transcript doesn't depend on it.
export const BYTES_PER_MS = 8.4;

export type LiveRecording = {
  v: 1; id: string; name: string; uri: string; kind: Kind; noteType?: NoteType;
  draftId?: string; target?: Target; module?: string; startedAt: number;
};

const native = () => Platform.OS !== "web";

// The noted files this run is still using — recording into, or (a
// dictation's) sending — by the recording's id: never taken for a lost one,
// nor swept away. More than one: a dictation may record while a Scribe
// recording is paused, and a Scribe recording whose media services reset
// goes on in a second file.
const inUse = new Map<string, string>();
const usedNames = () => new Set(inUse.values());

const nameOf = (uri: string) => decodeURIComponent(uri.split(/[?#]/)[0].split("/").pop() || "");
const liveDir = () => new Directory(Paths.document, liveDirName());

/** Whether the recorder's file (its uri now) is the noted one. */
export const isNotedFile = (uri: string | null | undefined, live: LiveRecording) => !!uri && nameOf(uri) === live.name;

/** Leaves the folder the recordings that survive a kill go into out of iCloud and computer backups
 * (iPhone), as the queue's own folder is. After the recorder is prepared: expo-audio makes the folder
 * then. */
export function excludeLiveFolder(): void {
  if (Platform.OS !== "ios") return;
  try { excludeFromBackup(liveDir().uri); } catch { /* kept, only not excluded */ }
}

const valid = (x: any): x is LiveRecording => x?.v === 1 && typeof x.id === "string" && typeof x.name === "string" && !!x.name;

/** The notes on the phone. Throws when they can't be read (the phone's storage failing): nothing is
 * decided on them then. One that can't be made sense of is dropped. */
async function readNotes(): Promise<LiveRecording[]> {
  const raw = await AsyncStorage.getItem(LIVE_KEY);
  if (!raw) return [];
  let list: unknown = null;
  try { list = JSON.parse(raw); } catch { /* unreadable: none */ }
  return Array.isArray(list) ? list.filter(valid) : [];
}

// Every change to the notes reads the list, changes it and writes it back,
// one after another, so two never cross.
let turn: Promise<unknown> = Promise.resolve();
function changeNotes(change: (list: LiveRecording[]) => LiveRecording[]): Promise<void> {
  const run = turn.then(async () => {
    const list = await readNotes();
    const next = change(list);
    if (next.length === list.length && next.every((n, i) => n === list[i])) return;
    if (next.length) await AsyncStorage.setItem(LIVE_KEY, JSON.stringify(next));
    else await AsyncStorage.removeItem(LIVE_KEY);
  });
  turn = run.catch(() => {});
  return run;
}

const dropNote = (id: string) => {
  inUse.delete(id);
  return changeNotes((list) => list.filter((n) => n.id !== id));
};

/** Notes a file about to be recorded into (awaited before it records), beside any other note still on
 * the phone; answers the note. Throws if it could not be written: that file is not protected. */
export async function saveLive(rec: { id: string; uri: string; kind: Kind; noteType?: NoteType | null; to?: { draftId?: string; target?: Target; module?: string } }): Promise<LiveRecording | null> {
  if (!native()) return null;
  const name = nameOf(rec.uri);
  inUse.set(rec.id, name);
  const live: LiveRecording = {
    v: 1, id: rec.id, name, uri: rec.uri, kind: rec.kind, startedAt: Date.now(),
    ...(rec.noteType ? { noteType: rec.noteType } : {}),
    ...(rec.to?.draftId ? { draftId: rec.to.draftId } : {}), ...(rec.to?.target ? { target: rec.to.target } : {}),
    ...(rec.to?.module ? { module: rec.to.module } : {}),
  };
  await changeNotes((list) => [...list.filter((n) => n.id !== live.id), live]);
  return live;
}

/** The recording `id` is in the queue on the phone (Stop), sent and its file deleted (a dictation's
 * words back), or thrown away (Discard): its note goes. */
export async function clearLive(id: string | null | undefined): Promise<void> {
  if (!id) return;
  inUse.delete(id);
  if (!native()) return;
  await dropNote(id);
}

/** This run uses the noted file `id` no more, but its note stays, for the next launch (or the next
 * mount) to find the file: the recorder went away with the recording still going (Android tears the
 * screens down after a swipe while its recording service keeps the app alive), Stop queued it in
 * memory only (the phone would not write the queue), or a dictation could not be kept. */
export function liveRecordingLost(id: string | null | undefined): void {
  if (id) inUse.delete(id);
}

/** A file of the recorder's, deleted (Discard; a recording that never started). */
export function deleteRecordingFile(uri: string | null | undefined): void {
  if (!native() || !uri) return;
  try { const f = new File(uri); if (f.exists) f.delete(); } catch { /* already gone */ }
}

/** Sign-out: every note, and every file in the folder the recordings that survive a kill go into, but
 * those of somebody else the phone keeps work for (lib/kept.ts). */
export async function clearLiveRecording(): Promise<void> {
  inUse.clear();
  if (!native()) return;
  try { await changeNotes(() => []); } catch { /* storage cleared with the rest */ }
  try {
    const aside = new Set(await asideFiles());
    const dir = liveDir();
    if (dir.exists) for (const item of dir.list()) if (item instanceof File && !aside.has(item.name)) item.delete();
  } catch (e) { console.warn("[Recording] could not empty the recording folder", e); }
}

// Where the file may be: in the folder it was recorded into (its full path
// rebuilt: an iPhone app's folder can move between launches), at the address
// it had, or already in the queue's folder (the app killed inside
// addRecording, after the move and before the queue was saved; or a queue
// the phone would not write).
function findFile(live: LiveRecording): File | null {
  const candidates: (() => File)[] = [
    () => new File(liveDir(), live.name),
    () => new File(live.uri),
    () => new File(new Directory(Paths.document, RECORDINGS_DIR), `${live.id}${extensionOf(live.name) || ".aac"}`),
  ];
  for (const make of candidates) {
    try { const f = make(); if (f.exists) return f; } catch { /* not there */ }
  }
  return null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The recoveries asked for, one after another; a recording waits for them
// before it is prepared (recoveryDone), so the tidy-up never takes a file
// just made for a new recording, and a new one never starts over a lost one.
let recovering: Promise<void> = Promise.resolve();

/** Resolves once every recovery asked for so far has run. */
export function recoveryDone(): Promise<void> {
  return recovering;
}

/** At launch, once sign-in has been read: every recording the app lost to a swipe, a kill, a crash or
 * a restart is queued as if Stop had been tapped (`onRecovered`, once, then: the provider's "Saved the
 * earlier recording; it's being transcribed"); with nobody signed in, each is deleted. Then any other
 * file left in the folder the recordings that survive a kill go into is deleted — unless the notes
 * could not be read, when nothing is deleted at all. Each step can run again safely, so being killed
 * or restarted halfway changes nothing. Runs after any recovery already asked for. Never throws. */
export function recoverInterrupted(opts: { signedIn: boolean; onRecovered?: () => void }): Promise<void> {
  recovering = recovering.then(() => recoverNow(opts)).catch((e) => console.warn("[Recording] the search for an earlier recording stopped", e));
  return recovering;
}

async function recoverNow({ signedIn, onRecovered }: { signedIn: boolean; onRecovered?: () => void }): Promise<void> {
  if (!native()) return;
  let notes: LiveRecording[];
  let aside: string[];
  try {
    notes = await readNotes();
    // Noted for somebody who is not signed in now (lib/kept.ts): theirs to find.
    aside = await asideFiles();
  } catch (e) {
    // Which files are recordings to keep can't be told: none is touched, and the next launch looks again.
    console.warn("[Recording] could not read the recordings noted on the phone; nothing is tidied this time", e);
    return;
  }
  // A noted file is never swept away unless it was dealt with: one whose
  // recovery failed is tried again at the next launch.
  const keep = new Set([...aside, ...notes.map((n) => n.name)]);
  let recovered = false;
  for (const live of notes) {
    if (inUse.has(live.id)) continue;
    try {
      if (await queueNoted(live, { signedIn, settle: true })) recovered = true;
      keep.delete(live.name);
    } catch (e) {
      console.warn("[Recording] could not recover the earlier recording", e);
    }
  }
  if (recovered) onRecovered?.();
  sweep(keep);
}

/** A noted file put in the queue as a recording of its own, for its note and place: at launch (above,
 * `settle`: a file written to a moment ago is read again), and at Stop for the earlier part of a
 * recording that went on in a new file (RecorderProvider). Its length is the file's size, its time its
 * last write. A file under MIN_BYTES is deleted instead, and with nobody signed in every file is.
 * The note goes once the queue on the phone holds it. True when it was queued now. Throws if it could
 * not be (the move failing): the note and the file stay, to be tried again. A dictation's note has no
 * Scribe note or target: it goes into Scribe's list, as one that could not be sent does. */
export async function queueNoted(live: LiveRecording, { signedIn = true, settle = false }: { signedIn?: boolean; settle?: boolean } = {}): Promise<boolean> {
  // Dealt with now: this run records into it no more.
  inUse.delete(live.id);
  const file = findFile(live);
  if (!signedIn) {
    // The person it belongs to is gone from this phone: it must not land in the next one's list.
    if (file) deleteRecordingFile(file.uri);
    await dropNote(live.id);
    return false;
  }
  await recordingsLoaded();
  // Stop had queued it; only the note was left — let go once the queue on the phone holds it.
  if (getRecording(live.id)) {
    if (queueSaved()) await dropNote(live.id);
    return false;
  }
  let info = file?.info();
  if (!file || !info?.exists || (info.size ?? 0) < MIN_BYTES) {
    if (file) deleteRecordingFile(file.uri);
    await dropNote(live.id);
    return false;
  }
  if (settle && info.modificationTime && Date.now() - info.modificationTime < SETTLE_MS) {
    await wait(SETTLE_MS);
    info = file.info();
  }
  const size = info.size ?? 0;
  await addRecording(file.uri, live.kind, Math.round(size / BYTES_PER_MS), live.id, live.noteType,
    { draftId: live.draftId, target: live.target, module: live.module }, info.modificationTime || live.startedAt || Date.now());
  // In memory only (the phone would not write the queue): still noted, so a kill now loses nothing.
  if (queueSaved()) await dropNote(live.id);
  return true;
}

/** A noted file's length, from its size (a part the recorder's own clock no longer counts). */
export function lengthOf(live: LiveRecording): number {
  try { return Math.round((findFile(live)?.info().size ?? 0) / BYTES_PER_MS); } catch { return 0; }
}

// Anything else in the folder the recordings that survive a kill go into is
// from a recording no longer noted (its note went, the file stayed: a Discard
// or a start that failed while the app was being killed, or one whose note
// could not be written): deleted. Only there — the queue's own folder and the
// quick microphones' cache are not touched — and never a file in use now,
// nor a noted one not yet dealt with (`keep`).
function sweep(keep: Set<string>) {
  try {
    const dir = liveDir();
    if (!dir.exists) return;
    const used = usedNames();
    for (const item of dir.list()) {
      if (item instanceof File && !used.has(item.name) && !keep.has(item.name)) item.delete();
    }
  } catch (e) {
    console.warn("[Recording] could not tidy the recording folder", e);
  }
}
