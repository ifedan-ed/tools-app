// Growth percentiles as the web's Growth Charts tab works them out, with the
// same shared functions (shared/calculators/growth.js): WHO to 2 years (by the
// day in the first 13 weeks) then CDC, WHO head circumference to 5 years, WHO
// weight-for-length under 2 and BMI for age from 2, Fenton for preterm
// babies, and mid-parental height with length/height.
import { useState } from "react";
import { Text, View } from "react-native";

import { CalcScreen, Choice, Field, Hint, Panel, Row, Source, Verdict, calcStyles, num } from "@/components/calc";
import { Chart } from "@/components/Chart";
import { age as ageFmt, bmiAssessment, fentonTables, growth, growthBand, growthTables as T, lmsResult, type Sex } from "@/lib/calcs";
import { growthChart } from "@/lib/charts";
import { colors } from "@/lib/theme";

type Kind = "wfa" | "lfa" | "hcfa" | "wfl" | "fenton";
const KINDS: [Kind, string][] = [["wfa", "Weight"], ["lfa", "Length/Height"], ["hcfa", "Head"], ["wfl", "Weight-for-length"], ["fenton", "Fenton (preterm)"]];
const SOURCES: Record<Kind, string> = {
  wfa: "WHO growth standards (0–2 y) / CDC 2000 (2–20 y)",
  lfa: "WHO growth standards (0–2 y) / CDC 2000 (2–20 y)",
  hcfa: "WHO head circumference-for-age (0–5 years)",
  wfl: "WHO weight-for-length (45–110 cm, 0–2 years); BMI for age (CDC) from 2 years",
  fenton: "Fenton 2013 preterm growth charts (22–50 weeks GA)",
};

type Mph = { target: string; detail: string };
type Result = { label: string; value: string; z: number; percentile: number; mph?: Mph } | { error: string } | null;

