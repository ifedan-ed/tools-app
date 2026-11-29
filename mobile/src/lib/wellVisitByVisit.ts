// The By Visit Age panel of the website's Well Visit tab (public/js/wellVisit.js
// renderVisitPanel and friends): for one visit age, its billing codes, the
// measurements, vaccines and screens it calls for, expected growth, feeding
// guidance, expected reflexes, the BMI classification table, and any note —
// all from the same schedule the app already ships (reference/well-visit-
// schedule.json). No server call: this panel is reference content, read
// straight from that file, exactly as the website reads it from the browser.
import LABELS from "@/reference/well-visit-labels.json";
import NAMES from "@/reference/vaccine-names.json";
import SCHEDULE from "@/reference/well-visit-schedule.json";

const names = NAMES as Record<string, string>;
export const vaccineName = (key: string): string => names[key] || key;

type DueVaccine = { vaccine: string; dose: number | string; notes?: string };
type Periodicity = {
  icd10?: string; cpt?: string; notes?: string;
  measurements?: Record<string, string>; sensory?: Record<string, string>; developmental?: Record<string, string>;
  procedures?: Record<string, string>; oralHealth?: Record<string, string>; vaccines?: DueVaccine[];
};
const PERIODICITY = SCHEDULE.periodicity as unknown as Record<string, Periodicity>;
const WELL_VISIT_CODES = SCHEDULE.wellVisitCodes as unknown as Record<string, { icd10: string; cpt: string; description: string }>;
type GrowthRef = { weight?: string; length?: string; headCirc?: string; feeding?: string[]; bmiClassification?: boolean };
const GROWTH_REFERENCE = SCHEDULE.growthReference as unknown as Record<string, GrowthRef>;
type Reflex = { name: string; status: string; note: string };
const REFLEXES_REFERENCE = SCHEDULE.reflexesReference as unknown as Record<string, { intro?: string; reflexes: Reflex[] }>;
export const BMI_CLASSIFICATION = SCHEDULE.bmiClassification as unknown as { appliesAge: string; notes: string; categories: { label: string; range: string; color: string; action: string }[] };
const ANTICIPATORY_GUIDANCE = SCHEDULE.anticipatoryGuidance as unknown as Record<string, string[]>;

export const ERA_NAMES: Record<string, string> = {
  prenatal: "Prenatal", infancy: "Infancy (0–12 mo)", earlyChildhood: "Early Childhood (1–5 y)",
  middleChildhood: "Middle Childhood (6–11 y)", adolescence: "Adolescence (11–21 y)",
};

/** Visit ids grouped by era, in the website's select-box order. */
export const VISITS_BY_ERA: { era: string; label: string; visits: { id: string; label: string }[] }[] = (() => {
  const groups: Record<string, { id: string; label: string }[]> = {};
  for (const v of SCHEDULE.visitAges) (groups[v.era] ||= []).push({ id: v.id, label: v.label });
  return Object.keys(groups).map((era) => ({ era, label: ERA_NAMES[era] || era, visits: groups[era] }));
})();

export const SSHADESS_VISITS = ["12y", "13y", "14y", "15y", "16y", "17y", "18y", "19y", "20y", "21y"];

const label = (visitId: string) => SCHEDULE.visitAges.find((v) => v.id === visitId)?.label || visitId;

// getGrowthDataForVisit / getReflexDataForVisit (public/js/wellVisit.js):
// direct key first, then an age-range alias — the two tables group ages
// slightly differently (reflexes keep 3-5y together; growth keeps them apart).
const GROWTH_ALIAS: Record<string, string> = {
  newborn: "newborn", "3-5d": "newborn", "1mo": "1mo", "2mo": "2mo", "4mo": "4mo", "6mo": "6mo", "9mo": "9mo",
  "12mo": "12mo", "15mo": "15mo", "18mo": "18mo", "24mo": "24mo", "30mo": "30mo", "3y": "3y", "4y": "4y", "5y": "5y",
  "6y": "6y_to_10y", "7y": "6y_to_10y", "8y": "6y_to_10y", "9y": "6y_to_10y", "10y": "6y_to_10y",
  "11y": "11y_to_14y", "12y": "11y_to_14y", "13y": "11y_to_14y", "14y": "11y_to_14y",
  "15y": "15y_to_21y", "16y": "15y_to_21y", "17y": "15y_to_21y", "18y": "15y_to_21y", "19y": "15y_to_21y", "20y": "15y_to_21y", "21y": "15y_to_21y",
};
const REFLEX_ALIAS: Record<string, string> = { ...GROWTH_ALIAS, "3y": "3y_to_5y", "4y": "3y_to_5y", "5y": "3y_to_5y" };

