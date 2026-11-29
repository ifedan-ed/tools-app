// Recording for a Scribe note: the app-wide recorder (lib/recorder.ts), told
// which note the recording is for and where its words go — the transcript, an
// ED stage, a Hospital Course document, SSHADESS — so the transcript lands
// there however long it takes, page open or not. One recording at a time, as
// lib/mic.ts has it: starting one while another runs saves the other first
// ("Saved the earlier recording; it's being transcribed").
import { noteType, toLegacy, type TypeId } from "../noteTypes";
import { startRecording } from "../recorder";
import type { Target } from "../recordings";
import { getDraft, newDraft, type Draft } from "./drafts";

/** The module a recording is transcribed under, as the website names where it was made (recordingModules.js). */
export function moduleFor(type: TypeId, target: Target): string {
  if (target === "shadess") return "shadess";
  if (target === "field:ed") return "hospital-ed";
  if (target === "field:hp") return "hospital-hp";
  if (target.startsWith("field:")) return "hospital-note";
  return noteType(type).module;
}

/** Starts the recorder for this note. False if it couldn't (the person has been told why). */
export async function recordFor(draftId: string, target: Target = "transcript"): Promise<boolean> {
  const d = getDraft(draftId);
  if (!d) return false;
  const def = noteType(d.type);
  return startRecording(def.kind || "encounter", toLegacy(d.type, d.variant), { draftId, target, module: moduleFor(d.type, target) });
}

/** One tap on a capture button: a new note of this type, recording at once. */
export async function startCapture(type: TypeId, variant?: string): Promise<{ draft: Draft; started: boolean }> {
  const draft = newDraft(type, variant);
  const started = await recordFor(draft.id, "transcript");
  return { draft, started };
}
