// The Milestones sub-tab's developmental assessment, as the website writes
// it (public/js/milestones.js): each milestone marked Achieved, Not Yet or
// left unassessed, then POST /api/generate-milestone-narrative for the
// write-up and POST /api/generate-milestone-summary for a three-sentence
// version of it.
import { api } from "../api";

export const OUTPUT_FORMATS: { value: "narrative" | "list"; name: string }[] = [
  { value: "narrative", name: "Narrative (paragraphs)" },
  { value: "list", name: "Structured List" },
];

/** The Milestones sub-tab's age group picker (public/js/milestones.js
 * populateAgeGroups): its options are the milestone table's own keys, each
 * used as both value and name — the static HTML's nicer-looking options
 * ("2 Years" for "24 months") are placeholders the script replaces with
 * these as soon as the table loads, so a request's ageGroup is the key. */
export const ageGroupOptions = (data: Record<string, unknown>): { value: string; name: string }[] => Object.keys(data).map((key) => ({ value: key, name: key }));

export type MilestoneStatus = "yes" | "no" | null;
export type MilestoneItem = { domain: string; milestone: string; status: MilestoneStatus };
/** One checklist item per domain + milestone text, keyed as the website's `domain-idx`. */
export type MilestoneState = Record<string, MilestoneItem>;

export function blankMilestoneState(data: Record<string, string[]>): MilestoneState {
  const state: MilestoneState = {};
  for (const domain of Object.keys(data)) data[domain].forEach((milestone, idx) => { state[`${domain}-${idx}`] = { domain, milestone, status: null }; });
  return state;
}

/** Pressing the same Yes/No again clears it, as the website's toggle does. */
export function toggleMilestone(state: MilestoneState, id: string, action: "yes" | "no"): MilestoneState {
  const item = state[id];
  if (!item) return state;
  return { ...state, [id]: { ...item, status: item.status === action ? null : action } };
}

export const allMilestonesYes = (state: MilestoneState): MilestoneState => Object.fromEntries(Object.entries(state).map(([id, m]) => [id, { ...m, status: "yes" as const }]));
export const clearAllMilestones = (state: MilestoneState): MilestoneState => Object.fromEntries(Object.entries(state).map(([id, m]) => [id, { ...m, status: null }]));

export const milestoneSummaryCounts = (state: MilestoneState) => {
  const items = Object.values(state);
  return { achieved: items.filter((m) => m.status === "yes").length, notAchieved: items.filter((m) => m.status === "no").length, notAssessed: items.filter((m) => m.status === null).length };
};

export function milestoneNarrativeBody(state: MilestoneState, ageGroup: string, patientAge: string, patientGender: string, format: "narrative" | "list", model: string) {
  return { milestones: Object.values(state), ageGroup, patientAge, patientGender, format, model };
}

export const generateMilestoneNarrative = (state: MilestoneState, ageGroup: string, patientAge: string, patientGender: string, format: "narrative" | "list", model: string) =>
  api.post<{ success: boolean; narrative?: string; model?: string; error?: string; summary?: { achieved: number; notAchieved: number; notAssessed: number } }>(
    "/generate-milestone-narrative", milestoneNarrativeBody(state, ageGroup, patientAge, patientGender, format, model),
  );

export const generateMilestoneSummary = (narrative: string, ageGroup: string, patientAge: string, patientGender: string, model: string) =>
  api.post<{ success: boolean; summary?: string; model?: string; error?: string }>(
    "/generate-milestone-summary", { narrative, ageGroup, patientAge, patientGender, model },
  );