export const growthReferenceFor = (visitId: string): GrowthRef | null => GROWTH_REFERENCE[visitId] || GROWTH_REFERENCE[GROWTH_ALIAS[visitId]] || null;
export const reflexesReferenceFor = (visitId: string) => REFLEXES_REFERENCE[visitId] || REFLEXES_REFERENCE[REFLEX_ALIAS[visitId]] || null;

// The era-bucketed anticipatory guidance (loaded by the website but never
// shown there) mapped onto the By Visit selector's own, coarser visit ids.
const GUIDANCE_ALIAS: Record<string, string> = {
  prenatal: "prenatal", newborn: "newborn_to_1mo", "3-5d": "newborn_to_1mo", "1mo": "newborn_to_1mo",
  "2mo": "2mo_to_6mo", "4mo": "2mo_to_6mo", "6mo": "2mo_to_6mo",
  "9mo": "9mo_to_18mo", "12mo": "9mo_to_18mo", "15mo": "9mo_to_18mo", "18mo": "9mo_to_18mo",
  "24mo": "2y_to_5y", "30mo": "2y_to_5y", "3y": "2y_to_5y", "4y": "2y_to_5y", "5y": "2y_to_5y",
  "6y": "6y_to_10y", "7y": "6y_to_10y", "8y": "6y_to_10y", "9y": "6y_to_10y", "10y": "6y_to_10y",
  "11y": "11y_to_14y", "12y": "11y_to_14y", "13y": "11y_to_14y", "14y": "11y_to_14y",
  "15y": "15y_to_21y", "16y": "15y_to_21y", "17y": "15y_to_21y", "18y": "15y_to_21y", "19y": "15y_to_21y", "20y": "15y_to_21y", "21y": "15y_to_21y",
};
export const anticipatoryGuidanceFor = (visitId: string): string[] => ANTICIPATORY_GUIDANCE[GUIDANCE_ALIAS[visitId]] || [];

/** A reflex's status badge color (public/js/wellVisit.js reflexStatusColor). */
export function reflexStatusColor(status: string): string {
  const s = (status || "").toLowerCase();
  if (s.includes("absent / integrated") || s === "absent" || s.includes("integrated")) return "#059669";
  if (s.includes("present") && s.includes("lifelong")) return "#059669";
  if (s.includes("present")) return "#2563eb";
  if (s.includes("peak")) return "#2563eb";
  if (s.includes("emerging")) return "#7c3aed";
  if (s.includes("fading")) return "#d97706";
  if (s.includes("transition")) return "#d97706";
  if (s.includes("down-going")) return "#059669";
  if (s.includes("up-going")) return "#d97706";
  if (s.includes("2+")) return "#2563eb";
  return "#475569";
}

export type StatusItem = { key: string; label: string; status: "dot" | "range" | "risk" | string; statusText: "Recommended" | "In Range" | "If at Risk" };

function statusItems(obj: Record<string, string> | undefined, table: Record<string, string>, exclude: string[] = []): StatusItem[] {
  return Object.keys(obj || {})
    .filter((k) => obj![k] && !exclude.includes(k))
    .map((k) => {
      const status = obj![k];
      const statusText = status === "dot" ? "Recommended" : status === "range" ? "In Range" : "If at Risk";
      return { key: k, label: table[k] || k, status, statusText };
    });
}

