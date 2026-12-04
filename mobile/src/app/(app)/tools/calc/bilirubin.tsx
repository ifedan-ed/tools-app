// Neonatal bilirubin: AAP 2022 phototherapy and exchange thresholds, and the
// Bhutani risk zones, from the web's own tables.
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { CalcScreen, Choice, Field, Hint, Panel, Row, Source, Verdict, calcStyles, num } from "@/components/calc";
import { Icon } from "@/components/Icon";
import { ReadingText } from "@/components/ReadingText";
import { Segmented, tap } from "@/components/ui";
import { Chart } from "@/components/Chart";
import { aapBilirubin, bhutaniZone } from "@/lib/calcs";
import { aapChart, bhutaniChart } from "@/lib/charts";
import { colors } from "@/lib/theme";

// The web's list (AAP 2022, Box 2): any one counts.
const RISK_FACTORS = [
  "Isoimmune hemolytic disease (positive DAT — ABO or Rh incompatibility)",
  "G6PD deficiency",
  "Other hemolytic disease (congenital or acquired)",
  "Sepsis",
  "Albumin < 3.0 g/dL",
  "Significant clinical instability in the previous 24 hours",
];

export default function Bilirubin() {
  const [tab, setTab] = useState<"aap" | "bhutani">("aap");
  return (
    <CalcScreen title="Bilirubin">
      <Segmented value={tab} options={[["aap", "AAP 2022"], ["bhutani", "Bhutani"]]} onChange={setTab} />
      {tab === "aap" ? <Aap /> : <Bhutani />}
    </CalcScreen>
  );
}

function Aap() {
  const [ga, setGa] = useState<number | null>(null);
  const [hours, setHours] = useState("");
  const [tsb, setTsb] = useState("");
  const [risk, setRisk] = useState<"none" | "medium">("none");
  const [showRisks, setShowRisks] = useState(false);
  const h = num(hours), b = num(tsb);
  const r = ga && h != null && b != null ? aapBilirubin(ga, h, b, risk) : null;
  const cl = !r ? null
    : r.aboveExchange ? { text: "Above exchange transfusion threshold", color: "#7f1d1d", bg: "#fecaca" }
    : r.abovePhototherapy ? { text: "Above phototherapy threshold", color: "#ef4444", bg: "#fee2e2" }
    : { text: "Below phototherapy threshold", color: "#10b981", bg: "#d1fae5" };
  return (
    <>
      <Panel>
        <Choice label="Gestational age (completed weeks)" value={ga}
          options={[[35, "35"], [36, "36"], [37, "37"], [38, "38"], [39, "39"], [40, "40+"]]} onChange={setGa} />
        <View style={calcStyles.fields}>
          <Field label="Age" value={hours} onChange={setHours} unit="hours" keyboard="number-pad" />
          <Field label="Total serum bilirubin" value={tsb} onChange={setTsb} unit="mg/dL" />
        </View>
        <Choice label="Neurotoxicity risk factors" value={risk} options={[["none", "Absent"], ["medium", "Present"]]} onChange={setRisk} />
        <Pressable onPress={() => { tap(); setShowRisks((v) => !v); }} style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36 }}
          accessibilityRole="button" accessibilityState={{ expanded: showRisks }}>
          <Icon name={showRisks ? "down" : "right"} size={16} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: "700", fontSize: 14 }}>Risk factors</Text>
        </Pressable>
        {showRisks ? <View style={{ gap: 4 }}>{RISK_FACTORS.map((f) => <ReadingText key={f} selectable style={{ color: colors.text, fontSize: 14, lineHeight: 19 }}>•  {f}</ReadingText>)}</View> : null}
      </Panel>
      {ga && h != null && b != null && !r ? <Hint text="The AAP 2022 thresholds cover 0 to 336 hours of age." /> : null}
      {r && cl && b != null && h != null ? (
        <Panel>
          <Verdict text={cl.text} color={cl.color} bg={cl.bg} sub={`TSB ${b} mg/dL at ${h} hours of life`} />
          <Row k="Phototherapy threshold" v={`${r.phototherapyThreshold.toFixed(1)} mg/dL`} strong />
          <Row k="Margin" v={`${b >= r.phototherapyThreshold ? "+" : ""}${(b - r.phototherapyThreshold).toFixed(1)} mg/dL`}
            sub={r.abovePhototherapy ? "above phototherapy" : "below phototherapy"} color={cl.color} />
          {r.exchangeThreshold ? <Row k="Exchange threshold" v={`${r.exchangeThreshold.toFixed(1)} mg/dL`} sub={r.aboveExchange ? "Exceeded" : undefined} color="#7f1d1d" /> : null}
          <Source text={`GA ${ga === 40 ? "40+" : ga} weeks, ${risk === "medium" ? "with" : "without"} neurotoxicity risk factors · AAP 2022`} />
        </Panel>
      ) : null}
      {r && b != null && h != null ? (
        <Panel>
          <Chart spec={aapChart(r.phototherapyTable, r.exchangeTable, h, b)} label={`TSB ${b} mg/dL at ${h} hours against the AAP 2022 thresholds`} />
        </Panel>
      ) : null}
    </>
  );
}

function Bhutani() {
  const [hours, setHours] = useState("");
  const [tsb, setTsb] = useState("");
  const h = num(hours), b = num(tsb);
  const r = h != null && b != null ? bhutaniZone(h, b) : null;
  return (
    <>
      <Panel>
        <View style={calcStyles.fields}>
          <Field label="Age" value={hours} onChange={setHours} unit="hours" keyboard="number-pad" placeholder="12–144" />
          <Field label="Total serum bilirubin" value={tsb} onChange={setTsb} unit="mg/dL" />
        </View>
      </Panel>
      {h != null && b != null && !r ? <Hint text="The Bhutani nomogram covers 12 to 144 hours of age." /> : null}
      {r && b != null && h != null ? (
        <Panel>
          <Verdict text={r.zone} color={r.color} bg={r.bg} sub={`TSB ${b} mg/dL at ${h} hours of life`} />
          <Row k="95th percentile · high risk" v={r.p95.toFixed(1)} color="#ef4444" />
          <Row k="75th percentile · high-intermediate" v={r.p75.toFixed(1)} color="#f97316" />
          <Row k="40th percentile · low-intermediate" v={r.p40.toFixed(1)} color="#f59e0b" />
          <Source text="Bhutani 1999 nomogram · ≥ 36 weeks and ≥ 2000 g, or ≥ 35 weeks and ≥ 2500 g" />
        </Panel>
      ) : null}
      {r && b != null && h != null ? (
        <Panel>
          <Chart spec={bhutaniChart(h, b)} label={`TSB ${b} mg/dL at ${h} hours on the Bhutani nomogram`} />
        </Panel>
      ) : null}
    </>
  );
}
