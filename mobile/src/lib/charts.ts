// What each calculator chart shows, as the website's calculators.js builds
// it: the same tables, the same seven percentile curves and bands, the same
// axes (months up to 24 months, years after), the mid-parental target, the
// blood-pressure curves at the child's height, and the bilirubin thresholds.
import type { ChartSpec, Mark, Series } from "@/components/Chart";
import { bhutaniCurves, bmiAtPercentile, bmiTables, bpPredicted, bpPrinted, fentonTables, growth, growthTables as T, type LMS, type Sex } from "@/lib/calcs";
import { ordinal } from "@/lib/format";

type LmsTable = Record<string, LMS>;

// The website's seven curves: 3rd/97th dashed, the 50th heavy.
const LINES = [
  { p: 3, z: -1.88079, color: "rgba(220,38,38,0.9)", dash: [6, 4], width: 1.4 },
  { p: 10, z: -1.28155, color: "rgba(234,88,12,0.9)", dash: [], width: 1.2 },
  { p: 25, z: -0.67449, color: "rgba(202,138,4,0.85)", dash: [], width: 1.1 },
  { p: 50, z: 0, color: "rgba(22,163,74,0.95)", dash: [], width: 2.4 },
  { p: 75, z: 0.67449, color: "rgba(37,99,235,0.85)", dash: [], width: 1.1 },
  { p: 90, z: 1.28155, color: "rgba(124,58,237,0.9)", dash: [], width: 1.2 },
  { p: 97, z: 1.88079, color: "rgba(219,39,119,0.9)", dash: [6, 4], width: 1.4 },
];

const sorted = (table: Record<string, unknown>) => Object.keys(table).map((k) => [Number(k), k] as const).sort((a, b) => a[0] - b[0]);

/** generatePercentileCurves: the curves, with the 3–97, 10–90 and 25–75 bands. */
function percentileSeries(table: LmsTable): Series[] {
  const keys = sorted(table);
  const series: Series[] = LINES.map((pl) => ({
    points: keys.flatMap(([x, k]) => {
      const l = table[k];
      const y = l.sigma != null && l.P95 != null ? bmiAtPercentile(l, pl.p) : growth.valueFromLMS(l.L, l.M, l.S, pl.z);
      return Number.isFinite(y) && y > 0 ? [{ x, y: Math.round(y * 100) / 100 }] : [];
    }),
    color: pl.color, width: pl.width, dash: pl.dash, label: ordinal(pl.p),
  }));
  series[0].fill = { to: 6, color: "rgba(220,38,38,0.04)" };
  series[1].fill = { to: 5, color: "rgba(234,88,12,0.04)" };
  series[2].fill = { to: 4, color: "rgba(163,163,163,0.05)" };
  return series;
}

/** A months table re-keyed in years, rounded as the website rounds it. */
function inYears(table: LmsTable, decimals: number): LmsTable {
  const out: LmsTable = {};
  for (const k of Object.keys(table)) out[String(Number((Number(k) / 12).toFixed(decimals)))] = table[k];
  return out;
}

const patient = (x: number, y: number): Mark => ({ x, y, color: "#2563eb", ring: "#ffffff", ringWidth: 1.8, r: 5 });

// The website's growth tooltip: "50th: 12.3"; the patient with the y axis's unit.
const growthTip = (yLabel: string): ChartSpec["tip"] => ({
  series: (name, _x, y) => `${name}: ${y.toFixed(1)}`,
  mark: (_name, _x, y) => `Patient: ${y.toFixed(1)} ${yLabel.split("(").pop()?.replace(")", "")}`,
});

function percentileChart(table: LmsTable, x: number, y: number, xLabel: string, yLabel: string, extra: Series[] = []): ChartSpec {
  return { series: [...percentileSeries(table), ...extra], marks: [patient(x, y)], xLabel, yLabel, labels: true, tip: growthTip(yLabel) };
}

export type GrowthKind = "wfa" | "lfa" | "hcfa" | "wfl" | "fenton";

/** The growth tab's chart for what was entered, or null where the website
 * draws none (from 2 years the weight-for-length tab gives BMI for age, with
 * no chart). WHO by the day in the first 13 weeks, as the result reads it. */
