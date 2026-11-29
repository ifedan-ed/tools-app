// The web's calculator modules (public/js/calculators/*.js) and the tables
// they read, copied unchanged into src/shared and src/reference by
// scripts/sync-shared.js, so the phone gives the website's numbers. The data
// is handed over the way the web's loaders hand it over. Only the typing
// lives here.
/* eslint-disable @typescript-eslint/no-require-imports */
const AGE = require("../shared/calculators/age.js");
const BILI = require("../shared/calculators/bilirubin.js");
const BMI = require("../shared/calculators/bmi.js");
const BP = require("../shared/calculators/bp.js");
const DOSING = require("../shared/calculators/dosing.js");
const GCS = require("../shared/calculators/gcs.js");
const GROWTH = require("../shared/calculators/growth.js");
const RESUS = require("../shared/calculators/resus.js");
const BP_REFERENCE = require("../reference/bp-reference.json");
const BMI_LMS = require("../reference/bmi-lms.json").lms;
const GROWTH_LMS = require("../reference/growth-lms.json").lms;
const AAP_BILI = require("../reference/aap-bilirubin-thresholds.json");
const BHUTANI = require("../reference/bhutani-zones.json").zones;
const RESUS_MEDS = require("../reference/resus-meds.json");
// Fenton preterm weights: the web's one table, shared with Bedside's Neonatal section.
const FENTON = require("../shared/fenton.js").FENTON_LMS;
/* eslint-enable @typescript-eslint/no-require-imports */

export type Sex = "male" | "female";
// BMI rows also carry CDC's 2022 sigma and P95, used above the 95th percentile.
export type LMS = { L: number; M: number; S: number; sigma?: number; P95?: number };
type LmsTable = Record<string, LMS>;
export type Band = { text: string; color: string; bg: string };
export type BPClass = "normal" | "elevated" | "stage1" | "stage2";

// The web's colours and words for each blood-pressure class.
export const BP_LABELS: Record<BPClass, Band> = {
  normal: { text: "Normal", color: "#10b981", bg: "#d1fae5" },
  elevated: { text: "Elevated", color: "#f59e0b", bg: "#fef3c7" },
  stage1: { text: "Stage 1 Hypertension", color: "#f97316", bg: "#ffedd5" },
  stage2: { text: "Stage 2 Hypertension", color: "#ef4444", bg: "#fee2e2" },
};

export function bpAssessment(age: number, sex: Sex, heightCm: number, sys: number, dia: number): {
  height: { z: number; percentile: number };
  systolic: { percentile: number; predicted: number[] };
  diastolic: { percentile: number; predicted: number[] };
  classification: { sysClass: BPClass; diaClass: BPClass; classification: BPClass };
} {
  return BP.calculateBPAssessment(BP_REFERENCE, age, sex, heightCm, sys, dia);
}

/** The BMI at a percentile, as CDC draws it: the LMS curves up to the 95th, the extended ones above. */
export const bmiAtPercentile = BMI.bmiAtPercentile as (row: LMS, p: number) => number;

export function bmiAssessment(sex: Sex, ageYears: number, weightKg: number, heightCm: number): {
  ageMonths: number; bmi: number; z: number; percentile: number;
  classification: Band & { pctOf95: number; bmi95: number };
} {
  return BMI.calculateBMIAssessment(BMI_LMS, sex, ageYears, weightKg, heightCm);
}

export type GrowthTables = {
  wfaLMS: Record<Sex, LmsTable>; wfaDaily: Record<Sex, LmsTable>; cdcWfaLMS: Record<Sex, LmsTable>;
  lfaLMS: Record<Sex, LmsTable>; lfaDaily: Record<Sex, LmsTable>; cdcLfaLMS: Record<Sex, LmsTable>;
  hcfaLMS: Record<Sex, LmsTable>; hcfaDaily: Record<Sex, LmsTable>; wflLMS: Record<Sex, LmsTable>;
};
export type GrowthResult = { source: "WHO" | "CDC"; lms: LMS; z: number; percentile: number };
export const growthTables = GROWTH_LMS as GrowthTables;
export const fentonTables = FENTON as Record<Sex, LmsTable>;
export const bmiTables = BMI_LMS as Record<Sex, LmsTable>;

