// Scribe notes as they stand on this phone: one draft per encounter, written
// to the phone (AsyncStorage) as it changes, so nothing typed or transcribed
// is lost to a closed app or an update restart: a new draft at once, a change
// 400 ms after the last change to that draft (typing writes in its pauses,
// not at every key), and everything waiting at once when the app goes to the
// background (app/_layout.tsx calls flushDrafts). Each draft is its own storage
// item ("pa:scribeDraft:<id>"): Android keeps AsyncStorage in SQLite, where
// one item over about 2 MB can't be read back, so all of them in one item
// would, on a busy week, become unreadable together. A draft that can't be
// read is left where it is (never written over); one written before this
// layout (all in "pa:scribeDrafts") is moved over as the app starts. A draft holds what its page
// shows — the type and its sub-choice, the patient label and Patient Info,
// each type's own state (ED stages, Well Visit, Hospital Course documents,
// Chart Review visits, SOAP Instructions), the transcript and the clinician's
// notes typed while recording, the note with its Undo history — and how it
// stands with the server: the saved encounter's id and version, the
// idempotency key every save of it sends, and whether it has changes the
// server doesn't have yet (lib/scribe/save.ts).
//
// Drafts are this person's: signing out deletes them (app/_layout.tsx); a
// session the server ended keeps them for their next sign-in (lib/kept.ts). A
// draft is also let go of by itself, as the server lets go of the encounter:
// one saved, with nothing unsent, is forgotten 7 days after its last change
// (the server's auto-delete); one with nothing in it at all, an hour after it
// was made (a Start pressed and then discarded). A saved draft with nothing
// unsent keeps its Undo history for a day after its last change; then only
// the note itself is kept.
import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

import type { TypeId } from "../noteTypes";
import type { NoteChecks } from "../notekit/requests";

export type SaveState = "local" | "saving" | "saved" | "offline" | "conflict" | "error";

export type Patient = {
  age: string; gender: string; setting: "outpatient" | "inpatient" | "ed"; cc: string;
  pmh?: string;
};

export type Draft = {
  id: string;
  type: TypeId;
  /** Dictation HPI's output or SOAP Note's type. */
  variant?: string;
  createdAt: number;
  updatedAt: number;
  /** The label as typed; "" until then, and the encounter saves under `autoLabel`. */
  label: string;
  /** The automatic label, fixed once chosen ("Encounter HPI · 8 Oct 10:42", with ":ss" after a collision). */
  autoLabel?: string;
  patient: Patient;
  /** Each type's own state (ED stages, well visit, hospital course, chart review, SOAP instructions…). */
  details: Record<string, any>;
  transcript: string;
  /** Typed while recording; added under "Clinician notes:" once the transcript arrives. */
  clinicianNotes: string;
  note: string;
  noteModel?: string;
  checks?: NoteChecks;
  /** Changes with each note the server writes, so its Undo history and checks start afresh. */
  writtenAt?: number;
  history?: { past: string[]; future: string[] };
  encounterId?: number;
  version?: number;
  idempotencyKey: string;
  saveState: SaveState;
  savedAt?: number;
  /** Changes the server doesn't have yet. */
  dirty: boolean;
  /** Counts the person's edits (and transcripts arriving): a save knows whether more came while it was on its way. */
  edits?: number;
  saveError?: string;
  /** A label the person typed that another encounter already has. */
  labelTaken?: string;
  /** The transcript has been looked at since it arrived. */
  opened: boolean;
  /** "Transcript ready · Review" closed with × on the now-recording bar. */
  barDismissed?: boolean;
  /** The recordings whose words are already in this draft (never added twice). */
  delivered: string[];
  /** Each recording made for it: when, and how long. */
  recorded: { id: string; at: number; durationMs: number }[];
  transcribedAt?: number;
  /** "Write when online": the write waits for a connection. */
  pendingWrite?: boolean;
  writeError?: string;
  /** ED's status on the server: "draft" while stages are added, "final" once Save & Done. */
  status?: string;
};

// One storage item per draft: "pa:scribeDraft:<id>".
export const DRAFT_KEY = "pa:scribeDraft:";
// Before one item per draft, every draft was in this one; read once, moved over, then removed.
export const LEGACY_KEY = "pa:scribeDrafts";
// A saved draft with nothing unsent is let go of when the server lets go of its encounter (site.auto_delete_days, 7 by default).
export const KEEP_SAVED_MS = 7 * 24 * 3600_000;
// A draft with nothing in it at all (Start pressed, then discarded) is let go of an hour after it was made.
export const KEEP_EMPTY_MS = 3600_000;
// A saved draft with nothing unsent keeps its Undo history (up to 20 earlier notes) this long after its last change.
export const KEEP_HISTORY_MS = 24 * 3600_000;
// A change is written to the phone this long after the last change to the same draft (flushDrafts writes at once).
export const PERSIST_MS = 400;