export function growthChart(kind: GrowthKind, sex: Sex, input: { months: number; ageGiven?: boolean; ga?: number; weight?: number; length?: number; head?: number; mph?: { target: number; low: number; high: number } | null }): ChartSpec | null {
  const { months, weight: w, length: len, head } = input;
  const years = Number((months / 12).toFixed(2));
  const cdc = months >= 24;
  if (kind === "fenton") return input.ga && w ? percentileChart(fentonTables[sex], input.ga, w * 1000, "Gestational age (weeks)", "Weight (g)") : null;
  if (kind === "wfl") {
    if (!w || !len || growth.weightForLengthUse(months, !!input.ageGiven, len) !== "wfl") return null;
    return percentileChart(T.wflLMS[sex], len, w, "Length (cm)", "Weight (kg)");
  }
  if (kind === "wfa" && w) {
    return cdc ? percentileChart(inYears(T.cdcWfaLMS[sex], 2), years, w, "Age (years)", "Weight (kg)")
      : percentileChart(growth.whoChartTable(T.wfaLMS[sex], T.wfaDaily[sex]), months, w, "Age (months)", "Weight (kg)");
  }
  if (kind === "lfa" && len) {
    // The mid-parental target as the website draws it: a band from low to
    // high and the target dashed, across 17–20 years (204–240 months).
    const extra: Series[] = [];
    const mph = input.mph;
    if (mph) {
      const [x1, x2] = cdc ? [17, 20] : [204, 240];
      extra.push({ points: [{ x: x1, y: mph.low }, { x: x2, y: mph.low }], color: "rgba(139,92,246,0.3)", width: 1, straight: true, fill: { to: LINES.length + 1, color: "rgba(139,92,246,0.1)" } });
      extra.push({ points: [{ x: x1, y: mph.high }, { x: x2, y: mph.high }], color: "rgba(139,92,246,0.3)", width: 1, straight: true });
      extra.push({ points: [{ x: x1, y: mph.target }, { x: x2, y: mph.target }], color: "rgba(139,92,246,0.8)", width: 2, dash: [6, 3], straight: true, dots: true });
    }
    return cdc ? percentileChart(inYears(T.cdcLfaLMS[sex], 2), years, len, "Age (years)", "Length/height (cm)", extra)
      : percentileChart(growth.whoChartTable(T.lfaLMS[sex], T.lfaDaily[sex]), months, len, "Age (months)", "Length/height (cm)", extra);
  }
  if (kind === "hcfa" && head && months <= 60) {
    return cdc ? percentileChart(inYears(T.hcfaLMS[sex], 2), years, head, "Age (years)", "Head circumference (cm)")
      : percentileChart(growth.whoChartTable(T.hcfaLMS[sex], T.hcfaDaily[sex]), months, head, "Age (months)", "Head circumference (cm)");
  }
  return null;
}

/** BMI for age, 2–20 years, with the patient at their age in years. */
export function bmiChart(sex: Sex, ageMonths: number, bmi: number): ChartSpec {
  return percentileChart(inYears(bmiTables[sex], 1), Number((ageMonths / 12).toFixed(1)), bmi, "Age (years)", "BMI (kg/m²)");
}

