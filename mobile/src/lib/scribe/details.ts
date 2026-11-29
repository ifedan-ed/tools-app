// Each note type's own state, kept in its draft's `details` and saved in
// partial_data (lib/scribe/save.ts), so the page, the write and the website
// read the same fields. A draft that hasn't touched a type's state gets the
// website's starting point: a Sick Visit's default review of systems and
// exam, a Well Visit's full lists, ED's first stage, one Hospital Course
// progress note and one lab row, one Chart Review visit.
import type { Dx } from "../notekit/dx";
import { freshEdState, type EdState } from "../notekit/edVisit";
import type { ChartReview, Visit } from "../notekit/chartReview";
import type { HospitalCourse } from "../notekit/hospitalCourse";
import type { ShadessAnswers } from "../notekit/shadess";
import { defaultPe, defaultRos, PE_SYSTEMS, ROS_SYSTEMS, type System, type SystemsData } from "../notekit/systems";
import type { Draft } from "./drafts";

export type SickDetails = { ros: System[]; rosData: SystemsData; pe: System[]; peData: SystemsData; dx: Dx[] };
export const sickOf = (d: Pick<Draft, "details">): SickDetails => ({
  ros: defaultRos(), rosData: {}, pe: defaultPe(), peData: {}, dx: [], ...(d.details?.sick || {}),
});

export type WellDetails = {
  noteStyle: "full" | "short"; vitals: string; screenings: string; vaccines: string; shadessAssessment: string;
  /** The Milestones narrative copied to the note (kept for the physician; never sent, as on the website). */
  milestones: string;
  ros: System[]; rosData: SystemsData; pe: System[]; peData: SystemsData; dx: Dx[];
  /** By Visit Age's visit. */
  visitId: string;
};
export const wellOf = (d: Pick<Draft, "details">): WellDetails => ({
  noteStyle: "full", vitals: "", screenings: "", vaccines: "", shadessAssessment: "", milestones: "",
  ros: ROS_SYSTEMS, rosData: {}, pe: PE_SYSTEMS, peData: {}, dx: [], visitId: "newborn", ...(d.details?.well || {}),
});

/** The SSHADESS screen's own patient fields, its conversation (Listen In lands here), answers and assessment. */
export type ShadessDetails = { age: string; gender: string; transcript: string; answers?: ShadessAnswers; assessment: string; assessmentModel?: string };
export const shadessOf = (d: Pick<Draft, "details">): ShadessDetails => ({ age: "", gender: "", transcript: "", assessment: "", ...(d.details?.shadess || {}) });

export const edOf = (d: Pick<Draft, "details">): EdState => ({ ...freshEdState(), ...(d.details?.ed || {}) });

export type HospitalDetails = Omit<HospitalCourse, "age" | "gender" | "pmh"> & { formatUsed?: string; missing?: string };
const blankHospital = (): HospitalDetails => ({
  setting: "floor", los: "", format: "auto", instructions: "",
  ed: { date: "", content: "", labs: "" }, hp: { date: "", content: "" },
  notes: [{ date: "", type: "progress-attending", content: "" }], labs: [{ date: "", values: "" }],
});
export const hospitalDetails = (d: Pick<Draft, "details">): HospitalDetails => ({ ...blankHospital(), ...(d.details?.hospital || {}) });
/** The hospital course as lib/notekit/hospitalCourse.ts writes it. */
export const hospitalOf = (d: Pick<Draft, "details" | "patient">): HospitalCourse => {
  const h = hospitalDetails(d);
  return { ...h, age: d.patient.age, gender: d.patient.gender, pmh: d.patient.pmh || "" };
};

export const blankVisit = (): Visit => ({ date: "", type: "outpatient", specialist: "", specialty: "", content: "", labs: "" });
export type ChartDetails = Omit<ChartReview, "age" | "gender" | "pmh">;
export const chartDetails = (d: Pick<Draft, "details">): ChartDetails => ({
  type: "outpatient", instructions: "", visits: [blankVisit()], labs: [{ date: "", values: "" }], ...(d.details?.chart || {}),
});
/** The chart review as lib/notekit/chartReview.ts writes it. */
export const chartOf = (d: Pick<Draft, "details" | "patient">): ChartReview => ({ ...chartDetails(d), age: d.patient.age, gender: d.patient.gender, pmh: d.patient.pmh || "" });
