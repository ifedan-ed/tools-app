// Blood pressure percentile for age, sex and height, with the AAP 2017
// class: the web's own calculation (BCM/Rosner quantile regression).
import { useState } from "react";
import { View } from "react-native";

import { CalcScreen, Choice, Field, Hint, Panel, Row, Source, Verdict, calcStyles, num } from "@/components/calc";
import { Chart } from "@/components/Chart";
import { BP_LABELS, bpAssessment, bpPrinted, type Sex } from "@/lib/calcs";
import { bpChart } from "@/lib/charts";
import { ordinal } from "@/lib/format";

export default function BloodPressure() {
  const [age, setAge] = useState("");
  const [sex, setSex] = useState<Sex | null>(null);
  const [height, setHeight] = useState("");
  const [sys, setSys] = useState("");
  const [dia, setDia] = useState("");

  const a = num(age), h = num(height), s = num(sys), d = num(dia);
  const complete = a && sex && h && s && d;
  const inRange = a != null && a >= 1 && a <= 17;
  const r = complete && inRange ? bpAssessment(a, sex, h, s, d) : null;
  const cl = r ? BP_LABELS[r.classification.classification] : null;
  const p = (arr: number[], i: number) => bpPrinted(arr[i]);

  return (
    <CalcScreen title="Blood pressure percentile">
      <Panel>
        <View style={calcStyles.fields}>
          <Field label="Age" value={age} onChange={setAge} unit="years" />
          <Field label="Height" value={height} onChange={setHeight} unit="cm" />
        </View>
        <Choice label="Sex" value={sex} options={[["male", "Male"], ["female", "Female"]]} onChange={setSex} />
        <View style={calcStyles.fields}>
          <Field label="Systolic" value={sys} onChange={setSys} unit="mmHg" keyboard="number-pad" />
          <Field label="Diastolic" value={dia} onChange={setDia} unit="mmHg" keyboard="number-pad" />
        </View>
        {a != null && !inRange ? <Hint text="Age must be 1–17 years" /> : null}
      </Panel>
      {r && cl ? (
        <Panel>
          <Verdict text={cl.text} color={cl.color} bg={cl.bg} sub={`${s}/${d} mmHg — ${a} year old ${sex}, ${h} cm`} />
          <Row k="Systolic" v={`${ordinal(r.systolic.percentile)} %ile`} sub={BP_LABELS[r.classification.sysClass].text} color={BP_LABELS[r.classification.sysClass].color} />
          <Row k="Diastolic" v={`${ordinal(r.diastolic.percentile)} %ile`} sub={BP_LABELS[r.classification.diaClass].text} color={BP_LABELS[r.classification.diaClass].color} />
          <Row k="Height" v={`${ordinal(Math.round(r.height.percentile))} %ile`} sub={`Z = ${r.height.z.toFixed(2)}`} />
          <Row k="50th percentile" v={`${p(r.systolic.predicted, 49)}/${p(r.diastolic.predicted, 49)}`}
            sub={`90th: ${p(r.systolic.predicted, 89)}/${p(r.diastolic.predicted, 89)} · 95th: ${p(r.systolic.predicted, 94)}/${p(r.diastolic.predicted, 94)}`} />
          <Source text="BCM/Rosner percentiles for height · AAP 2017" />
        </Panel>
      ) : null}
      {r && cl && a != null && sex && h && s && d ? (
        <Panel>
          <Chart spec={bpChart(a, sex, h, s, d)} label={`${s}/${d} mmHg against the 50th, 90th and 95th percentiles for ages 1 to 17 at ${h} cm`} />
        </Panel>
      ) : null}
    </CalcScreen>
  );
}