export const growth = GROWTH as {
  interpolateLMS(table: LmsTable, x: number): LMS;
  valueFromLMS(L: number, M: number, S: number, z: number): number;
  calcZFromLMS(value: number, L: number, M: number, S: number): number;
  normalCDF(z: number): number;
  calcMidParentalHeight(motherCm: number, fatherCm: number, sex: Sex): { target: number; low: number; high: number } | null;
  cdcAgemos(months: number): number;
  growthForAge(tables: GrowthTables, kind: "wfa" | "lfa" | "hcfa", sex: Sex, months: number, value: number): GrowthResult;
  weightForLengthUse(months: number, ageGiven: boolean, lengthCm: number): "wfl" | "bmi" | "out-of-range";
  weightForLength(tables: GrowthTables, sex: Sex, lengthCm: number, weightKg: number): GrowthResult;
  whoChartTable(monthly: LmsTable, daily: LmsTable): LmsTable;
};

/** z and percentile of a measurement against an LMS table, as the web's growth tab works them out. */
export function lmsResult(table: LmsTable, x: number, value: number): { z: number; percentile: number } {
  const lms = growth.interpolateLMS(table, x);
  const z = growth.calcZFromLMS(value, lms.L, lms.M, lms.S);
  return { z, percentile: growth.normalCDF(z) * 100 };
}

/** The web's growth verdict for a percentile (renderGrowthResult). */
export function growthBand(percentile: number): Band & { pctl: string } {
  const pctl = (Math.round(percentile * 100) / 100).toFixed(2);
  const p = Number(pctl);
  if (p >= 95 || p <= 5) return { pctl, color: "#f59e0b", bg: "#fef3c7", text: p <= 5 ? "Below 5th percentile" : "Above 95th percentile" };
  if (p >= 85 || p <= 15) return { pctl, color: "#f97316", bg: "#ffedd5", text: pctl + "th percentile" };
  return { pctl, color: "#10b981", bg: "#d1fae5", text: pctl + "th percentile" };
}

/** Null past the tables' 336 hours (14 days). */
export function aapBilirubin(gaWeeks: number, hours: number, tsb: number, risk: "none" | "medium"): {
  phototherapyThreshold: number; exchangeThreshold: number | null; abovePhototherapy: boolean; aboveExchange: boolean;
  phototherapyTable: Record<string, number>; exchangeTable: Record<string, number> | null;
} | null {
  return BILI.calculateAapBilirubinAssessment(AAP_BILI, gaWeeks, hours, tsb, risk);
}

/** Null outside the nomogram's 12 to 144 hours. */
export function bhutaniZone(hours: number, tsb: number): (Band & { zone: string; p95: number; p75: number; p40: number }) | null {
  return BILI.classifyBhutaniRisk(BHUTANI, hours, tsb);
}

/** The Bhutani 40th / 75th / 95th percentile curves, TSB by hour of life. */
export const bhutaniCurves = BHUTANI as Record<"p95" | "p75" | "p40", Record<string, number>>;

/** Expected blood pressure at a percentile index (0–98) for every age 1–17,
 * at this child's height — what the web's chart draws its curves from. */
/** A predicted BP as the AAP 2017 tables print it: whole mmHg, cut down. */
export const bpPrinted = (value: number): number => BP.printed(value);

export function bpPredicted(sex: Sex, heightCm: number, kind: "sys" | "dia"): number[][] {
  const out: number[][] = [];
  for (let a = 1; a <= 17; a++) out.push(BP.computeBPPercentile(BP_REFERENCE, a, sex, heightCm, kind, kind === "sys" ? 100 : 60).predicted);
  return out;
}

export const dosing = DOSING as {
  calculateBsa(weightKg: number, heightCm: number): number;
  calculateWeightBasedDose(weightKg: number, dosePerKg: number, perDay: number, maxMg: number, mgPerMl: number): {
    singleDose: number; dailyDose: number; volumeMl: number | null; capped: boolean;
  };
};

export const gcs = GCS as {
  calculateGcs(eye: number, verbal: number, motor: number): { total: number; severity: string; color: string; bg: string };
};

export type ResusMed = { name: string; indication: string; category: string; route: string; formula: string };
export const resusMeds = RESUS_MEDS as { source: string; categories: Record<string, { label: string; color: string }>; medications: ResusMed[] };
export function resusDose(formula: string, weightKg: number): { dose: string; extra: string; max: string } {
  return RESUS.calculateResusDose(formula, weightKg);
}

export const age = AGE as { formatParsedAge(months: number): string };
