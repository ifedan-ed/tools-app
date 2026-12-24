// Saving a Scribe note to the website's saved encounters (POST
// /api/encounters/saved), so it is the same list on both and the website's
// tab of the same type loads it. Saving is automatic. A draft
// goes to the server when its transcript arrives; after Write, Refine,
// Shorter, Undo and Redo; 2 seconds after the last edit; and when its page is
// left with unsaved edits. Every save of one note sends
// the same idempotency key (a retry never makes a second encounter) and, once
// it exists, the version last seen (expected_version), so a save over someone
// else's newer change is refused rather than overwriting it.
//
// - An automatic label ("Encounter HPI · 8 Oct 10:42") that another encounter
//   already has is tried once more with ":ss" (the seconds it was made)
//   appended, as two recordings in the same minute need.
// - A label the person typed that another encounter has is not changed: the
//   page says so under the label, with Open it.
// - A version conflict ("Encounter was modified in another tab or session")
//   leaves the note on the phone and the page offers Load latest or Copy my
//   version.
// - With no connection the note waits on the phone ("Saves when online") and
//   is saved when the connection comes back.
//
// partial_data carries what the website's load handlers read (age, gender,
// SOAP's type, ED's stages, final note and MDM) and each type's own state for
// the app, so either side resumes the other's encounters.
import { api, ApiError } from "../api";
import { stamp } from "../format";
import { isOnline, onOnlineChange } from "../net";
import { send as sendLater } from "../outbox";
import { isTypeId, noteType, soapType, type TypeId } from "../noteTypes";
import { composeFinalNoteForSave, draftTranscript, finalTranscript } from "../notekit/edVisit";
import type { EncounterFull } from "../notekit/requests";
import { blankPatient, findDraftByEncounter, getDraft, getDrafts, isEmpty, newDraft, updateDraft, type Draft } from "./drafts";
import { forgetDraft, onTranscriptDelivered, recordingFor } from "./store";
import { getRecordings } from "../recordings";

// A note is saved this long after the last edit to it.
export const AUTOSAVE_MS = 2000;

/** The label the encounter is saved under: the one typed, or the automatic one. */
export const autoLabelFor = (d: Pick<Draft, "type" | "createdAt">) => `${noteType(d.type).name} · ${stamp(d.createdAt)}`;
export const labelOf = (d: Draft) => d.label.trim() || d.autoLabel || autoLabelFor(d);

/** What the website's load handler for the type reads, and the app's own state for it. */
export function partialData(d: Draft): Record<string, unknown> {
  const p = d.patient;
  // A note typed while recording that hasn't reached the transcript yet (the transcription failed, or the
  // recording was discarded) is kept with the encounter too: the app's own field, unknown to the website.
  const base = { age: p.age.trim(), gender: p.gender, ...(d.clinicianNotes?.trim() ? { clinicianNotes: d.clinicianNotes } : {}) };
  const det = d.details || {};
  switch (d.type) {
    case "encounter": return { ...base, setting: p.setting };
    case "dictation": return { ...base, setting: p.setting, outputType: d.variant || "hpi" };
    case "soap": return { ...base, type: soapType("soap", d.variant), instructions: det.soap?.instructions || "" };
    case "sickvisit": return { ...base, cc: p.cc.trim(), ...(det.sick || {}) };
    case "wellvisit": return { ...base, ...(det.well || {}), ...(det.shadess ? { shadess: det.shadess } : {}) };
    case "ed": {
      const ed = det.ed || {};
      return {
        ...base, cc: p.cc.trim(), stage: ed.stage || 1, stages: ed.stages || [], finalized: !!ed.finalized,
        finalNote: ed.finalNote || null, mdm: ed.mdm || null, pending: d.transcript,
      };
    }
    case "hospital": return { ...base, pmh: p.pmh || "", ...(det.hospital || {}) };
    case "chart": return { ...base, pmh: p.pmh || "", ...(det.chart || {}) };
    default: return base;
  }
}

