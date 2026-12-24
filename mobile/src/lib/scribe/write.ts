// Writing a Scribe note, only ever because the clinician tapped "Write the …":
// the transcript is shown first, for review, and nothing is written by
// itself. With no connection the tap is kept ("Write when online") and the
// note is written as soon as the connection is back, page open or not. One
// write per note at a time.
//
// Refine, Shorter, Undo and Redo change the written note in place, with the
// website's 20-step history (src/shared/noteHistory.js) kept on the draft, so
// it survives leaving the page. Each change is saved at once (lib/scribe/save.ts).
import { useSyncExternalStore } from "react";

import { api, ApiError } from "../api";
import { isOnline, onOnlineChange } from "../net";
import { missing, templateCategoryOf, typeModel, writeNote, type NoteInput } from "../noteTypes";
import { chartReviewParts, chartReviewSource, writeChartReview } from "../notekit/chartReview";
import { finalizeEd, generateEdStage, type Stage } from "../notekit/edVisit";
import { hospitalCourseParts, hospitalCourseSource, writeHospitalCourse } from "../notekit/hospitalCourse";
import * as R from "../notekit/requests";
import { writeSickVisit } from "../notekit/sickVisit";
import { writeWellVisit } from "../notekit/wellVisit";
import { chartOf, edOf, hospitalDetails, hospitalOf, sickOf, wellOf } from "./details";
import { getDraft, getDrafts, updateDraft, type Draft } from "./drafts";
import { saveConfirmed, saveNow } from "./save";
import { joinedNotes } from "./store";

type History = { past: string[]; future: string[]; limit: number };
// The website's Undo history, synced: twenty steps.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const NoteHistory = require("../../shared/noteHistory.js") as {
  record(h: History, text: string): void;
  undo(h: History, current: string): string | null;
  redo(h: History, current: string): string | null;
};
export const HISTORY_STEPS = 20;

// --- which notes are being written (memory only) ------------------------------------

let busy: Record<string, string> = {};
const listeners = new Set<() => void>();
function setBusy(id: string, what: string | null) {
  const next = { ...busy };
  if (what) next[id] = what; else delete next[id];
  busy = next;
  listeners.forEach((l) => l());
}
/** What each note is busy with right now: "write", "refine", "shorten"… */
export function useNoteBusy(): Record<string, string> {
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => busy, () => busy);
}
export const noteBusy = (id: string) => busy[id];

// The account's memories feature, as the page last read it (a queued write runs with no page open).
let memoriesOn: boolean | undefined;
export function setMemoriesFeature(on: boolean | undefined) {
  memoriesOn = on;
}

/** What the write sends besides the draft's own fields. */
export function inputOf(d: Draft, model?: string): NoteInput {
  return {
    type: d.type, variant: d.variant, transcript: d.transcript.trim(), age: d.patient.age, gender: d.patient.gender,
    setting: d.patient.setting, cc: d.patient.cc, instructions: d.details?.soap?.instructions || "",
    model: model ?? typeModel(d.type), memories: memoriesOn,
  };
}

export type WriteResult = "written" | "queued" | "refused";

/** What a note still needs before it can be written, or "": the field the server refuses it without, the
 * transcript (or, for Hospital Course and Chart Review, at least one document). */
export function needOf(d: Draft): string {
  const field = missing(d.type, { age: d.patient.age, cc: d.patient.cc });
  if (field) return field;
  if (d.type === "hospital") { const p = hospitalCourseParts(hospitalOf(d)); return p.notes.length || p.edNote || p.hAndP ? "" : "Add at least one note first"; }
  if (d.type === "chart") { const p = chartReviewParts(chartOf(d)); return p.visits.length || p.subspecialty.length || p.edVisits.length ? "" : "Add at least one visit or note first"; }
  if (d.type === "ed" && edOf(d).finalized) return "This encounter is finalized";
  return d.transcript.trim() || d.clinicianNotes.trim() ? "" : "Record or type the transcript first";
}

/** Writes the note — the type's own request with its own fields. Offline, keeps the request and writes it when
 * the connection is back. */
/** What a write changes: fields, or — for a type whose details can be edited while it is written (ED's stages,
 * Hospital Course's documents) — a change applied to the draft as it is when the write comes back, so
 * nothing typed or dictated meanwhile is lost. */
export type WriteChanges = Partial<Draft> | ((cur: Draft) => Partial<Draft>);

