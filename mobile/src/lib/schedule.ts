// The web's immunization schedule and catch-up rules
// (public/data/well-visit/schedule.json, copied by scripts/sync-shared.js),
// shaped for the two schedule screens.
import NAMES from "@/reference/vaccine-names.json";
import SCHEDULE from "@/reference/well-visit-schedule.json";

export type Dose = { vaccine: string; dose: number | string; notes?: string };
export type Visit = { id: string; label: string; doses: Dose[] };
export type CatchUp = {
  key: string; name: string; minimumAgeForDose1?: string; maxAgeForDose1?: string; finalDoseMaxAge?: string;
  series: { dose: number | string; minimumAge?: string; minimumIntervalToPrev?: string; notes?: string }[];
  notes: string[];
};

const names = NAMES as Record<string, string>;
const periodicity = SCHEDULE.periodicity as unknown as Record<string, { vaccines?: Dose[] }>;

export function vaccineName(key: string): string {
  return names[key] || key;
}

/** "Dose 2", or the schedule's own word for it ("Annual", "Catch-up"). */
export function doseLabel(dose: number | string): string {
  if (typeof dose === "number") return `Dose ${dose}`;
  const s = String(dose);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The visits that give vaccines, in age order. */
export const VISITS: Visit[] = SCHEDULE.visitAges
  .map((v) => ({ id: v.id, label: v.label, doses: periodicity[v.id]?.vaccines || [] }))
  .filter((v) => v.doses.length > 0);

/** Each vaccine, in the order the web's table lists them, with the visits that give it. */
export const BY_VACCINE: { key: string; name: string; visits: { label: string; dose: number | string; notes?: string }[] }[] = (() => {
  const order: string[] = [];
  for (const v of VISITS) for (const d of v.doses) if (!order.includes(d.vaccine)) order.push(d.vaccine);
  return order.map((key) => ({
    key,
    name: vaccineName(key),
    visits: VISITS.flatMap((v) => v.doses.filter((d) => d.vaccine === key).map((d) => ({ label: v.label, dose: d.dose, notes: d.notes }))),
  }));
})();

export const CATCH_UP: CatchUp[] = Object.entries(SCHEDULE.catchUpSchedule as unknown as Record<string, Omit<CatchUp, "key" | "name" | "notes"> & { catchUpNotes?: string | string[] }>)
  .map(([key, v]) => ({
    key,
    name: vaccineName(key),
    minimumAgeForDose1: v.minimumAgeForDose1,
    maxAgeForDose1: v.maxAgeForDose1,
    finalDoseMaxAge: v.finalDoseMaxAge,
    series: v.series || [],
    notes: Array.isArray(v.catchUpNotes) ? v.catchUpNotes : v.catchUpNotes ? [v.catchUpNotes] : [],
  }));