/** The transcript, note and status a save sends for the type. */
function saveContent(d: Draft): { transcript: string; note: string; status?: string } {
  if (d.type === "ed") {
    const ed = d.details?.ed || {};
    const stages = ed.stages || [];
    if (ed.finalized) return {
      transcript: stages.length ? finalTranscript(stages) : d.transcript,
      note: composeFinalNoteForSave(ed.finalNote || d.note, ed.mdm || null), status: "final",
    };
    if (stages.length) return { transcript: draftTranscript(stages), note: stages[stages.length - 1].note || "", status: "draft" };
    return { transcript: d.transcript, note: "", status: "draft" };
  }
  if (d.type === "hospital" || d.type === "chart") return { transcript: "", note: d.note };
  return { transcript: d.transcript, note: d.note };
}

export function saveBody(d: Draft, label = labelOf(d)) {
  const c = saveContent(d);
  return {
    ...(d.encounterId ? { id: d.encounterId } : {}),
    label, enc_type: d.type, transcript: c.transcript, generated_note: c.note, partial_data: partialData(d),
    ...(c.status ? { status: c.status } : {}),
    idempotency_key: d.idempotencyKey,
    ...(d.encounterId && d.version != null ? { expected_version: d.version } : {}),
  };
}

const parse = (raw: unknown): any => {
  if (raw && typeof raw === "object") return raw;
  try { return JSON.parse(String(raw || "{}")) || {}; } catch { return {}; }
};

/** A saved encounter as a draft's fields: what the website (or the app) saved, ready to resume. */
export function fromEncounter(e: EncounterFull): Partial<Draft> {
  const type: TypeId = isTypeId(e.enc_type) ? e.enc_type : "encounter";
  const pd = parse(e.partial_data);
  const patient = {
    ...blankPatient(), age: String(pd.age || ""), gender: String(pd.gender || ""),
    setting: (["outpatient", "inpatient", "ed"].includes(pd.setting) ? pd.setting : "outpatient") as Draft["patient"]["setting"],
    cc: String(pd.cc || ""), ...(pd.pmh ? { pmh: String(pd.pmh) } : {}),
  };
  const fields: Partial<Draft> = {
    type, label: e.label || "", patient, transcript: e.transcript || "", note: e.generated_note || "", clinicianNotes: String(pd.clinicianNotes || ""),
    encounterId: e.id, version: e.version, saveState: "saved", dirty: false, opened: true, status: e.status,
    savedAt: Date.parse(e.updated_at) || Date.now(), writtenAt: Date.now(), history: { past: [], future: [] },
  };
  switch (type) {
    case "dictation": fields.variant = ["hpi", "soap-full", "soap-subjective", "soap-picu"].includes(pd.outputType) ? pd.outputType : "hpi"; break;
    case "soap":
      fields.variant = ["full", "subjective", "picu"].includes(pd.type) ? pd.type : "full";
      fields.details = { soap: { instructions: String(pd.instructions || "") } };
      break;
    case "sickvisit": {
      const { age: _a, gender: _g, cc: _c, clinicianNotes: _n, ...sick } = pd;
      fields.details = Object.keys(sick).length ? { sick } : {};
      break;
    }
    case "wellvisit": {
      const { age: _a, gender: _g, clinicianNotes: _n, shadess, ...well } = pd;
      fields.details = { ...(Object.keys(well).length ? { well } : {}), ...(shadess ? { shadess } : {}) };
      break;
    }
    case "ed": {
      const stages = Array.isArray(pd.stages) ? pd.stages : [];
      // The visible text is also the source of Copy, Share and the
      // handout. Never substitute one stage for the consolidated note.
      const finalized = pd.finalized === true || e.status === "final";
      const separate = typeof pd.finalNote === "string" && !!pd.finalNote.trim();
      const finalNote = separate ? pd.finalNote : (finalized ? e.generated_note || "" : null);
      // Older records may only have the already-composed note. Avoid
      // appending the MDM a second time on the next save.
      const mdm = finalized && !separate ? null : pd.mdm || null;
      fields.details = { ed: { stage: Number(pd.stage) || stages.length || 1, stages, finalized, finalNote, mdm } };
      // The stage being recorded: what the app kept, or (as the website loads one) the transcript of an encounter with no stage yet.
      fields.transcript = typeof pd.pending === "string" ? pd.pending : stages.length ? "" : e.transcript || "";
      fields.note = finalized ? finalNote || "" : (stages.length ? stages[stages.length - 1].note || "" : e.generated_note || "");
      break;
    }
    case "hospital": case "chart": {
      const { age: _a, gender: _g, pmh: _p, clinicianNotes: _n, ...rest } = pd;
      fields.details = Object.keys(rest).length ? { [type]: rest } : {};
      break;
    }
  }
  return fields;
}

