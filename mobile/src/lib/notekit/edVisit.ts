// The ED encounter, as the website's multi-stage page writes it
// (public/js/ed-encounters.js): one stage at a time, POST
// /api/ed-encounters/generate; then, once every stage is as wanted, POST
// /api/ed-encounters/finalize to consolidate them into one note with a 2023
// E/M MDM block. The website also keeps a browser-storage draft of the
// label, age, gender, chief complaint and transcript (ped_ed_draft_v1) — the
// app does not mirror that; it keeps drafts the way the other Scribe notes
// do, on the phone and in the saved-encounters row (lib/scribe/save.ts).
import { api } from "../api";
import { memoriesContext, type NoteChecks } from "./requests";

export type DontMiss = { point: string; why?: string };
/** One stage's state, field for field as the website's _state.stages[i]. */
export type Stage = { transcript: string; note: string; dontMiss: DontMiss[]; model: string; generatedAt: string };
export type Mdm = {
  problemsAddressed: string; problemsNarrative: string;
  dataReviewed: string; dataNarrative: string;
  risk: string; riskNarrative: string;
  suggestedLevel: string; levelRationale: string;
};
/** The website's _state: the stage being recorded, every stage generated so
 * far (each still editable until finalized), and the finalize result. */
export type EdState = { stage: number; stages: Stage[]; finalized: boolean; finalNote: string | null; mdm: Mdm | null };

export const GENDERS = ["Male", "Female", "Non-binary/Other"];

export const freshEdState = (): EdState => ({ stage: 1, stages: [], finalized: false, finalNote: null, mdm: null });

export function edGenerateBody(stage: number, transcript: string, chiefComplaint: string, patientAge: string, patientGender: string,
  previousNote: string, physicianMemories: string, model: string) {
  return {
    stage, transcript, chiefComplaint, patientAge, patientGender,
    ...(previousNote ? { previousNote } : {}),
    ...(physicianMemories ? { physicianMemories } : {}),
    ...(model ? { model } : {}),
  };
}

/** `memories` false: the account hasn't the memories feature, so none are asked for. */
export async function generateEdStage(stage: number, transcript: string, chiefComplaint: string, patientAge: string, patientGender: string,
  previousNote: string, model: string, memories = true) {
  const body = edGenerateBody(stage, transcript, chiefComplaint, patientAge, patientGender, previousNote, memories ? await memoriesContext() : "", model);
  return api.post<{ success: boolean; note?: string; dontMiss?: DontMiss[]; model?: string; error?: string } & NoteChecks>("/ed-encounters/generate", body);
}

export function edFinalizeBody(stages: Stage[], chiefComplaint: string, patientAge: string, patientGender: string, model: string) {
  return {
    stages: stages.map((s) => ({ transcript: s.transcript || "", note: s.note || "" })),
    chiefComplaint, patientAge, patientGender,
    ...(model ? { model } : {}),
  };
}

export async function finalizeEd(stages: Stage[], chiefComplaint: string, patientAge: string, patientGender: string, model: string) {
  return api.post<{ success: boolean; finalNote?: string; mdm?: Mdm; model?: string; error?: string } & NoteChecks>(
    "/ed-encounters/finalize", edFinalizeBody(stages, chiefComplaint, patientAge, patientGender, model));
}

/** What a draft save sends as the note: the whole encounter's current stage
 * transcripts, as the website's autoSaveDraft joins them. */
export const draftTranscript = (stages: Stage[]) => stages.map((s) => s.transcript || "").join("\n\n");

/** What finalize's save sends as the transcript: every stage, headed, as the
 * website's finalize joins them (so the saved row keeps the stage breaks the
 * draft transcript does not). */
export const finalTranscript = (stages: Stage[]) => stages.map((s, i) => `--- Stage ${i + 1} ---\n${s.transcript || ""}`).join("\n\n");

/** What finalize's save sends as the note: the consolidated note plus the
 * MDM block written out, as the website's composeFinalNoteForSave does. */
export function composeFinalNoteForSave(note: string, mdm: Mdm | null): string {
  if (!mdm) return note;
  return [
    note, "",
    "Medical Decision Making (2023 E/M):",
    `Problems Addressed (${mdm.problemsAddressed || ""}): ${mdm.problemsNarrative || ""}`,
    `Data Reviewed (${mdm.dataReviewed || ""}): ${mdm.dataNarrative || ""}`,
    `Risk (${mdm.risk || ""}): ${mdm.riskNarrative || ""}`,
    `Suggested Level: ${mdm.suggestedLevel || ""} — ${mdm.levelRationale || ""}`,
  ].join("\n");
}
