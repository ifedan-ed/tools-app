// The well visit note, as the website's Note sub-tab writes it
// (public/js/shadess.js generateWvNote): POST /api/well-visit/note with the
// demographics, vitals, screenings, vaccines, the SSHADESS carry-over, the
// ROS and PE as text, the diagnoses and the physician's templates — field
// for field. The website's "Developmental Assessment" carry-over textarea is
// never part of this request either; it is kept only for the physician to
// read and copy by hand.
import { api } from "../api";
import { formatDxForAI, type Dx } from "./dx";
import { memoriesContext, type NoteChecks } from "./requests";
import { formatForAI, type System, type SystemsData } from "./systems";

export const NOTE_STYLES: { value: "full" | "short"; name: string }[] = [
  { value: "full", name: "Full Encounter Note" },
  { value: "short", name: "Brief SOAP" },
];

export type WellVisit = {
  age: string; gender: string; noteStyle: "full" | "short"; vitals: string; transcript: string;
  screenings: string; vaccines: string; shadessAssessment: string;
  ros: System[]; rosData: SystemsData; pe: System[]; peData: SystemsData; dx: Dx[];
};

/** The template category Modify and Shorter keep to: the full note follows
 * the physician's well visit template, the brief SOAP follows none. */
export const templateCategory = (noteStyle: "full" | "short") => (noteStyle === "short" ? "" : "template_wellvisit");

export function wellVisitBody(v: WellVisit, memories: string, model: string) {
  const rosText = formatForAI(v.ros, v.rosData, "Review of Systems");
  const peText = formatForAI(v.pe, v.peData, "Physical Examination");
  const dxText = formatDxForAI(v.dx);
  return {
    patientAge: v.age,
    visitAge: v.age,
    patientGender: v.gender,
    // The website sends these three as typed, empty string included — only
    // the transcript and the SSHADESS carry-over turn an empty box into null.
    vitals: v.vitals,
    transcript: v.transcript || null,
    screenings: v.screenings,
    vaccines: v.vaccines,
    shadessAssessment: v.shadessAssessment || null,
    ros: rosText || null,
    physicalExam: peText || null,
    diagnoses: dxText || null,
    physicianMemories: memories || null,
    noteStyle: v.noteStyle,
    model,
  };
}

/** `memories` false: the account hasn't the memories feature, so none are asked for. */
export async function writeWellVisit(v: WellVisit, model: string, memories = true) {
  const body = wellVisitBody(v, memories ? await memoriesContext() : "", model);
  return api.post<{ success: boolean; note?: string; model?: string; error?: string } & NoteChecks>("/well-visit/note", body);
}