/** The phone's draft for a saved encounter, made from the server's copy if there isn't one yet. */
export async function draftForEncounter(id: number): Promise<Draft> {
  const mine = findDraftByEncounter(id);
  if (mine) return mine;
  const r = await api.get<{ success: boolean; encounter: EncounterFull }>(`/encounters/saved/${id}`);
  const again = findDraftByEncounter(id);
  if (again) return again;
  const f = fromEncounter(r.encounter);
  return newDraft(f.type || "encounter", f.variant, { ...f, createdAt: Date.parse(r.encounter.created_at) || Date.now() });
}

// --- saving -------------------------------------------------------------------------

const inFlight = new Map<string, Promise<void>>();
const again = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let onSaved: (() => void) | null = null;

/** Told after any save reaches the server (the list refreshes from it). */
export function whenSaved(fn: (() => void) | null) {
  onSaved = fn;
}

// An exam or assessment can come before the first dictated word. Default
// row lists, visit ages and style selections on their own are not findings.
function hasVisitEntries(d: Draft): boolean {
  if (d.type !== "sickvisit" && d.type !== "wellvisit") return false;
  const visit = d.type === "sickvisit" ? d.details.sick : d.details.well;
  const filled = (value: unknown) => typeof value === "string" && !!value.trim();
  if (d.type === "sickvisit" && filled(d.patient.cc)) return true;
  if (!visit) return false;
  return !!visit.dx?.length || [visit.vitals, visit.screenings, visit.vaccines, visit.shadessAssessment].some(filled)
    || [visit.rosData, visit.peData].some((rows) => rows && Object.values(rows).some(filled));
}

const worthSaving = (d: Draft) => !isEmpty(d) && (!!d.transcript.trim() || !!d.note.trim() || !!d.clinicianNotes?.trim() || !!d.encounterId || d.type === "hospital" || d.type === "chart" || d.type === "ed" || hasVisitEntries(d));

/** A completed request can still leave changes on the phone. */
export function saveConfirmed(d: Draft): boolean {
  return d.saveState === "saved" && !!d.encounterId && !!d.savedAt && !d.dirty;
}

/** Saves a draft now (or, if a save of it is on its way, once more after it). */
export function saveNow(id: string): Promise<void> {
  const t = timers.get(id);
  if (t) { clearTimeout(t); timers.delete(id); }
  const running = inFlight.get(id);
  if (running) { again.add(id); return running; }
  const run = saveOnce(id).finally(() => {
    inFlight.delete(id);
    // A clinician can tap Save after editing during autosave. The caller
    // needs the outcome of that new text before it reports success or exits.
    if (again.delete(id)) return saveNow(id);
  });
  inFlight.set(id, run);
  return run;
}

/** Saves a draft 2 seconds after the last edit to it. */
export function saveSoon(id: string) {
  const t = timers.get(id);
  if (t) clearTimeout(t);
  timers.set(id, setTimeout(() => { timers.delete(id); saveNow(id); }, AUTOSAVE_MS));
}

