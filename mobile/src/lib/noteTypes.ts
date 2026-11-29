// The website's eight note types, with its names, groups and order
// (public/index.html's sidebar: Encounters, then Notes), and the request the
// website makes to write each one. The type is chosen before anything is
// recorded (the one chosen last is chosen again next time), and Dictation HPI
// and SOAP Note each remember their own sub-choice.
//
// The words are the website's: each capture button's verb (Start Recording,
// Start Dictation, Dictate, Listen In; New Hospital Course and New Chart
// Review, which are written from earlier notes rather than one recording),
// the Patient Info fields and their choices (Gender Male | Female, with
// Non-binary/Other on Sick Visit and ED; Setting Outpatient | Inpatient | ED),
// and every placeholder. The one app word is the button that writes the
// note: "Write the …", pressed by the clinician once the transcript is in —
// a note is never written by itself.
//
// Every write sends the model chosen for that type (GET /api/models, kept per
// type on the phone) and the physician's style memories (GET
// /api/memories/context, when the account has the memories feature), as the
// website's pages do; SOAP sends its Instructions as additionalInstructions.
// Each type is saved under its own enc_type, so the website's tab of the same
// name loads it (SOAP Note as "soap", with its type in partial_data).
import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

import type { IconName } from "@/components/Icon";
import { api } from "./api";
import { generateEdStage, type Stage } from "./notekit/edVisit";
import { memoriesContext, type NoteChecks } from "./notekit/requests";
import { writeSickVisit } from "./notekit/sickVisit";
import { writeWellVisit } from "./notekit/wellVisit";
import type { Kind, NoteType } from "./recordings";

/** The website's tab ids, which are also the saved encounters' enc_type. */
export type TypeId = "encounter" | "dictation" | "ed" | "hospital" | "chart" | "soap" | "wellvisit" | "sickvisit";

/** A sub-choice: its short label, and the website's full words for it (the accessibility label). */
export type Variant = { id: string; label: string; full: string };

export type NoteTypeDef = {
  id: TypeId;
  name: string;
  group: "Encounters" | "Notes";
  /** The line under the name in the Choose a note sheet. */
  about: string;
  icon: IconName;
  /** What the app-wide recorder records for it: a visit or a dictation; null for a note written from documents. */
  kind: Kind | null;
  /** The website's capture verb; null for Hospital Course and Chart Review. */
  capture: string | null;
  /** Hospital Course and Chart Review start from documents: "New Hospital Course". */
  newVerb?: string;
  variants?: Variant[];
  /** /transcribe's module, as the website's recordingModules.js names it (the backup's label comes from it). */
  module: string;
  genders: string[];
  /** The one field the server refuses the note without, besides the transcript. */
  needs?: "cc" | "age";
  transcriptTitle: string;
  transcriptPlaceholder: string;
  /** The note card's title, as the website's output card heads it. */
  noteTitle: string;
  labelPlaceholder: string;
  agePlaceholder: string;
};

export const GENDERS = ["Male", "Female"];
/** Sick Visit and ED add the website's third choice, shown as Other. */
export const GENDERS_OTHER = ["Male", "Female", "Non-binary/Other"];
/** Gender choices as Segmented options: Other for "Non-binary/Other", read out as the website words it. */
export const genderOptions = (genders: string[]): [string, string, string][] =>
  genders.map((g) => (g === "Non-binary/Other" ? [g, "Other", "Non-binary or other"] : [g, g, g]));

/** The HPI's Setting, the website's values; ED is the website's third, "Emergency Dept". */
export const SETTINGS: [Setting, string, string][] = [["outpatient", "Outpatient", "Outpatient"], ["inpatient", "Inpatient", "Inpatient/Floors"], ["ed", "ED", "Emergency Dept"]];
export type Setting = "outpatient" | "inpatient" | "ed";

const LABEL = "Patient label (e.g. John D, Visit #42)";