export async function writeDraft(id: string, opts: { model?: string; write?: (d: Draft) => Promise<WriteChanges> } = {}): Promise<WriteResult> {
  const d = getDraft(id);
  if (!d || busy[id]) return "refused";
  if (needOf(d)) return "refused";
  if (!isOnline()) {
    updateDraft(id, { pendingWrite: true, writeError: undefined });
    return "queued";
  }
  setBusy(id, "write");
  // A note typed while recording that never reached the transcript (the transcription failed, the
  // recording was discarded, the transcript was typed instead) goes in under "Clinician notes:" now.
  const cur = withClinicianNotes(id) || d;
  updateDraft(id, { writeError: undefined });
  try {
    const written = opts.write ? await opts.write(cur) : await writeFor(cur, opts.model);
    updateDraft(id, (cur) => {
      const changes = typeof written === "function" ? written(cur) : written;
      const h: History = { past: [...(cur.history?.past || [])], future: [...(cur.history?.future || [])], limit: HISTORY_STEPS };
      // Writing again: the note it replaces can be had back with Undo (an ED stage is a new note, not a rewrite).
      if (cur.note.trim() && changes.note !== undefined && cur.type !== "ed") NoteHistory.record(h, cur.note);
      return { ...changes, pendingWrite: false, writeError: undefined, writtenAt: Date.now(), history: { past: h.past, future: h.future }, opened: true };
    }, { edit: true });
    await saveNow(id);
    return "written";
  } catch (e: any) {
    // Not reached (no connection, or the server unreachable though the phone counts as online), or the session over: kept, and
    // made again when the connection is back, the app comes to the front, every minute while it is open
    // (app/_layout.tsx resync), or when Try again is tapped.
    if (e instanceof ApiError && (e.status === 0 || e.status === 401)) { updateDraft(id, { pendingWrite: true }); return "queued"; }
    updateDraft(id, { pendingWrite: false, writeError: e?.message || "The note couldn't be written" });
    throw e;
  } finally {
    setBusy(id, null);
  }
}

/** Adds the clinician's notes still waiting to the transcript (types written from a transcript). */
function withClinicianNotes(id: string): Draft | undefined {
  const d = getDraft(id);
  if (!d?.clinicianNotes.trim() || d.type === "hospital" || d.type === "chart") return d;
  return updateDraft(id, (c) => ({ transcript: joinedNotes(c.transcript, c.clinicianNotes), clinicianNotes: "" }), { edit: true });
}

const checksOf = (r: R.NoteChecks) => ({ dropped: r.dropped, template: r.template });
const failed = (r: { success?: boolean; error?: string }, what: string) => { if (!r.success) throw new Error(r.error || `The ${what} couldn't be written`); };

/** The note, written the way the website's tab for the type writes it. */
export async function writeFor(d: Draft, model = typeModel(d.type)): Promise<WriteChanges> {
  const p = d.patient;
  switch (d.type) {
    case "sickvisit": {
      const r = await writeSickVisit({ age: p.age.trim(), gender: p.gender, cc: p.cc.trim(), transcript: d.transcript.trim(), ...sickOf(d) }, model, memoriesOn !== false);
      failed(r, "note");
      if (!r.note?.trim()) throw new Error("The note couldn't be written");
      return { note: r.note, noteModel: r.model, checks: checksOf(r) };
    }
    case "wellvisit": {
      const w = wellOf(d);
      const r = await writeWellVisit({
        age: p.age.trim(), gender: p.gender, noteStyle: w.noteStyle, vitals: w.vitals, transcript: d.transcript.trim(), screenings: w.screenings,
        vaccines: w.vaccines, shadessAssessment: w.shadessAssessment, ros: w.ros, rosData: w.rosData, pe: w.pe, peData: w.peData, dx: w.dx,
      }, model, memoriesOn !== false);
      failed(r, "note");
      if (!r.note?.trim()) throw new Error("The note couldn't be written");
      return { note: r.note, noteModel: r.model, checks: checksOf(r) };
    }
    case "ed": {
      // One stage at a time, as the website's ED tab: the stage's transcript, with the stage before it.
      const ed = edOf(d);
      const previousNote = ed.stages.length ? ed.stages[ed.stages.length - 1].note : "";
      const r = await generateEdStage(ed.stage, d.transcript.trim(), p.cc.trim(), p.age.trim(), p.gender, previousNote, model, memoriesOn !== false);
      failed(r, "stage note");
      if (typeof r.note !== "string" || !r.note.trim()) throw new Error("The stage note couldn't be written");
      const stage: Stage = { transcript: d.transcript.trim(), note: r.note, dontMiss: r.dontMiss || [], model: r.model || "", generatedAt: new Date().toISOString() };
      const n = ed.stage;
      // Only the stage written changes; anything else in the ED state is taken as it is now.
      return (cur) => {
        const now = edOf(cur);
        const stages = [...now.stages];
        stages[n - 1] = stage;
        return { note: r.note as string, noteModel: r.model, checks: checksOf(r), details: { ...cur.details, ed: { ...now, stages } }, status: "draft" };
      };
    }
    case "hospital": {
      const r = await writeHospitalCourse(hospitalOf(d), model || undefined, memoriesOn !== false);
      failed(r, "course");
      if (!r.hospitalCourse) throw new Error("The course couldn't be written");
      const course = r.hospitalCourse;
      // The documents as they are now (typed or dictated while it was written), with what the write owns.
      return (cur) => ({ note: course, noteModel: r.model, checks: {}, details: { ...cur.details, hospital: { ...hospitalDetails(cur), formatUsed: r.format || "", missing: "" } } });
    }
    case "chart": {
      const r = await writeChartReview(chartOf(d), model || undefined);
      failed(r, "review");
      if (!r.review) throw new Error("The review couldn't be written");
      return { note: r.review, noteModel: r.model, checks: {} };
    }
    default: {
      // Encounter HPI, Dictation HPI and SOAP Note: from the transcript.
      const w = await writeNote(inputOf(d, model));
      return { note: w.note, noteModel: w.model, checks: w.checks };
    }
  }
}