export type VisitDetail = {
  visitId: string; label: string;
  codes: { icd10: string; cpt: string; description: string } | null;
  measurements: string[]; // labels of what's due, "(range)" suffix handled by the caller
  measurementsRange: Set<string>;
  vaccines: { key: string; fullName: string; dose?: number | string; notes?: string }[];
  sensory: StatusItem[]; developmental: StatusItem[]; procedures: StatusItem[]; oralHealth: StatusItem[];
  growth: GrowthRef | null; reflexes: { intro?: string; reflexes: Reflex[] } | null;
  showBmiTable: boolean; notes?: string; guidance: string[];
};

/** Everything the By Visit panel shows for one visit, as wellVisit.js's renderVisitPanel assembles it. */
export function visitDetail(visitId: string): VisitDetail | null {
  const data = PERIODICITY[visitId];
  if (!data) return null;
  const measDue = Object.keys(data.measurements || {}).filter((k) => data.measurements![k] === "dot" || data.measurements![k] === "range");
  const growth = growthReferenceFor(visitId);
  return {
    visitId, label: label(visitId),
    codes: WELL_VISIT_CODES[visitId] || null,
    measurements: measDue.map((k) => LABELS.MEASURE_LABELS[k as keyof typeof LABELS.MEASURE_LABELS] || k),
    measurementsRange: new Set(measDue.filter((k) => data.measurements![k] === "range").map((k) => LABELS.MEASURE_LABELS[k as keyof typeof LABELS.MEASURE_LABELS] || k)),
    vaccines: (data.vaccines || []).map((v) => ({ key: `vax_${v.vaccine}_d${v.dose || ""}`, fullName: vaccineName(v.vaccine), dose: v.dose, notes: v.notes })),
    sensory: statusItems(data.sensory, LABELS.SENSORY_LABELS),
    developmental: statusItems(data.developmental, LABELS.SCREEN_LABELS),
    procedures: statusItems(data.procedures, LABELS.PROC_LABELS, ["immunization"]),
    oralHealth: statusItems(data.oralHealth, LABELS.ORAL_LABELS),
    growth, reflexes: reflexesReferenceFor(visitId),
    showBmiTable: !!growth?.bmiClassification,
    notes: data.notes,
    guidance: anticipatoryGuidanceFor(visitId),
  };
}

// ── The vaccine and screening statuses the physician records at this visit,
// kept locally (the website's own ped_visit_statuses, in localStorage) ──────
export type VisitStatus = { status: string; note: string };
export type VisitStatuses = Record<string, VisitStatus>;

export const statusKey = (visitId: string, itemKey: string) => `${visitId}.${itemKey}`;

/** The same value clicked again clears it, as on the website. */
export function toggleVisitStatus(statuses: VisitStatuses, key: string, value: string): VisitStatuses {
  const cur = statuses[key];
  const next = cur?.status === value ? "" : value;
  return { ...statuses, [key]: { status: next, note: cur?.note || "" } };
}

export const setVisitStatusNote = (statuses: VisitStatuses, key: string, note: string): VisitStatuses => ({ ...statuses, [key]: { status: statuses[key]?.status || "", note } });

export function clearVisit(statuses: VisitStatuses, visitId: string): VisitStatuses {
  const next = { ...statuses };
  for (const k of Object.keys(next)) if (k.startsWith(`${visitId}.`)) delete next[k];
  return next;
}

/** "Copy to Visit Note" (copyVisitStatusesToNote): the vaccine and screening lines for this visit only. */
export function copyVisitToNoteLines(statuses: VisitStatuses, detail: VisitDetail): { vaccines: string[]; screenings: string[] } {
  const vaccines = detail.vaccines
    .map((v) => ({ v, s: statuses[statusKey(detail.visitId, v.key)] }))
    .filter((x) => x.s?.status)
    .map(({ v, s }) => `${v.fullName}${v.dose ? ` Dose ${v.dose}` : ""}: ${s!.status}${s!.note ? ` (${s!.note})` : ""}`);
  const screenings = [...detail.sensory, ...detail.developmental, ...detail.procedures, ...detail.oralHealth]
    .map((item) => ({ item, s: statuses[statusKey(detail.visitId, item.key)] }))
    .filter((x) => x.s?.status)
    .map(({ item, s }) => `${item.label}: ${s!.status}${s!.note ? ` (${s!.note})` : ""}`);
  return { vaccines, screenings };
}