export const NOTE_TYPES: NoteTypeDef[] = [
  {
    id: "encounter", name: "Encounter HPI", group: "Encounters", about: "Record the doctor-patient conversation → structured HPI", icon: "chat",
    kind: "encounter", capture: "Start Recording", module: "encounter", genders: GENDERS,
    transcriptTitle: "Transcript", transcriptPlaceholder: "Transcript appears here or type/paste directly...", noteTitle: "Generated HPI",
    labelPlaceholder: LABEL, agePlaceholder: "e.g., 4 years",
  },
  {
    id: "dictation", name: "Dictation HPI", group: "Encounters", about: "Dictate your narrative → polished HPI or SOAP", icon: "wave",
    kind: "dictation", capture: "Start Dictation", module: "dictation", genders: GENDERS,
    variants: [
      { id: "hpi", label: "HPI", full: "HPI Only" },
      { id: "soap-full", label: "Full SOAP", full: "Full SOAP Note" },
      { id: "soap-subjective", label: "Subjective", full: "SOAP Subjective Only" },
      { id: "soap-picu", label: "PICU", full: "PICU Daily Progress (by system)" },
    ],
    transcriptTitle: "Dictation", transcriptPlaceholder: "Dictation appears here or type directly...", noteTitle: "Output",
    labelPlaceholder: LABEL, agePlaceholder: "e.g., 8 months",
  },
  {
    id: "ed", name: "ED Encounter", group: "Encounters", about: "Listen in stage by stage, with don't-miss points → note with 2023 E/M MDM", icon: "heartPulse",
    kind: "encounter", capture: "Listen In", module: "ed", genders: GENDERS_OTHER, needs: "cc",
    transcriptTitle: "Stage 1 Recording / Dictation", transcriptPlaceholder: "Dictate this stage's findings, or type them", noteTitle: "Stage 1 Note",
    labelPlaceholder: "Patient label (e.g. Jane D, 8y abdominal pain)", agePlaceholder: "e.g., 5 years",
  },
  {
    id: "hospital", name: "Hospital Course", group: "Notes", about: "ED note, H&P and progress notes → hospital course", icon: "hospital",
    kind: null, capture: null, newVerb: "New Hospital Course", module: "hospital-note", genders: GENDERS,
    transcriptTitle: "", transcriptPlaceholder: "", noteTitle: "Hospital Course",
    labelPlaceholder: LABEL, agePlaceholder: "e.g., 3 years",
  },
  {
    id: "chart", name: "Chart Review", group: "Notes", about: "Past visits, notes and labs → chart review / precharting", icon: "lists",
    kind: null, capture: null, newVerb: "New Chart Review", module: "chart", genders: GENDERS,
    transcriptTitle: "", transcriptPlaceholder: "", noteTitle: "Chart Review",
    labelPlaceholder: LABEL, agePlaceholder: "e.g., 8 years",
  },
  {
    id: "soap", name: "SOAP Note", group: "Notes", about: "Full SOAP, Subjective only, or PICU daily progress, from dictation", icon: "note",
    kind: "dictation", capture: "Dictate", module: "soap", genders: GENDERS,
    variants: [
      { id: "full", label: "Full SOAP", full: "Full SOAP Note" },
      { id: "subjective", label: "Subjective", full: "Subjective Only" },
      { id: "picu", label: "PICU", full: "PICU Daily Progress (by system)" },
    ],
    transcriptTitle: "Input", transcriptPlaceholder: "Dictate or type encounter details...", noteTitle: "SOAP Note",
    labelPlaceholder: LABEL, agePlaceholder: "e.g., 5 years",
  },
  {
    id: "wellvisit", name: "Well Visit", group: "Notes", about: "By visit, milestones, Lincoln, SSHADESS → well visit note", icon: "baby",
    kind: "encounter", capture: "Listen In", module: "wellvisit", genders: GENDERS, needs: "age",
    transcriptTitle: "Encounter Recording / Dictation", transcriptPlaceholder: "Transcript appears here. Physician can dictate the HPI and encounter details.",
    noteTitle: "Well Visit Note", labelPlaceholder: LABEL, agePlaceholder: "e.g., 9 years",
  },
  {
    id: "sickvisit", name: "Sick Visit", group: "Notes", about: "Chief complaint, ROS and exam → sick visit note", icon: "steth",
    kind: "encounter", capture: "Listen In", module: "sick", genders: GENDERS_OTHER, needs: "cc",
    transcriptTitle: "Encounter Recording / Dictation", transcriptPlaceholder: "Transcript appears here. Physician can dictate the HPI and encounter details.",
    noteTitle: "Sick Visit Note", labelPlaceholder: "Patient label (e.g. John D, 5y fever)", agePlaceholder: "e.g., 5 years",
  },
];