async function saveOnce(id: string): Promise<void> {
  const d = getDraft(id);
  if (!d || !worthSaving(d) || d.saveState === "conflict" || saveConfirmed(d)) return;
  if (!isOnline()) { updateDraft(id, { saveState: "offline" }); return; }
  // Only an edit made while the save is on its way leaves the draft with something unsent — not the
  // save's own bookkeeping (saveState, the automatic label), which would have it save again every 2 s.
  const editsAtStart = d.edits || 0;
  let label = labelOf(d);
  updateDraft(id, { saveState: "saving", saveError: undefined });
  const done = (r: { id: number; version?: number; success?: boolean }, extra: Partial<Draft> = {}) => {
    if (r?.success === false || !Number.isSafeInteger(Number(r?.id)) || !(Number(r.id) > 0) || (d.encounterId && Number(r.id) !== d.encounterId)) {
      updateDraft(id, { saveState: "error", saveError: "The server did not confirm this save." });
      return;
    }
    updateDraft(id, (cur) => ({
      encounterId: Number(r.id), version: r.version ?? (cur.encounterId ? cur.version : 1),
      saveState: "saved", savedAt: Date.now(), saveError: undefined, labelTaken: undefined,
      // Edited while the save was on its way: those edits go next time.
      dirty: (cur.edits || 0) !== editsAtStart && cur.dirty,
      ...extra,
    }));
    onSaved?.();
    const now = getDraft(id);
    if (now?.dirty) saveSoon(id);
  };
  try {
    if (!d.label.trim() && !d.autoLabel) updateDraft(id, { autoLabel: label });
    try {
      done(await api.post<{ id: number; version?: number }>("/encounters/saved", saveBody(d, label)));
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409 || d.encounterId) throw e;
      if (d.label.trim()) {
        // A label the person chose is never changed for them.
        updateDraft(id, { saveState: "error", labelTaken: d.label.trim(), saveError: e.message });
        return;
      }
      // Labels are unique per person: two in the same minute get the seconds.
      label = `${label}:${String(new Date(d.createdAt).getSeconds()).padStart(2, "0")}`;
      done(await api.post<{ id: number; version?: number }>("/encounters/saved", saveBody(d, label)), { autoLabel: label });
    }
  } catch (e: any) {
    const status = e instanceof ApiError ? e.status : 0;
    // The session over (401) too: saved at the next sign-in.
    if (status === 0 || status === 401) updateDraft(id, { saveState: "offline" });
    else if (status === 409) updateDraft(id, { saveState: "conflict", saveError: e.message });
    else if (status === 404 && d.encounterId) {
      // Gone from the server (deleted elsewhere, or expired): saved again as a new encounter.
      updateDraft(id, (cur) => ({ encounterId: undefined, version: undefined, idempotencyKey: `${cur.idempotencyKey}-again`, saveState: "local" }));
      saveSoon(id);
    } else updateDraft(id, { saveState: "error", saveError: e?.message || "Not saved" });
  }
}

/** A change made on the page: kept on the phone at once, saved 2 seconds after the last one. */
export function editDraft(id: string, patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) {
  const d = updateDraft(id, (cur) => ({
    ...(typeof patch === "function" ? patch(cur) : patch),
    ...(cur.saveState === "conflict" || cur.saveState === "offline" ? {} : { saveState: "local" as const }),
  }), { edit: true });
  if (d) saveSoon(id);
}

