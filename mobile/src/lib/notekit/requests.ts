// The requests every note page shares, as the website makes them
// (public/js/app.js, memories.js, encounters.js): the note models, the
// physician's templates as context, Modify and Shorter, billing codes,
// Don't miss, the parent handout and its translation, and saving or loading
// an encounter.
import { api } from "../api";

export type Model = { id: string; name: string };

/** The models a note can be written with, and the administrator's default (GET /api/models). */
export const noteModels = () => api.get<{ models: Model[]; defaultModel?: string }>("/models");

/** The physician's templates and memories as one block of context, or "" (GET /api/memories/context). */
export async function memoriesContext(): Promise<string> {
  try {
    const data = await api.get<{ success: boolean; context?: string }>("/memories/context");
    return data.success ? data.context || "" : "";
  } catch {
    return "";
  }
}

/** What the server says about a note it wrote or changed: facts from the input left out, template problems. */
export type NoteChecks = { dropped?: string[]; template?: { issues?: string[] } | null };

/** Modify: the note changed as asked, keeping its template's sections. */
export const refine = (body: { currentDocument: string; instructions: string; model?: string; sourceContext?: string; templateCategory?: string }) =>
  api.post<{ success: boolean; refined?: string; error?: string } & NoteChecks>("/refine", body);

/** Shorter: the same note, tighter. */
export const shorten = (body: { document: string; model?: string; templateCategory?: string }) =>
  api.post<{ success: boolean; shortened?: string; error?: string } & NoteChecks>("/shorten", body);

export type Codes = {
  success: boolean;
  icd10: { code: string; name?: string }[];
  cpt: { code: string; desc?: string }[];
  emLevel?: { level: string; complexity: string; diagnosisCount: number; rosCount: number; peCount: number } | null;
};
/** Billing codes for a written note. */
export const suggestCodes = (body: { noteText: string; noteType: string; patientAge: string; visitType: string }) =>
  api.post<Codes>("/suggest-codes", body);

/** At most five high-yield items a written note may have missed. */
export const dontMiss = (body: { noteText: string; noteType: string; patientAge: string; chiefComplaint: string }) =>
  api.post<{ success: boolean; points?: { point: string; why?: string }[] }>("/dont-miss", body);

export const HANDOUT_LANGUAGES = ["English", "Spanish", "French", "Arabic", "Haitian Creole", "Chinese", "Russian", "Portuguese"];

/** A parent handout from the note, in plain words. */
export const patientEducation = (body: { noteText: string; diagnosis: string; medications: string; patientAge: string; language: string; model?: string }) =>
  api.post<{ success: boolean; handout?: string; error?: string }>("/patient-education", { ...body, readingLevel: "6th grade plain language" });

/** The languages a handout can be translated into, by the provider the server uses. */
export const TRANSLATE_NAMES: Record<string, string> = {
  en: "English", es: "Español", fr: "Français", de: "Deutsch", it: "Italiano", pt: "Português", zh: "中文", ar: "العربية",
  ru: "Русский", hi: "हिन्दी", nl: "Nederlands", pl: "Polski", tr: "Türkçe", uk: "Українська", fa: "فارسی", sw: "Kiswahili",
};
export async function translateLanguages(): Promise<string[]> {
  try {
    const data = await api.get<{ success: boolean; provider?: string; languages?: Record<string, string[]> }>("/clinical-assistant/translate/languages");
    const languages = data.success && data.languages ? data.languages : {};
    const codes = languages[data.provider || ""] || languages.libretranslate || [];
    return Object.keys(TRANSLATE_NAMES).filter((code) => codes.includes(code));
  } catch {
    return [];
  }
}
export const translate = (text: string, target: string) =>
  api.post<{ success: boolean; translated?: string; error?: string }>("/clinical-assistant/translate", { message: text, target, format: "text" });

/** What a written document still needs (Clarify): questions for the physician. */
export const clarify = (body: { document: string; context: string; model?: string }) =>
  api.post<{ success: boolean; questions?: string; error?: string }>("/clarify", body);

/** A document sent to the person's Nextcloud as a file. */
export const exportToNextcloud = (content: string, type: string) =>
  api.post<{ success: boolean; message?: string; error?: string }>("/nextcloud/export", { content, filename: `${type}-${Date.now()}`, type });

// ── Encounters saved for later ───────────────────────────────────────────────

export type SavedEncounter = {
  id: number; label: string; enc_type: string; status?: string; created_at: string; updated_at: string; expires_at?: string;
  transcript_preview?: string; note_preview?: string;
};
export type EncounterFull = SavedEncounter & { transcript?: string; generated_note?: string; partial_data?: unknown; version?: number };

export const savedEncounters = () => api.get<{ success: boolean; encounters: SavedEncounter[] }>("/encounters/saved");
export const loadEncounter = (id: number) => api.get<{ success: boolean; encounter: EncounterFull }>(`/encounters/saved/${id}`);

/** Save (or update, with `id`) an encounter under its label. `version` is the
 * one last read, so a save over someone else's newer change is refused (409).
 * `status` is ED's own field ("draft" while recording stages, "final" once
 * Save & Done consolidates them) — every other note type leaves it out. */
export const saveEncounter = (body: {
  id?: number | null; label: string; enc_type: string; transcript: string; generated_note: string; partial_data?: unknown;
  status?: string; idempotency_key?: string; expected_version?: number;
}) => api.post<{ success: boolean; id: number; version?: number }>("/encounters/saved", body);