export const TYPE_IDS = NOTE_TYPES.map((t) => t.id);
export const GROUPS: ("Encounters" | "Notes")[] = ["Encounters", "Notes"];

export function isTypeId(v: unknown): v is TypeId {
  return NOTE_TYPES.some((t) => t.id === v);
}

export function noteType(id: string | null | undefined): NoteTypeDef {
  return NOTE_TYPES.find((t) => t.id === id) || NOTE_TYPES[0];
}

/** A type's sub-choice, or its first when the one asked for isn't one of its own. */
export function variantOf(id: TypeId, variant?: string | null): string | undefined {
  const vs = noteType(id).variants;
  if (!vs) return undefined;
  return vs.some((v) => v.id === variant) ? (variant as string) : vs[0].id;
}

/** The button that writes the note, kept as "Write the …". */
export function writeVerb(id: TypeId, variant?: string | null, stage = 1): string {
  const v = variantOf(id, variant);
  switch (id) {
    case "dictation":
      return v === "soap-full" ? "Write the SOAP note" : v === "soap-subjective" ? "Write the subjective" : v === "soap-picu" ? "Write the PICU note" : "Write the HPI";
    case "soap":
      return v === "subjective" ? "Write the subjective" : v === "picu" ? "Write the PICU note" : "Write the SOAP note";
    case "sickvisit": return "Write the sick visit note";
    case "wellvisit": return "Write the well visit note";
    case "ed": return `Write the stage ${stage} note`;
    case "hospital": return "Write the hospital course";
    case "chart": return "Write the chart review";
    default: return "Write the HPI";
  }
}

/** The words after "Write": "the HPI", "the SOAP note". */
export const writeObject = (id: TypeId, variant?: string | null, stage = 1) => writeVerb(id, variant, stage).replace(/^Write /, "");

/** The template a note follows, so Refine and Shorter keep its sections (the website's showNoteChecks category). */
export function templateCategoryOf(id: TypeId, variant?: string | null, noteStyle?: string): string {
  const v = variantOf(id, variant);
  switch (id) {
    case "encounter": return "template_hpi";
    case "dictation": return v === "soap-full" ? "template_soap" : v === "soap-picu" ? "template_picu" : v === "soap-subjective" ? "" : "template_hpi";
    case "soap": return v === "subjective" ? "" : v === "picu" ? "template_picu" : "template_soap";
    case "sickvisit": return "template_sickvisit";
    case "wellvisit": return noteStyle === "short" ? "" : "template_wellvisit";
    case "ed": return "template_ed";
    default: return "";
  }
}

// --- recordings from before the eight types --------------------------------

/** The type and sub-choice a recording's old note choice (lib/recordings.ts NoteType) stands for. */
export function fromLegacy(kind: Kind, note?: NoteType | null): { type: TypeId; variant?: string } {
  switch (note) {
    case "soap": return { type: "soap", variant: "full" };
    case "subjective": return { type: "soap", variant: "subjective" };
    case "picu": return { type: "soap", variant: "picu" };
    case "sickvisit": return { type: "sickvisit" };
    case "wellvisit": return { type: "wellvisit" };
    case "ed": return { type: "ed" };
    default: return kind === "dictation" ? { type: "dictation", variant: "hpi" } : { type: "encounter" };
  }
}

