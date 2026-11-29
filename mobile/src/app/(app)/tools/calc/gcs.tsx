// Glasgow Coma Scale, child/adult or the infant scale, with the web's bands.
import { useState } from "react";

import { CalcScreen, Choice, Panel, Row, Source, Verdict } from "@/components/calc";
import { Segmented } from "@/components/ui";
import { gcs } from "@/lib/calcs";

type Scale = { eye: [number, string][]; verbal: [number, string][]; motor: [number, string][] };

// The web's options, word for word.
const SCALES: Record<"child" | "infant", Scale> = {
  child: {
    eye: [[4, "Spontaneous"], [3, "To speech"], [2, "To pain"], [1, "None"]],
    verbal: [[5, "Oriented"], [4, "Confused"], [3, "Inappropriate words"], [2, "Incomprehensible sounds"], [1, "None"]],
    motor: [[6, "Obeys commands"], [5, "Localizes pain"], [4, "Withdraws to pain"], [3, "Abnormal flexion (decorticate)"], [2, "Abnormal extension (decerebrate)"], [1, "None (flaccid)"]],
  },
  infant: {
    eye: [[4, "Spontaneous"], [3, "To speech/sound"], [2, "To painful stimuli"], [1, "None"]],
    verbal: [[5, "Coos/babbles"], [4, "Irritable cry"], [3, "Cries to pain"], [2, "Moans to pain"], [1, "None"]],
    motor: [[6, "Normal spontaneous movement"], [5, "Withdraws to touch"], [4, "Withdraws to pain"], [3, "Abnormal flexion (decorticate)"], [2, "Abnormal extension (decerebrate)"], [1, "None (flaccid)"]],
  },
};

const withScore = (opts: [number, string][]): [number, string][] => opts.map(([v, t]) => [v, `${v} — ${t}`]);

export default function Gcs() {
  const [scale, setScale] = useState<"child" | "infant">("child");
  const [eye, setEye] = useState(4);
  const [verbal, setVerbal] = useState(5);
  const [motor, setMotor] = useState(6);
  const r = gcs.calculateGcs(eye, verbal, motor);
  const s = SCALES[scale];
  return (
    <CalcScreen title="Glasgow Coma Scale">
      <Segmented value={scale} options={[["child", "Child / Adult"], ["infant", "Infant"]]} onChange={setScale} />
      <Panel>
        <Verdict text={`GCS ${r.total}/15`} sub={r.severity} color={r.color} bg={r.bg} />
        <Row k="Eye · Verbal · Motor" v={`E${eye} V${verbal} M${motor}`} />
        <Source text="Mild 13–15 · Moderate 9–12 · Severe 3–8" />
      </Panel>
      <Panel title="Eye opening"><Choice value={eye} options={withScore(s.eye)} onChange={setEye} /></Panel>
      <Panel title="Verbal response"><Choice value={verbal} options={withScore(s.verbal)} onChange={setVerbal} /></Panel>
      <Panel title="Motor response"><Choice value={motor} options={withScore(s.motor)} onChange={setMotor} /></Panel>
    </CalcScreen>
  );
}