// --- ED: stages, then Save & Done ------------------------------------------------------------

/** Consolidation includes written stages only. A transcript can have
 * arrived or been corrected since the current stage note was written. */
export function unwrittenStage(d: Draft): boolean {
  const ed = edOf(d);
  const text = d.transcript.trim();
  return !!d.clinicianNotes?.trim() || (!!text && text !== ed.stages[ed.stage - 1]?.transcript?.trim());
}

/** Add more (next stage): only once the stage being recorded has its note; the transcript box is the next stage's. */
export function addStage(id: string): boolean {
  const d = getDraft(id);
  if (!d) return false;
  const ed = edOf(d);
  if (busy[id] || ed.finalized || !ed.stages[ed.stage - 1]?.note?.trim() || unwrittenStage(d)) return false;
  updateDraft(id, { details: { ...d.details, ed: { ...ed, stage: ed.stage + 1 } }, transcript: "" }, { edit: true });
  saveNow(id);
  return true;
}

/** Save & Done (with MDM): every stage consolidated into one note with the 2023 E/M MDM; the stages lock. */
export async function finalizeDraft(id: string, model = ""): Promise<void> {
  const d = getDraft(id);
  if (!d || busy[id]) throw new Error("Wait for the current note to finish.");
  const ed = edOf(d);
  if (ed.finalized) throw new Error("This encounter is already finalized.");
  if (!ed.stages.length || unwrittenStage(d)) throw new Error(`Write the stage ${ed.stage} note to include the latest dictation.`);
  const empty = ed.stages.findIndex((s) => !s?.note?.trim());
  if (empty >= 0) throw new Error(`Review the empty stage ${empty + 1} note before finalizing.`);
  if (d.saveState === "conflict") throw new Error("This note changed elsewhere. Review it before finalizing.");
  if (d.pendingWrite) throw new Error("Wait for the queued stage note to finish.");
  setBusy(id, "finalize");
  try {
    const r = await finalizeEd(ed.stages, d.patient.cc.trim(), d.patient.age.trim(), d.patient.gender, model || typeModel("ed"));
    if (!r.success || typeof r.finalNote !== "string" || !r.finalNote.trim()) throw new Error(r.error || "The final note was empty. Review the stages and try again.");
    const now = getDraft(id);
    if (!now || now.edits !== d.edits || now.transcript !== d.transcript || now.saveState === "conflict") {
      throw new Error("This encounter changed. Review the stages before finalizing again.");
    }
    updateDraft(id, (cur) => ({
      note: r.finalNote as string, noteModel: r.model || cur.noteModel, checks: checksOf(r), status: "final", writtenAt: Date.now(), history: { past: [], future: [] },
      details: { ...cur.details, ed: { ...edOf(cur), finalized: true, finalNote: r.finalNote as string, mdm: r.mdm || null } },
    }), { edit: true });
    await saveNow(id);
    const saved = getDraft(id);
    if (!saved || !saveConfirmed(saved)) {
      if (saved?.saveState === "conflict") throw new Error("Final note not saved. Review the conflicting version before saving.");
      if (saved?.saveState === "offline") throw new Error("Final note is on this phone. It will save when you reconnect.");
      throw new Error("Final note not saved. Keep it open and retry the save.");
    }
  } finally {
    setBusy(id, null);
  }
}

/** The note and, for ED, its latest stage with it (the two are one text until Save & Done). */
export function withNote(d: Draft, note: string): Partial<Draft> {
  if (d.type !== "ed") return { note };
  const ed = edOf(d);
  if (ed.finalized || !ed.stages.length) return { note };
  const stages = ed.stages.map((s, i) => (i === ed.stages.length - 1 ? { ...s, note } : s));
  return { note, details: { ...d.details, ed: { ...ed, stages } } };
}