/** The old note choice a recording of this type carries (the recorder's noteType, which older code reads). */
export function toLegacy(id: TypeId, variant?: string | null): NoteType {
  const v = variantOf(id, variant);
  switch (id) {
    case "soap": return v === "subjective" ? "subjective" : v === "picu" ? "picu" : "soap";
    case "dictation": return v === "soap-full" ? "soap" : v === "soap-subjective" ? "subjective" : v === "soap-picu" ? "picu" : "hpi";
    case "sickvisit": case "wellvisit": case "ed": return id;
    default: return "hpi";
  }
}

// --- the choice kept for next time -------------------------------------------

export type Choice = { type: TypeId; variants: Partial<Record<TypeId, string>>; /** The last other type used: the Also used chip. */ previous: TypeId | null };

const KEY = "pa:noteTypeChoice";
// The choice made before the eight types (visit, dictation, soap, subjective, picu, sickvisit, wellvisit, ed).
const OLD_KEY = "pa:noteChoice";
const OLD: Record<string, [TypeId, string?]> = {
  visit: ["encounter"], dictation: ["dictation", "hpi"], soap: ["soap", "full"], subjective: ["soap", "subjective"], picu: ["soap", "picu"],
  sickvisit: ["sickvisit"], wellvisit: ["wellvisit"], ed: ["ed"],
};
const FIRST: Choice = { type: "encounter", variants: {}, previous: null };
let chosen: Choice | null = null;
const listeners = new Set<(c: Choice) => void>();

async function load(): Promise<Choice> {
  if (chosen) return chosen;
  let stored: Choice = FIRST;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const c = JSON.parse(raw);
      if (isTypeId(c?.type)) stored = { type: c.type, variants: c.variants || {}, previous: isTypeId(c.previous) ? c.previous : null };
    } else {
      const old = OLD[(await AsyncStorage.getItem(OLD_KEY)) || ""];
      if (old) stored = { type: old[0], variants: old[1] ? { [old[0]]: old[1] } : {}, previous: null };
    }
  } catch { /* unreadable: Encounter HPI */ }
  // A choice made while this was reading wins over the one stored before it.
  if (!chosen) chosen = stored;
  return chosen;
}
// Read as the app starts, so Scribe opens on it rather than switching to it.
load();

export function getNoteChoice(): Choice {
  return chosen || FIRST;
}

/** Chooses a type (and, for Dictation HPI and SOAP Note, its sub-choice, kept for that type). */
export function setNoteChoice(type: TypeId, variant?: string) {
  const cur = chosen || FIRST;
  const variants = variant && noteType(type).variants ? { ...cur.variants, [type]: variant } : cur.variants;
  const previous = type !== cur.type ? cur.type : cur.previous;
  chosen = { type, variants, previous };
  listeners.forEach((fn) => fn(chosen as Choice));
  AsyncStorage.setItem(KEY, JSON.stringify(chosen)).catch(() => {});
}

/** Scribe's choice: the one made last, or Encounter HPI the first time. */
export function useNoteChoice(): [Choice, (type: TypeId, variant?: string) => void] {
  const [c, setC] = useState<Choice>(chosen ?? FIRST);
  useEffect(() => {
    let live = true;
    load().then((v) => { if (live) setC(v); });
    listeners.add(setC);
    return () => { live = false; listeners.delete(setC); };
  }, []);
  return [c, setNoteChoice];
}

// --- the model, kept per type ---------------------------------------------------

const MODELS_KEY = "pa:noteModels";
let models: Partial<Record<TypeId, string>> | null = null;
const modelListeners = new Set<() => void>();