/** The header's line for where a note stands with the server. */
export function saveWords(d: Draft, online: boolean): { text: string; warn?: boolean } {
  if (d.saveState === "conflict") return { text: "Changed elsewhere", warn: true };
  if (d.saveState === "saving") return { text: "Saving…" };
  if (!online && (d.dirty || d.saveState === "offline")) return { text: "Saves when online", warn: true };
  if (d.saveState === "offline") return { text: "Saves when online", warn: true };
  if (d.saveState === "error") return { text: "Not saved", warn: true };
  if (d.dirty && worthSaving(d)) return { text: "Saving…" };
  if (d.saveState === "saved" && d.savedAt) {
    const t = new Date(d.savedAt);
    return { text: `Saved ${t.getHours()}:${String(t.getMinutes()).padStart(2, "0")}` };
  }
  return { text: "Not saved yet" };
}

/** The server's latest copy replaces the phone's (Changed elsewhere › Load latest). */
export async function loadLatest(id: string): Promise<void> {
  const d = getDraft(id);
  if (!d?.encounterId) return;
  const r = await api.get<{ success: boolean; encounter: EncounterFull }>(`/encounters/saved/${d.encounterId}`);
  updateDraft(id, { ...fromEncounter(r.encounter), saveError: undefined });
}

/** Opening a saved note: whether the server has a newer version than the phone's. A draft with
 * nothing unsent takes it; one with edits is "Changed elsewhere". */
export async function checkLatest(id: string): Promise<void> {
  const d = getDraft(id);
  if (!d?.encounterId || !isOnline()) return;
  try {
    const r = await api.get<{ success: boolean; encounter: EncounterFull }>(`/encounters/saved/${d.encounterId}`);
    const server = r.encounter;
    const cur = getDraft(id);
    if (!cur) return;
    if (cur.version == null) { updateDraft(id, { version: server.version }); return; }
    if (server.version != null && server.version > cur.version) {
      if (cur.dirty) updateDraft(id, { saveState: "conflict" });
      else updateDraft(id, { ...fromEncounter(server) });
    }
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 404) return;
    const cur = getDraft(id);
    if (!cur) return;
    // Deleted on the website while this phone is recording for it, or has a recording of it still to
    // transcribe: the recording is kept, and the note is saved again as a new encounter, as saveOnce
    // does with a 404. Nothing being recorded and nothing unsent: let go of here too.
    if (recordingFor(id) || getRecordings().some((r) => r.draftId === id)) {
      updateDraft(id, (c) => ({ encounterId: undefined, version: undefined, idempotencyKey: `${c.idempotencyKey}-again`, saveState: "local", dirty: true }));
      saveSoon(id);
    } else if (!cur.dirty) await forgetDraft(id);
  }
}

/** Deletes a saved encounter here and on the server (through the queue, so it goes when offline too).
 * A save of it still on its way is waited for first: deleting a note while its first save is being made
 * would otherwise leave the encounter on the server. */
export async function deleteEncounter(id: string): Promise<void> {
  const stopTimer = () => { const t = timers.get(id); if (t) { clearTimeout(t); timers.delete(id); } };
  stopTimer();
  // A save on its way (the first one makes the encounter) is let land first, so the DELETE knows the
  // encounter's id — and no save goes after it.
  again.delete(id);
  const running = inFlight.get(id);
  if (running) await running.catch(() => {});
  again.delete(id);
  stopTimer();
  const d = getDraft(id);
  if (d?.encounterId) await sendLater("DELETE", `/encounters/saved/${d.encounterId}`, undefined, { label: "Delete encounter" });
  // With the recording running for it, if any, and its recordings on the phone.
  await forgetDraft(id);
}

/** Saves every draft with changes the server doesn't have (the connection back, the app opened). */
export function saveWaiting() {
  if (!isOnline()) return;
  for (const d of getDrafts()) if ((d.dirty || d.saveState === "offline" || d.saveState === "local") && d.saveState !== "conflict" && worthSaving(d)) saveNow(d.id);
}

// A transcript arriving is saved at once; so is everything waiting when the connection comes back.
onTranscriptDelivered((id) => { saveNow(id); });
onOnlineChange(() => { saveWaiting(); });
