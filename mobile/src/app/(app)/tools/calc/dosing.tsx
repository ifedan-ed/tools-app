// Weight-based dosing: a dose per kg, capped at the maximum, per day and as
// a volume, with the web's own arithmetic.
import { useState } from "react";
import { View } from "react-native";

import { CalcScreen, Choice, Field, Panel, Row, Verdict, calcStyles, num } from "@/components/calc";
import { dosing } from "@/lib/calcs";
import { colors } from "@/lib/theme";

const FREQUENCIES: [number, string][] = [[1, "Once daily"], [2, "BID"], [3, "TID"], [4, "QID"], [6, "Q4H"]];

export default function Dosing() {
  const [weight, setWeight] = useState("");
  const [perKg, setPerKg] = useState("");
  const [freq, setFreq] = useState(1);
  const [max, setMax] = useState("");
  const [conc, setConc] = useState("");
  const w = num(weight), d = num(perKg), m = num(max) || 0, c = num(conc) || 0;
  const r = w && d ? dosing.calculateWeightBasedDose(w, d, freq, m, c) : null;
  return (
    <CalcScreen title="Weight-based dosing">
      <Panel>
        <View style={calcStyles.fields}>
          <Field label="Weight" value={weight} onChange={setWeight} unit="kg" />
          <Field label="Dose" value={perKg} onChange={setPerKg} unit="mg/kg" />
        </View>
        <Choice label="Frequency" value={freq} options={FREQUENCIES} onChange={setFreq} />
        <View style={calcStyles.fields}>
          <Field label="Max single dose" value={max} onChange={setMax} unit="mg" placeholder="optional" />
          <Field label="Concentration" value={conc} onChange={setConc} unit="mg/mL" placeholder="optional" />
        </View>
      </Panel>
      {r && w && d ? (
        <Panel>
          <Verdict text={`${r.singleDose.toFixed(1)} mg per dose`} color="#6d28d9" bg="#ede9fe"
            sub={`${w} kg × ${d} mg/kg${r.capped ? ` (max ${m} mg)` : ""}`} />
          <Row k="Single dose" v={`${r.singleDose.toFixed(1)} mg`} sub={r.capped ? `Capped at max ${m} mg` : undefined} strong />
          <Row k="Daily total" v={`${r.dailyDose.toFixed(1)} mg/day`} sub={`${r.singleDose.toFixed(1)} mg × ${freq}/day`} />
          {c > 0 && r.volumeMl != null ? <Row k="Volume per dose" v={`${r.volumeMl.toFixed(1)} mL`} sub={`at ${c} mg/mL`} color={colors.primary} /> : null}
        </Panel>
      ) : null}
    </CalcScreen>
  );
}