async function loadModels() {
  if (models) return models;
  let stored = {};
  try { stored = JSON.parse((await AsyncStorage.getItem(MODELS_KEY)) || "{}") || {}; } catch { /* none kept */ }
  if (!models) models = stored;
  return models;
}
loadModels();

/** The model chosen last for this type, or "" for the administrator's default. */
export function typeModel(type: TypeId): string {
  return models?.[type] || "";
}

export function setTypeModel(type: TypeId, model: string) {
  models = { ...(models || {}), [type]: model };
  modelListeners.forEach((l) => l());
  AsyncStorage.setItem(MODELS_KEY, JSON.stringify(models)).catch(() => {});
}

/** The model kept for a type ("" for the default), and a setter that keeps it for next time. */
export function useTypeModel(type: TypeId): [string, (model: string) => void] {
  const [, bump] = useState(0);
  useEffect(() => {
    let live = true;
    loadModels().then(() => { if (live) bump((n) => n + 1); });
    const l = () => bump((n) => n + 1);
    modelListeners.add(l);
    return () => { live = false; modelListeners.delete(l); };
  }, []);
  return [typeModel(type), (m: string) => setTypeModel(type, m)];
}

// --- writing the note ---------------------------------------------------------

/** What the page sends besides the transcript, for the types written from one transcript. */
export type NoteInput = {
  type: TypeId;
  variant?: string;
  transcript: string;
  age: string;
  gender: string;
  setting: Setting;
  cc: string;
  /** SOAP Note's Instructions (optional). */
  instructions?: string;
  model?: string;
  /** False when the account hasn't the memories feature: no style memories are asked for. */
  memories?: boolean;
};

/** What a note still needs before it can be written, or "" — the field the server refuses the request without. */
export function missing(type: TypeId, input: { age: string; cc: string }): string {
  const need = noteType(type).needs;
  if (need === "cc" && !input.cc.trim()) return "Add the chief complaint first";
  if (need === "age" && !input.age.trim()) return "Add the age first";
  return "";
}

/** The note written, how it is saved with the saved encounters, and what the server's checks found. */
export type WrittenNote = { note: string; encType: TypeId; status: string; partialData?: Record<string, unknown>; model?: string; checks: NoteChecks };

function noteOf(r: { success?: boolean; note?: string; error?: string }): string {
  const note = String(r.note || "").trim();
  if (!r.success || !note) throw new Error(r.error || "The note couldn't be written");
  return note;
}

/** The physician's style memories, unless the account hasn't the feature. */
export const memoriesIf = (on?: boolean) => (on === false ? Promise.resolve("") : memoriesContext());

/** The HPI's request, field for field as the website's Encounter HPI and Dictation HPI tabs send it. */
export function hpiBody(input: NoteInput, physicianMemories: string) {
  return {
    transcript: input.transcript, patientAge: input.age.trim(), patientGender: input.gender, setting: input.setting,
    physicianMemories: physicianMemories || null, ...(input.model ? { model: input.model } : {}),
  };
}

/** /generate-soap's type for SOAP Note's and Dictation HPI's sub-choices. */
export function soapType(type: TypeId, variant?: string | null): "full" | "subjective" | "picu" {
  const v = variantOf(type, variant) || "";
  return /picu/.test(v) ? "picu" : /subjective/.test(v) ? "subjective" : "full";
}

/** The SOAP request, as the website's SOAP Note tab sends it (Dictation HPI's SOAP outputs send no instructions, as there). */
export function soapBody(input: NoteInput, physicianMemories: string) {
  return {
    transcript: input.transcript, patientAge: input.age.trim(), patientGender: input.gender, type: soapType(input.type, input.variant),
    ...(input.type === "soap" ? { additionalInstructions: input.instructions || "" } : {}),
    physicianMemories: physicianMemories || null, ...(input.model ? { model: input.model } : {}),
  };
}

