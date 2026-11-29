// BMI percentile for ages 2–20 (CDC), with the web's weight classes.
import { useState } from "react";
import { View } from "react-native";

import { CalcScreen, Choice, Field, Hint, Panel, Row, Verdict, calcStyles, num } from "@/components/calc";
import { Chart } from "@/components/Chart";
import { bmiAssessment, type Sex } from "@/lib/calcs";
import { bmiChart } from "@/lib/charts";
import { ordinal } from "@/lib/format";

export default function BmiPercentile() {
  const [years, setYears] = useState("");
  const [months, setMonths] = useState("");
  const [sex, setSex] = useState<Sex | null>(null);
  const [weight, setWeight] = useState("");
  const [height, setHeight] = useState("");

  const age = (num(years) || 0) + (num(months) || 0) / 12;
  const w = num(weight), h = num(height);
  const complete = age > 0 && sex && w && h;
  const inRange = age >= 2 && age <= 20;
  const r = complete && inRange ? bmiAssessment(sex, age, w, h) : null;
  const cl = r?.classification;

  return (
    <CalcScreen title="BMI percentile">
      <Panel>
        <View style={calcStyles.fields}>
          <Field label="Age" a11y="Age in years" value={years} onChange={setYears} unit="years" />
          <Field label=" " a11y="Age in months" value={months} onChange={setMonths} unit="months" keyboard="number-pad" />
        </View>
        <Choice label="Sex" value={sex} options={[["male", "Male"], ["female", "Female"]]} onChange={setSex} />
        <View style={calcStyles.fields}>
          <Field label="Weight" value={weight} onChange={setWeight} unit="kg" />
          <Field label="Height" value={height} onChange={setHeight} unit="cm" />
        </View>
        {age > 0 && !inRange ? <Hint text="Age must be 2–20 years" /> : null}
      </Panel>
      {r && cl ? (
        <Panel>
          <Verdict text={cl.text} color={cl.color} bg={cl.bg}
            sub={`BMI ${r.bmi.toFixed(1)} kg/m² — ${ordinal(r.percentile)} percentile${r.percentile >= 95 ? ` (${cl.pctOf95.toFixed(0)}% of 95th)` : ""}`} />
          <Row k="BMI" v={`${r.bmi.toFixed(1)} kg/m²`} strong />
          <Row k="Percentile" v={ordinal(r.percentile)} />
          <Row k="Z-score" v={r.z.toFixed(2)} />
          {r.percentile >= 85 ? <Row k="% of 95th" v={`${cl.pctOf95.toFixed(0)}%`} sub={`95th = ${cl.bmi95.toFixed(1)} kg/m²`} /> : null}
        </Panel>
      ) : null}
      {r && cl && sex ? (
        <Panel>
          <Chart spec={bmiChart(sex, r.ageMonths, r.bmi)} label={`BMI ${r.bmi.toFixed(1)} at the ${ordinal(r.percentile)} percentile on the BMI-for-age chart`} />
        </Panel>
      ) : null}
    </CalcScreen>
  );
}