let items: Draft[] = [];
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  items = [...items];
  listeners.forEach((l) => l());
}

// The last time the phone's storage refused a read or a write (for the diagnostics; the draft stays in memory).
let storageProblem: string | null = null;
export const draftsStorageProblem = () => storageProblem;
function failed(what: string, e: unknown) {
  storageProblem = `${what}: ${(e as any)?.message || String(e)}`;
  console.warn(`Scribe drafts: ${storageProblem}`);
}

/** Writes one draft to the phone. False if the phone refused (full storage): it is still in memory. */
async function persistOne(d: Draft): Promise<boolean> {
  try { await AsyncStorage.setItem(DRAFT_KEY + d.id, JSON.stringify(d)); return true; } catch (e) { failed("couldn't write a draft", e); return false; }
}

// Drafts changed and not yet written, each with its timer.
const pendingWrites = new Map<string, ReturnType<typeof setTimeout>>();
function cancelWrite(id: string) {
  const t = pendingWrites.get(id);
  if (t) { clearTimeout(t); pendingWrites.delete(id); }
}
function persistSoon(id: string) {
  cancelWrite(id);
  pendingWrites.set(id, setTimeout(() => {
    pendingWrites.delete(id);
    const d = items.find((x) => x.id === id);
    if (d) persistOne(d);
  }, PERSIST_MS));
}

/** Writes every change still waiting, now (the app going to the background). */
export async function flushDrafts(): Promise<void> {
  const ids = [...pendingWrites.keys()];
  ids.forEach(cancelWrite);
  for (const id of ids) {
    const d = items.find((x) => x.id === id);
    if (d) await persistOne(d);
  }
}

async function eraseOne(id: string) {
  try { await AsyncStorage.removeItem(DRAFT_KEY + id); } catch (e) { failed("couldn't remove a draft", e); }
}

/** Every draft the phone holds, each read on its own: one that can't be read is skipped and left as it is. */
async function readStored(): Promise<{ stored: Draft[]; legacy: Draft[] | null }> {
  const stored: Draft[] = [];
  let keys: readonly string[] = [];
  try { keys = await AsyncStorage.getAllKeys(); } catch (e) { failed("couldn't list the drafts", e); }
  for (const k of keys) {
    if (!k.startsWith(DRAFT_KEY)) continue;
    try {
      const d = JSON.parse((await AsyncStorage.getItem(k)) || "null");
      if (d && d.id) stored.push(d);
    } catch (e) { failed("couldn't read a draft", e); }
  }
  let legacy: Draft[] | null = null;
  try {
    const raw = await AsyncStorage.getItem(LEGACY_KEY);
    if (raw) legacy = (JSON.parse(raw) as Draft[]).filter((d) => d && d.id);
  } catch (e) { failed("couldn't read the drafts kept before", e); }
  return { stored, legacy };
}

/** Nothing typed, transcribed or written yet. */
export const isEmpty = (d: Draft) =>
  !d.transcript.trim() && !d.note.trim() && !d.label.trim() && !d.clinicianNotes.trim() && !d.encounterId && !d.recorded.length
  && !Object.values(d.patient).some((v) => typeof v === "string" && v.trim() && v !== "outpatient") && !Object.keys(d.details).length;

function keep(d: Draft, now: number) {
  if (!d.dirty && d.saveState === "saved" && now - d.updatedAt > KEEP_SAVED_MS) return false;
  if (isEmpty(d) && now - d.createdAt > KEEP_EMPTY_MS) return false;
  return true;
}