/** What's Missing? (Hospital Course): what the course still needs, as questions for the physician. */
export async function clarifyNote(id: string, model = "") {
  const d = getDraft(id);
  if (!d?.note.trim()) return;
  setBusy(id, "clarify");
  try {
    const r = await R.clarify({ document: d.note.trim(), context: "hospital course", model: model || typeModel(d.type) || undefined });
    if (!r.success) throw new Error(r.error || "What's Missing? failed");
    updateDraft(id, (cur) => ({ details: { ...cur.details, hospital: { ...hospitalDetails(cur), missing: r.questions || "" } } }));
  } finally {
    setBusy(id, null);
  }
}

/** Writes every note waiting for a connection. */
export function writeWaiting() {
  if (!isOnline()) return;
  for (const d of getDrafts()) if (d.pendingWrite && !busy[d.id]) writeDraft(d.id).catch(() => {});
}

/** A change the server made to the note (Refine, Shorter), kept with Undo, and saved. */
function changed(id: string, next: string, checks: R.NoteChecks) {
  updateDraft(id, (cur) => {
    const h: History = { past: [...(cur.history?.past || [])], future: [...(cur.history?.future || [])], limit: HISTORY_STEPS };
    NoteHistory.record(h, cur.note.trim());
    return { ...withNote(cur, next), checks: { dropped: checks.dropped, template: checks.template }, history: { past: h.past, future: h.future } };
  }, { edit: true });
  saveNow(id);
}

/** The transcript (or documents) the note was written from, for Refine's check against it. */
export function sourceOf(d: Draft): string | undefined {
  if (d.type === "hospital") return hospitalCourseSource(hospitalOf(d)) || undefined;
  if (d.type === "chart") return chartReviewSource(chartOf(d)) || undefined;
  if (d.type === "ed") return undefined;
  return d.transcript.trim() || undefined;
}

export async function refineNote(id: string, instructions: string, opts: { model?: string; source?: string; category?: string } = {}) {
  const d = getDraft(id);
  if (!d?.note.trim() || !instructions.trim()) return;
  setBusy(id, "refine");
  try {
    const category = opts.category ?? templateCategoryOf(d.type, d.variant, d.details?.well?.noteStyle);
    const source = opts.source ?? sourceOf(d);
    const r = await R.refine({
      currentDocument: d.note.trim(), instructions: instructions.trim(), model: opts.model ?? (typeModel(d.type) || undefined),
      ...(source ? { sourceContext: source } : {}), ...(category ? { templateCategory: category } : {}),
    });
    if (!r.success || !r.refined) throw new Error(r.error || "Refine failed");
    changed(id, r.refined, r);
  } finally {
    setBusy(id, null);
  }
}

export async function shortenNote(id: string, opts: { model?: string; category?: string } = {}) {
  const d = getDraft(id);
  if (!d?.note.trim()) return;
  setBusy(id, "shorten");
  try {
    const category = opts.category ?? templateCategoryOf(d.type, d.variant, d.details?.well?.noteStyle);
    const r = await R.shorten({ document: d.note.trim(), model: opts.model ?? (typeModel(d.type) || undefined), ...(category ? { templateCategory: category } : {}) });
    if (!r.success || !r.shortened) throw new Error(r.error || "Shorter failed");
    changed(id, r.shortened, r);
  } finally {
    setBusy(id, null);
  }
}

export const canUndo = (d: Draft) => !!d.history?.past.length;
export const canRedo = (d: Draft) => !!d.history?.future.length;

/** Undo or Redo, the website's way: the version before (or after) the last Refine or Shorter. */
export function stepNote(id: string, direction: "undo" | "redo") {
  const d = getDraft(id);
  if (!d) return;
  const h: History = { past: [...(d.history?.past || [])], future: [...(d.history?.future || [])], limit: HISTORY_STEPS };
  const back = direction === "undo" ? NoteHistory.undo(h, d.note.trim()) : NoteHistory.redo(h, d.note.trim());
  if (back == null) return;
  updateDraft(id, { ...withNote(d, back), checks: {}, history: { past: h.past, future: h.future } }, { edit: true });
  saveNow(id);
}

// The element the website copies each note from: Copy logs the same client event (PHI access) the website's does.
const COPY_TARGET: Record<string, string> = {
  encounter: "enc-hpi-text", dictation: "dict-hpi-text", soap: "soap-text", sickvisit: "sick-note-text", wellvisit: "wv-note-text",
  ed: "ed-final-text", hospital: "hc-course-text", chart: "cr-review-text",
};
export function logCopy(d: Pick<Draft, "type">) {
  api.post("/logs/client-event", { action: "copy_to_clipboard", target: COPY_TARGET[d.type] || d.type }).catch(() => {});
}

// A write kept for a connection goes as soon as there is one.
onOnlineChange(() => { writeWaiting(); });
