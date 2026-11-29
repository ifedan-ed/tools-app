// The chart review (precharting), as the website's page writes it
// (public/js/chartReview.js): POST /api/generate-chart-review with the visits
// sorted into outpatient, subspecialty and ED, the labs, the patient and the
// kind of review, field for field. (The website sends no templates context here.)
import { api } from "../api";

export type Visit = { date: string; type: "outpatient" | "subspecialty" | "ed"; specialist: string; specialty: string; content: string; labs: string };
export type ChartReview = {
  age: string; gender: string; pmh: string; type: string; instructions: string;
  visits: Visit[]; labs: { date: string; values: string }[];
};

export const REVIEW_TYPES: [string, string][] = [["outpatient", "Outpatient Clinic"], ["subspecialty", "Subspecialty"], ["ed", "ED Visit"]];
export const VISIT_TYPES: [Visit["type"], string][] = [["outpatient", "Outpatient Visit"], ["subspecialty", "Subspecialty Note"], ["ed", "ED Visit"]];

/** The visits with something in them, sorted as the page sorts them, and the labs with values. */
export function chartReviewParts(c: ChartReview) {
  const visits: { date: string; content: string; labs: string; type: "outpatient" }[] = [];
  const subspecialty: { date: string; content: string; labs: string; specialistName: string; specialty: string }[] = [];
  const edVisits: { date: string; content: string; labs: string }[] = [];
  for (const v of c.visits) {
    const content = v.content.trim();
    if (!content) continue;
    const entry = { date: v.date || "", content, labs: v.labs || "" };
    if (v.type === "subspecialty") subspecialty.push({ ...entry, specialistName: v.specialist || "", specialty: v.specialty || "" });
    else if (v.type === "ed") edVisits.push(entry);
    else visits.push({ ...entry, type: "outpatient" });
  }
  const labs = c.labs.filter((l) => l.values.trim()).map((l) => ({ date: l.date || "", values: l.values.trim() }));
  return { visits, subspecialty, edVisits, labs };
}

export function chartReviewBody(c: ChartReview, model?: string) {
  const { visits, subspecialty, edVisits, labs } = chartReviewParts(c);
  return {
    type: c.type, visits, subspecialty, edVisits, labs,
    patientAge: c.age, patientGender: c.gender, pmh: c.pmh, additionalInstructions: c.instructions,
    ...(model ? { model } : {}),
  };
}

/** The notes the review was written from, for Modify to check against. */
export function chartReviewSource(c: ChartReview): string {
  const { visits, subspecialty, edVisits, labs } = chartReviewParts(c);
  const out: string[] = [];
  for (const v of visits) out.push(`VISIT (${v.date}): ${v.content}${v.labs ? `\nLabs: ${v.labs}` : ""}`);
  for (const v of subspecialty) out.push(`SUBSPECIALTY (${v.date}, ${v.specialty}): ${v.content}${v.labs ? `\nLabs: ${v.labs}` : ""}`);
  for (const v of edVisits) out.push(`ED VISIT (${v.date}): ${v.content}${v.labs ? `\nLabs: ${v.labs}` : ""}`);
  for (const l of labs) out.push(`LAB (${l.date}): ${l.values}`);
  return out.join("\n\n");
}

export const writeChartReview = (c: ChartReview, model?: string) =>
  api.post<{ success: boolean; review?: string; model?: string; error?: string }>("/generate-chart-review", chartReviewBody(c, model));