/** What partial_data carries, so the website's load handler fills its fields (liveEncounter.js, soap.js). */
export function partialFor(input: NoteInput): Record<string, unknown> {
  const base = { age: input.age.trim(), gender: input.gender };
  switch (input.type) {
    case "encounter": return { ...base, setting: input.setting };
    case "dictation": return { ...base, setting: input.setting, outputType: variantOf("dictation", input.variant) };
    case "soap": return { ...base, type: soapType("soap", input.variant), instructions: input.instructions || "" };
    case "sickvisit": case "ed": return { ...base, cc: input.cc.trim() };
    default: return base;
  }
}

/** Writes the note for a type written from one transcript: Encounter HPI, Dictation HPI (any output), SOAP Note,
 * a Sick Visit or Well Visit from the transcript alone, and an ED encounter's first stage. Hospital Course and
 * Chart Review are written from their documents (lib/notekit/hospitalCourse.ts, chartReview.ts). */
export async function writeNote(input: NoteInput): Promise<WrittenNote> {
  const { transcript, gender } = input;
  const age = input.age.trim();
  const cc = input.cc.trim();
  const model = input.model || "";
  const partialData = partialFor(input);
  const checks = (r: NoteChecks) => ({ dropped: r.dropped, template: r.template });
  switch (input.type) {
    case "sickvisit": {
      const r = await writeSickVisit({ age, gender, cc, transcript, ros: [], rosData: {}, pe: [], peData: {}, dx: [] }, model, input.memories);
      return { note: noteOf(r), encType: "sickvisit", status: "active", partialData, model: r.model, checks: checks(r) };
    }
    case "wellvisit": {
      const r = await writeWellVisit({
        age, gender, noteStyle: "full", vitals: "", transcript, screenings: "", vaccines: "", shadessAssessment: "",
        ros: [], rosData: {}, pe: [], peData: {}, dx: [],
      }, model, input.memories);
      return { note: noteOf(r), encType: "wellvisit", status: "active", partialData, model: r.model, checks: checks(r) };
    }
    case "ed": {
      const r = await generateEdStage(1, transcript, cc, age, gender, "", model, input.memories);
      const stage: Stage = { transcript, note: noteOf(r), dontMiss: r.dontMiss || [], model: r.model || "", generatedAt: new Date().toISOString() };
      return { note: stage.note, encType: "ed", status: "draft", partialData: { ...partialData, stages: [stage], finalized: false }, model: r.model, checks: checks(r) };
    }
    case "soap":
    case "dictation": {
      const memories = await memoriesIf(input.memories);
      if (input.type === "soap" || variantOf("dictation", input.variant) !== "hpi") {
        const r = await api.post<{ success?: boolean; soap?: string; model?: string; error?: string } & NoteChecks>("/generate-soap", soapBody(input, memories));
        const note = String(r.soap || "").trim();
        if (!note) throw new Error(r.error || "The note couldn't be written");
        return { note, encType: input.type, status: "active", partialData, model: r.model, checks: checks(r) };
      }
      const r = await api.post<{ success?: boolean; hpi?: string; model?: string; error?: string } & NoteChecks>("/generate-hpi-dictation", hpiBody(input, memories));
      const note = String(r.hpi || "").trim();
      if (!note) throw new Error(r.error || "The note couldn't be written");
      return { note, encType: "dictation", status: "active", partialData, model: r.model, checks: checks(r) };
    }
    default: {
      const memories = await memoriesIf(input.memories);
      const r = await api.post<{ success?: boolean; hpi?: string; model?: string; error?: string } & NoteChecks>("/generate-hpi-encounter", hpiBody(input, memories));
      const note = String(r.hpi || "").trim();
      if (!note) throw new Error(r.error || "The note couldn't be written");
      return { note, encType: "encounter", status: "active", partialData, model: r.model, checks: checks(r) };
    }
  }
}