export function draftsLoaded(): Promise<void> {
  if (!loaded) {
    loaded = (async () => {
      const { stored, legacy } = await readStored();
      const moved = (legacy || []).filter((d) => !stored.some((s) => s.id === d.id));
      const all = [...stored, ...moved];
      const now = Date.now();
      const gone = all.filter((d) => !keep(d, now));
      // Drafts made while this was reading are kept too (and are newer).
      const fresh = items;
      const trimmed = new Set<string>();
      items = [...all.filter((d) => keep(d, now) && !fresh.some((f) => f.id === d.id)).map((d) => {
        // A save cut off by the app closing is saved again.
        let next: Draft = d.saveState === "saving" ? { ...d, saveState: d.encounterId ? "saved" : "local" } : d;
        // Earlier builds cached the last stage as the visible text of
        // reopened ED finals. Repair that exact case on this device only.
        const ed = next.type === "ed" ? next.details?.ed : undefined;
        if (ed?.finalized && typeof ed.finalNote === "string" && ed.finalNote.trim() &&
          next.note !== ed.finalNote && !next.dirty && next.note === ed.stages?.[ed.stages.length - 1]?.note) {
          next = { ...next, note: ed.finalNote };
          trimmed.add(next.id);
        }
        if (next.history && (next.history.past.length || next.history.future.length) && !next.dirty && next.saveState === "saved"
          && now - next.updatedAt > KEEP_HISTORY_MS) {
          next = { ...next, history: { past: [], future: [] } };
          trimmed.add(next.id);
        }
        return next;
      }), ...fresh];
      emit();
      for (const d of gone) if (stored.some((s) => s.id === d.id)) await eraseOne(d.id);
      let movedAll = true;
      for (const d of items) {
        if (moved.some((m) => m.id === d.id) || trimmed.has(d.id)) movedAll = (await persistOne(d)) && movedAll;
      }
      // The old single item goes only once everything in it is in its own item.
      if (legacy && movedAll) {
        try { await AsyncStorage.removeItem(LEGACY_KEY); } catch (e) { failed("couldn't remove the drafts kept before", e); }
      }
    })();
  }
  return loaded;
}

const newId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const newKey = () => `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const blankPatient = (): Patient => ({ age: "", gender: "", setting: "outpatient", cc: "" });

/** A new draft of this type, written to the phone at once. */
export function newDraft(type: TypeId, variant?: string, init: Partial<Draft> = {}): Draft {
  const now = Date.now();
  const d: Draft = {
    id: newId(), type, ...(variant ? { variant } : {}), createdAt: now, updatedAt: now, label: "", patient: blankPatient(), details: {},
    transcript: "", clinicianNotes: "", note: "", idempotencyKey: newKey(), saveState: "local", dirty: false, opened: false,
    delivered: [], recorded: [], ...init,
  };
  items = [...items, d];
  emit();
  persistOne(d);
  return d;
}

export function getDraft(id: string | null | undefined): Draft | undefined {
  return id ? items.find((d) => d.id === id) : undefined;
}

export function getDrafts(): Draft[] {
  return items;
}

export function findDraftByEncounter(encounterId: number): Draft | undefined {
  return items.find((d) => d.encounterId === encounterId);
}

/** Changes a draft and writes it to the phone (PERSIST_MS after the last change to it). `edit` marks it as having changes the server doesn't have. */
export function updateDraft(id: string, patch: Partial<Draft> | ((d: Draft) => Partial<Draft>), opts: { edit?: boolean } = {}): Draft | undefined {
  const cur = items.find((d) => d.id === id);
  if (!cur) return undefined;
  const changes = typeof patch === "function" ? patch(cur) : patch;
  const next: Draft = { ...cur, ...changes, updatedAt: Date.now(), ...(opts.edit ? { dirty: true, edits: (cur.edits || 0) + 1 } : {}) };
  items = items.map((d) => (d.id === id ? next : d));
  emit();
  persistSoon(id);
  return next;
}

export async function removeDraft(id: string) {
  cancelWrite(id);
  items = items.filter((d) => d.id !== id);
  emit();
  await eraseOne(id);
}

/** Forget every draft (signing out). */
export async function clearScribeDrafts() {
  [...pendingWrites.keys()].forEach(cancelWrite);
  const ids = items.map((d) => d.id);
  items = [];
  emit();
  let keys: string[] = [];
  try { keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(DRAFT_KEY)); } catch { /* the ones in memory, below */ }
  for (const k of new Set([...keys, ...ids.map((id) => DRAFT_KEY + id), LEGACY_KEY])) {
    try { await AsyncStorage.removeItem(k); } catch { /* gone with the rest of the storage */ }
  }
}

/** The phone changing hands (lib/handover.ts): the drafts are let go of, then read again as storage has them. */
export function dropDrafts() {
  [...pendingWrites.keys()].forEach(cancelWrite);
  items = [];
  loaded = null;
  emit();
}
export const reloadDrafts = () => draftsLoaded();

export function onDraftsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

const snapshot = () => items;

export function useDrafts(): Draft[] {
  return useSyncExternalStore(onDraftsChange, snapshot, snapshot);
}

/** One draft: re-renders only when that draft changes (a change replaces only the draft changed). */
export function useDraft(id: string | null | undefined): Draft | undefined {
  const one = () => getDraft(id);
  return useSyncExternalStore(onDraftsChange, one, one);
}

draftsLoaded();
