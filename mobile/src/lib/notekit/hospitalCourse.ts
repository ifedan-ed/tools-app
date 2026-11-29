// The hospital course, as the website's page writes it (public/js/hospitalCourse.js):
// POST /api/generate-hospital-course with the ED note, the H&P, the progress
// notes and labs by date, the patient and unit, the format asked for and the
// physician's templates, field for field.
import { api } from "../api";
import { memoriesContext } from "./requests";

export type HcNote = { date: string; type: string; content: string };
export type HcLab = { date: string; values: string };
export type HospitalCourse = {
  age: string; gender: string; pmh: string; setting: string; los: string; format: string; instructions: string;
  ed: { date: string; content: string; labs: string }; hp: { date: string; content: string }; notes: HcNote[]; labs: HcLab[];
};

export const SETTINGS: [string, string][] = [["floor", "General Floor"], ["picu", "PICU"], ["nicu", "NICU"], ["psych", "Psych/Behavioral"]];
export const FORMATS: [string, string][] = [["auto", "Auto (AI decides)"], ["prose", "Prose Summary"], ["dayByDay", "Day by Day"], ["organSystem", "Organ System (ICU)"]];
export const NOTE_TYPES: [string, string][] = [
  ["progress-attending", "Progress - Attending"], ["progress-resident", "Progress - Resident"], ["progress-np", "Progress - NP/PA"],
  ["consult", "Consult Note"], ["procedure", "Procedure Note"], ["discharge-summary", "Discharge Summary"],
];

/** What the page sends: only notes and labs with something in them, and no ED note or H&P when empty. */
export function hospitalCourseParts(h: HospitalCourse) {
  const notes = h.notes.filter((n) => n.content.trim()).map((n) => ({ date: n.date || "", type: n.type || "progress-attending", content: n.content.trim() }));
  const edContent = h.ed.content.trim();
  const edNote = edContent ? { date: h.ed.date || "", content: edContent, labs: h.ed.labs || "" } : null;
  const hpContent = h.hp.content.trim();
  const hAndP = hpContent ? { date: h.hp.date || "", content: hpContent } : null;
  const labs = h.labs.filter((l) => l.values.trim()).map((l) => ({ date: l.date || "", values: l.values.trim() }));
  return { notes, edNote, hAndP, labs };
}

export function hospitalCourseBody(h: HospitalCourse, memories: string, model?: string) {
  const { notes, edNote, hAndP, labs } = hospitalCourseParts(h);
  return {
    notes, edNote, hAndP, labs,
    patientAge: h.age, patientGender: h.gender, pmh: h.pmh, setting: h.setting, los: h.los,
    formatPreference: h.format, additionalInstructions: h.instructions,
    physicianMemories: memories || null,
    ...(model ? { model } : {}),
  };
}

/** The notes the course was written from, for Modify to check against. */
export function hospitalCourseSource(h: HospitalCourse): string {
  const { notes, edNote, hAndP, labs } = hospitalCourseParts(h);
  const out: string[] = [];
  if (hAndP) out.push(`H&P (${hAndP.date}): ${hAndP.content}`);
  if (edNote) out.push(`ED NOTE (${edNote.date}): ${edNote.content}${edNote.labs ? `\nLabs: ${edNote.labs}` : ""}`);
  for (const n of notes) out.push(`NOTE (${n.date} ${n.type}): ${n.content}`);
  if (labs.length) out.push(`LABS:\n${labs.map((l) => `${l.date ? `${l.date}: ` : ""}${l.values}`).join("\n")}`);
  return out.join("\n\n");
}

/** `memories` false: the account hasn't the memories feature, so none are asked for. */
export async function writeHospitalCourse(h: HospitalCourse, model?: string, memories = true) {
  return api.post<{ success: boolean; hospitalCourse?: string; format?: string; model?: string; error?: string }>(
    "/generate-hospital-course", hospitalCourseBody(h, memories ? await memoriesContext() : "", model));
}