/** Systolic and diastolic 50th / 90th / 95th for ages 1–17 at this height. */
export function bpChart(age: number, sex: Sex, heightCm: number, sys: number, dia: number): ChartSpec {
  const s = bpPredicted(sex, heightCm, "sys"), d = bpPredicted(sex, heightCm, "dia");
  const curve = (rows: number[][], i: number) => rows.map((p, a) => ({ x: a + 1, y: bpPrinted(p[i]) }));
  return {
    xLabel: "Age (years)", yLabel: "Blood pressure (mmHg)", xMin: 1, xMax: 17, xStep: 1, yMin: 30, legend: "point",
    tip: { series: (name, x, y) => `${name}: ${y} mmHg at age ${x}`, mark: (name, _x, y) => `${name}: ${y} mmHg` },
    series: [
      { points: curve(s, 94), color: "rgba(239,68,68,0.7)", width: 2, dash: [4, 4], legend: "SBP 95th" },
      { points: curve(s, 89), color: "rgba(249,115,22,0.6)", width: 1.5, dash: [3, 3], legend: "SBP 90th" },
      { points: curve(s, 49), color: "rgba(16,185,129,0.8)", width: 2, legend: "SBP 50th" },
      { points: curve(d, 94), color: "rgba(239,68,68,0.4)", width: 1.5, dash: [4, 4], legend: "DBP 95th" },
      { points: curve(d, 89), color: "rgba(249,115,22,0.3)", width: 1, dash: [3, 3], legend: "DBP 90th" },
      { points: curve(d, 49), color: "rgba(16,185,129,0.4)", width: 1.5, legend: "DBP 50th" },
    ],
    marks: [
      { x: age, y: sys, color: "#2563eb", ring: "#1d4ed8", ringWidth: 1, r: 8, legend: "Patient SBP" },
      { x: age, y: dia, color: "#7c3aed", ring: "#6d28d9", ringWidth: 1, r: 8, shape: "triangle", legend: "Patient DBP" },
    ],
  };
}

// The hours a bilirubin chart spans, as the website's: from birth when the
// reading is under 12 h, to at least 150 h and a day past the reading, at most
// 336 h (where the AAP 2022 curves end).
const biliRange = (hours: number) => ({ min: hours < 12 ? 0 : 12, max: Math.min(336, Math.max(150, Math.ceil((hours + 24) / 24) * 24)) });
const thresholdCurve = (table: Record<string, number>, range: { min: number; max: number }) =>
  sorted(table).filter(([x]) => x >= range.min && x <= range.max).map(([x, k]) => ({ x, y: table[k] }));
const biliPatient = (hours: number, tsb: number): Mark => ({ x: hours, y: tsb, color: "#2563eb", ring: "#1d4ed8", ringWidth: 1, r: 8, legend: "Patient" });
// The website's bilirubin tooltip, for both charts.
const biliTip: ChartSpec["tip"] = {
  series: (name, _x, y) => `${name}: ${y.toFixed(1)} mg/dL`,
  mark: (_name, x, y) => `Patient: ${y.toFixed(1)} mg/dL at ${x}h`,
};

/** AAP 2022: the phototherapy threshold (shaded beneath, as on the website)
 * and the exchange threshold, dashed. */
export function aapChart(photo: Record<string, number>, exchange: Record<string, number> | null, hours: number, tsb: number): ChartSpec {
  const range = biliRange(hours);
  const series: Series[] = [{ points: thresholdCurve(photo, range), color: "#ef4444", width: 2, fill: { to: "zero", color: "rgba(239,68,68,0.08)" }, legend: "Phototherapy threshold" }];
  if (exchange) series.push({ points: thresholdCurve(exchange, range), color: "#7f1d1d", width: 2, dash: [6, 3], legend: "Exchange transfusion" });
  return { series, marks: [biliPatient(hours, tsb)], xLabel: "Age (hours)", yLabel: "TSB (mg/dL)", xMin: range.min, xMax: range.max, yMin: 0, legend: "line", tip: biliTip };
}

/** Bhutani: the 95th, 75th and 40th percentile curves, shaded between them
 * (grey, as the website's chart comes out). */
export function bhutaniChart(hours: number, tsb: number): ChartSpec {
  const range = biliRange(hours);
  return {
    xLabel: "Age (hours)", yLabel: "TSB (mg/dL)", xMin: range.min, xMax: range.max, yMin: 0, legend: "line", tip: biliTip,
    series: [
      { points: thresholdCurve(bhutaniCurves.p95, range), color: "#ef4444", width: 2, legend: "95th (high risk)" },
      { points: thresholdCurve(bhutaniCurves.p75, range), color: "#f97316", width: 1.5, dash: [3, 3], fill: { to: 0, color: "rgba(0,0,0,0.1)" }, legend: "75th (high-intermediate)" },
      { points: thresholdCurve(bhutaniCurves.p40, range), color: "#f59e0b", width: 1.5, dash: [3, 3], fill: { to: 1, color: "rgba(0,0,0,0.1)" }, legend: "40th (low-intermediate)" },
    ],
    marks: [biliPatient(hours, tsb)],
  };
}