export default function Growth() {
  const [kind, setKind] = useState<Kind>("wfa");
  const [sex, setSex] = useState<Sex | null>(null);
  const [yr, setYr] = useState("");
  const [mo, setMo] = useState("");
  const [dy, setDy] = useState("");
  const [ga, setGa] = useState("");
  const [weight, setWeight] = useState("");
  const [length, setLength] = useState("");
  const [hc, setHc] = useState("");
  const [mother, setMother] = useState("");
  const [father, setFather] = useState("");

  const ageGiven = yr.trim() !== "" || mo.trim() !== "" || dy.trim() !== "";
  const months = (num(yr) || 0) * 12 + (num(mo) || 0) + (num(dy) || 0) / 30.4375;
  const usesAge = kind !== "fenton";
  const r = sex ? work() : null;

  function work(): Result {
    const s = sex as Sex;
    const w = num(weight), len = num(length), head = num(hc);
    const at = `${Math.round(months * 10) / 10} mo`;
    if (kind === "fenton") {
      const g = num(ga);
      if (!g || !w) return null;
      const grams = w * 1000;
      return { label: `Weight at ${g} weeks GA`, value: `${w} kg (${Math.round(grams)} g)`, ...lmsResult(fentonTables[s], g, grams) };
    }
    if (kind === "wfl") {
      if (!w || !len) return null;
      const use = growth.weightForLengthUse(months, ageGiven, len);
      if (use === "out-of-range") return { error: "Weight-for-length covers 45–110 cm" };
      if (use === "wfl") return { label: `Weight-for-length (${w} kg / ${len} cm, WHO)`, value: `${w} kg`, ...growth.weightForLength(T, s, len, w) };
      if (months > 240) return { error: "Age must be 2–20 years" };
      const b = bmiAssessment(s, Math.floor(months) / 12, w, len);
      return { label: `BMI-for-age (${b.ageMonths} mo, CDC)`, value: `BMI ${b.bmi.toFixed(1)} kg/m²`, z: b.z, percentile: b.percentile };
    }
    if (!ageGiven) return null;
    if (months < 0) return { error: "Age cannot be negative" };
    if (kind === "wfa") {
      if (!w) return null;
      const res = growth.growthForAge(T, "wfa", s, months, w);
      return { label: `Weight-for-age (${at}, ${res.source})`, value: `${w} kg`, ...res };
    }
    if (kind === "lfa") {
      if (!len) return null;
      const res = growth.growthForAge(T, "lfa", s, months, len);
      const mph = growth.calcMidParentalHeight(num(mother) || 0, num(father) || 0, s);
      let target: Mph | undefined;
      if (mph) {
        // The percentile the target makes as an adult (CDC at 18 years: 216 months, at its half-month point).
        const adult = growth.interpolateLMS(T.cdcLfaLMS[s], growth.cdcAgemos(216));
        const z = growth.calcZFromLMS(mph.target, adult.L, adult.M, adult.S);
        target = {
          target: `${mph.target.toFixed(1)} cm`,
          detail: `${(Math.round(growth.normalCDF(z) * 10000) / 100).toFixed(2)}th percentile · range ${mph.low.toFixed(1)}–${mph.high.toFixed(1)} cm`,
        };
      }
      return { label: `Length/height-for-age (${at}, ${res.source})`, value: `${len} cm`, ...res, mph: target };
    }
    if (!head) return null;
    if (months > 60) return { error: "Head circumference charts run 0–60 months" };
    return { label: `Head circumference (${at})`, value: `${head} cm`, ...growth.growthForAge(T, "hcfa", s, months, head) };
  }

  const band = r && !("error" in r) ? growthBand(r.percentile) : null;
  // The website's chart for the same entry: the curves, the bands and the child.
  const chart = band && sex ? growthChart(kind, sex, {
    months, ageGiven, ga: num(ga) || undefined, weight: num(weight) || undefined, length: num(length) || undefined, head: num(hc) || undefined,
    mph: kind === "lfa" ? growth.calcMidParentalHeight(num(mother) || 0, num(father) || 0, sex) : null,
  }) : null;

  return (
    <CalcScreen title="Growth">
      <Panel>
        <Choice value={kind} options={KINDS} onChange={setKind} />
        <Choice label="Sex" value={sex} options={[["male", "Male"], ["female", "Female"]]} onChange={setSex} />
        {usesAge ? (
          <View style={{ gap: 5 }}>
            <View style={calcStyles.fields}>
              <Field label="Age" a11y="Age in years" value={yr} onChange={setYr} unit="y" />
              <Field label=" " a11y="Age in months" value={mo} onChange={setMo} unit="mo" />
              <Field label=" " a11y="Age in days" value={dy} onChange={setDy} unit="d" keyboard="number-pad" />
            </View>
            {ageGiven && months >= 0 ? <Text style={{ color: colors.muted, fontSize: 13.5 }}>{ageFmt.formatParsedAge(months)}</Text> : null}
          </View>
        ) : null}
        {kind === "fenton" ? <Field label="Gestational age" value={ga} onChange={setGa} unit="weeks" /> : null}
        <View style={calcStyles.fields}>
          {kind !== "hcfa" ? <Field label="Weight" value={weight} onChange={setWeight} unit="kg" /> : null}
          {kind === "lfa" || kind === "wfl" ? <Field label={kind === "wfl" ? "Length" : "Length/height"} value={length} onChange={setLength} unit="cm" /> : null}
          {kind === "hcfa" ? <Field label="Head circumference" value={hc} onChange={setHc} unit="cm" /> : null}
        </View>
        {kind === "lfa" ? (
          <View style={calcStyles.fields}>
            <Field label="Mother's height" value={mother} onChange={setMother} unit="cm" />
            <Field label="Father's height" value={father} onChange={setFather} unit="cm" />
          </View>
        ) : null}
        {r && "error" in r ? <Hint text={r.error} /> : null}
      </Panel>
      {r && !("error" in r) && band ? (
        <Panel>
          <Verdict text={band.text} color={band.color} bg={band.bg} sub={`${r.label}: ${r.value}`} />
          <Row k="Percentile" v={`${band.pctl}th`} strong />
          <Row k="Z-score" v={r.z.toFixed(2)} />
          {r.mph ? <Row k="Mid-parental height" v={r.mph.target} sub={r.mph.detail} /> : null}
          <Source text={SOURCES[kind]} />
        </Panel>
      ) : null}
      {chart && r && !("error" in r) ? (
        <Panel>
          <Chart spec={chart} label={`${r.label}: ${r.value}, at the ${band?.pctl}th percentile, on the growth chart`} />
        </Panel>
      ) : null}
    </CalcScreen>
  );
}
