// The web's own calculator math (public/js/calc-math.js), copied unchanged
// into src/shared so the numbers are the same everywhere; a Ped AI test checks
// the copy still matches. Only the typing lives here.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const M = require("../shared/calc-math.js");

export const calc = M as {
  estimateWeightFromAgeMonths(months: number): { weight: number; formulaLabel: string; all: { apls: number | null; bestGuess: number } } | null;
  parkland(weightKg: number, tbsaPct: number): { totalMl: number; first8Ml: number; next16Ml: number; rateFirst8: number; rateNext16: number } | null;
  maintenance421(weightKg: number): number | null;
  pramScore(...items: number[]): { total: number; severity: string };
  westleyScore(...items: number[]): { total: number; severity: string };
  epiAnaphylaxisIM(weightKg: number): { doseMg: number; volumeMl_1in1000: number } | null;
  epiArrestIV(weightKg: number): { doseMg: number; volumeMl_1in10000: number } | null;
  nrpEpiIV(weightKg: number): { lowMg: number; highMg: number; lowMl: number; highMl: number } | null;
  rsiKetamine(weightKg: number): { lowMg: number } | null;
  rsiRocuronium(weightKg: number): { mg: number } | null;
  rsiSuccinylcholine(weightKg: number): { mg: number; perKg: number } | null;
  minSBP(years: number): number | null;
  ettSize(ageYears: number): { uncuffedMm: number; cuffedMm: number; depthUncuffedCm: number; depthCuffedCm: number } | null;
};
