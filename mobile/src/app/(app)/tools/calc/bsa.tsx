// Body surface area (Mosteller), the web's formula.
import { useState } from "react";
import { View } from "react-native";

import { CalcScreen, Field, Panel, Source, Verdict, calcStyles, num } from "@/components/calc";
import { dosing } from "@/lib/calcs";

export default function BodySurfaceArea() {
  const [weight, setWeight] = useState("");
  const [height, setHeight] = useState("");
  const w = num(weight), h = num(height);
  const bsa = w && h ? dosing.calculateBsa(w, h) : null;
  return (
    <CalcScreen title="Body surface area">
      <Panel>
        <View style={calcStyles.fields}>
          <Field label="Weight" value={weight} onChange={setWeight} unit="kg" />
          <Field label="Height" value={height} onChange={setHeight} unit="cm" />
        </View>
      </Panel>
      {bsa != null && w && h ? (
        <Panel>
          <Verdict text={`BSA ${bsa.toFixed(3)} m²`} sub={`${w} kg, ${h} cm`} color="#0369a1" bg="#e0f2fe" />
          <Source text="Mosteller: √(height × weight / 3600)" />
        </Panel>
      ) : null}
    </CalcScreen>
  );
}
