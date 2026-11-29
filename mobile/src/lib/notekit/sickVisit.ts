// The sick visit note, as the website's page writes it (public/js/sickVisit.js):
// POST /api/sick-visit/note with the demographics, the chief complaint, the
// transcript, the ROS and PE as text, the diagnoses and the physician's
// templates, field for field.
import { api } from "../api";
import { formatDxForAI, type Dx } from "./dx";
import { memoriesContext, type NoteChecks } from "./requests";
import { formatForAI, type System, type SystemsData } from "./systems";

export type SickVisit = {
  age: string; gender: string; cc: string; transcript: string;
  ros: System[]; rosData: SystemsData; pe: System[]; peData: SystemsData; dx: Dx[];
};

export const GENDERS = ["Male", "Female", "Non-binary/Other"];

export function sickVisitBody(v: SickVisit, memories: string, model: string) {
  const rosText = formatForAI(v.ros, v.rosData, "Review of Systems");
  const peText = formatForAI(v.pe, v.peData, "Physical Examination");
  const dxText = formatDxForAI(v.dx);
  return {
    patientAge: v.age,
    patientGender: v.gender,
    chiefComplaint: v.cc,
    transcript: v.transcript || null,
    ros: rosText || null,
    physicalExam: peText || null,
    diagnoses: dxText || null,
    physicianMemories: memories || null,
    model,
  };
}

/** `memories` false: the account hasn't the memories feature, so none are asked for. */
export async function writeSickVisit(v: SickVisit, model: string, memories = true) {
  const body = sickVisitBody(v, memories ? await memoriesContext() : "", model);
  return api.post<{ success: boolean; note?: string; model?: string; error?: string } & NoteChecks>("/sick-visit/note", body);
}
