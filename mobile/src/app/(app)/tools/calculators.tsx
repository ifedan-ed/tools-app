// Quick bedside numbers from age and weight, with the web's own formulas
// (src/shared/calc-math.js). With no weight entered, the weight is estimated
// from age and every dose says so.
import { useState, type ReactNode } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { KeyboardScroll } from "@/components/KeyboardRoom";
import { ReadingText } from "@/components/ReadingText";
import { Chip } from "@/components/ui";
import { calc } from "@/lib/calc";
import { colors, gutter, page } from "@/lib/theme";

function num(s: string): number | null {
  const v = parseFloat(s.replace(",", "."));
  return Number.isFinite(v) && v >= 0 ? v : null;
}

function Field({ label, value, onChange, unit, placeholder }: { label: string; value: string; onChange: (s: string) => void; unit: string; placeholder?: string }) {
  return (
    <View style={{ flex: 1, gap: 5 }}>
      <Text style={st.label}>{label}</Text>
      <View style={st.field}>
        <TextInput style={st.input} value={value} onChangeText={onChange} keyboardType="decimal-pad" placeholder={placeholder} placeholderTextColor={colors.subtle} accessibilityLabel={label} />
        <Text style={st.unit}>{unit}</Text>
      </View>
    </View>
  );
}

function Card({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <View style={st.card}>
      <Text style={st.cardTitle}>{title}</Text>
      {children}
      {note ? <ReadingText selectable style={st.note}>{note}</ReadingText> : null}
    </View>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <View style={st.row}>
      <Text style={st.k}>{k}</Text>
      <ReadingText selectable style={[st.v, strong && { color: colors.primary, fontSize: 17 }]}>{v}</ReadingText>
    </View>
  );
}

function Score({ title, items, values, onChange, result, bands }: {
  title: string; items: { label: string; options: [number, string][] }[]; values: number[]; onChange: (i: number, v: number) => void;
  result: { total: number; severity: string }; bands: string;
}) {
  return (
    <Card title={title} note={bands}>
      {items.map((it, i) => (
        <View key={it.label} style={{ gap: 6, marginBottom: 6 }}>
          <Text style={st.k}>{it.label}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {it.options.map(([v, label]) => <Chip key={label} label={`${label} · ${v}`} on={values[i] === v} onPress={() => onChange(i, v)} />)}
          </View>
        </View>
      ))}
      <Row k="Score" v={`${result.total} — ${result.severity}`} strong />
    </Card>
  );
}

const PRAM = [
  { label: "O₂ saturation", options: [[0, "≥95%"], [1, "92–94%"], [2, "<92%"]] as [number, string][] },
  { label: "Suprasternal retractions", options: [[0, "Absent"], [2, "Present"]] as [number, string][] },
  { label: "Scalene contraction", options: [[0, "Absent"], [2, "Present"]] as [number, string][] },
  { label: "Air entry", options: [[0, "Normal"], [1, "Decreased at bases"], [2, "Widespread decrease"], [3, "Absent/minimal"]] as [number, string][] },
  { label: "Wheezing", options: [[0, "Absent"], [1, "Expiratory only"], [2, "Insp & exp"], [3, "Audible / silent chest"]] as [number, string][] },
];

const WESTLEY = [
  { label: "Level of consciousness", options: [[0, "Normal"], [5, "Disoriented"]] as [number, string][] },
  { label: "Cyanosis", options: [[0, "None"], [4, "With agitation"], [5, "At rest"]] as [number, string][] },
  { label: "Stridor", options: [[0, "None"], [1, "With agitation"], [2, "At rest"]] as [number, string][] },
  { label: "Air entry", options: [[0, "Normal"], [1, "Decreased"], [2, "Markedly decreased"]] as [number, string][] },
  { label: "Retractions", options: [[0, "None"], [1, "Mild"], [2, "Moderate"], [3, "Severe"]] as [number, string][] },
];

export default function Calculators() {
  const [years, setYears] = useState("");
  const [months, setMonths] = useState("");
  const [weight, setWeight] = useState("");
  const [tbsa, setTbsa] = useState("");
  const [pram, setPram] = useState([0, 0, 0, 0, 0]);
  const [westley, setWestley] = useState([0, 0, 0, 0, 0]);

  const y = num(years);
  const m = num(months);
  const ageMonths = y == null && m == null ? null : (y || 0) * 12 + (m || 0);
  const ageYears = ageMonths == null ? null : ageMonths / 12;
  const entered = num(weight);
  const estimate = ageMonths != null ? calc.estimateWeightFromAgeMonths(ageMonths) : null;
  const wt = entered && entered > 0 ? entered : estimate?.weight ?? null;
  const estimated = !(entered && entered > 0) && wt != null;
  const wtNote = estimated ? `Estimated weight: ${wt} kg` : undefined;

  const fluids = wt ? calc.maintenance421(wt) : null;
  const ett = ageYears != null ? calc.ettSize(ageYears) : null;
  const ket = wt ? calc.rsiKetamine(wt) : null;
  const roc = wt ? calc.rsiRocuronium(wt) : null;
  const sux = wt ? calc.rsiSuccinylcholine(wt) : null;
  const epiIM = wt ? calc.epiAnaphylaxisIM(wt) : null;
  const epiIV = wt ? calc.epiArrestIV(wt) : null;
  const nrp = wt && ageMonths != null && ageMonths < 1 ? calc.nrpEpiIV(wt) : null;
  const sbp = ageYears != null ? calc.minSBP(ageYears) : null;
  const burn = wt && num(tbsa) ? calc.parkland(wt, num(tbsa) as number) : null;

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Quick calculators" />
      <KeyboardScroll contentContainerStyle={{ ...page, padding: gutter, gap: 12, paddingBottom: 40 }}>
        <View style={st.inputs}>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Field label="Age" value={years} onChange={setYears} unit="years" placeholder="0" />
            <Field label=" " value={months} onChange={setMonths} unit="months" placeholder="0" />
          </View>
          <Field label="Weight" value={weight} onChange={setWeight} unit="kg" placeholder={estimate ? `≈ ${estimate.weight} (estimate)` : "measured"} />
        </View>

        {estimate ? (
          <Card title="Weight from age">
            <Row k={estimate.formulaLabel} v={`${estimate.weight} kg`} strong />
            {estimate.all.apls != null ? <Row k="APLS" v={`${estimate.all.apls} kg`} /> : null}
            <Row k="Best Guess" v={`${estimate.all.bestGuess} kg`} />
          </Card>
        ) : null}


        {fluids ? (
          <Card title="Maintenance fluids (4-2-1)" note={wtNote}>
            <Row k="Rate" v={`${fluids} mL/h`} strong />
            <Row k="Per day" v={`${fluids * 24} mL`} />
          </Card>
        ) : null}

        {ett || ket ? (
          <Card title="Airway" note={estimated ? wtNote : undefined}>
            {ett ? <Row k="ETT uncuffed" v={`${ett.uncuffedMm} mm, ${ett.depthUncuffedCm} cm at the lip`} strong /> : null}
            {ett ? <Row k="ETT cuffed" v={`${ett.cuffedMm} mm, ${ett.depthCuffedCm} cm at the lip`} strong /> : null}
            {ket ? <Row k="Ketamine (1.5 mg/kg)" v={`${ket.lowMg} mg`} /> : null}
            {roc ? <Row k="Rocuronium (1.2 mg/kg)" v={`${roc.mg} mg`} /> : null}
            {sux ? <Row k={`Succinylcholine (${sux.perKg} mg/kg)`} v={`${sux.mg} mg`} /> : null}
          </Card>
        ) : null}

        {epiIM && epiIV ? (
          <Card title="Epinephrine" note={wtNote}>
            <Row k="Anaphylaxis IM · 1 mg/mL" v={`${epiIM.doseMg} mg = ${epiIM.volumeMl_1in1000} mL`} strong />
            <Row k="Arrest IV/IO · 0.1 mg/mL" v={`${epiIV.doseMg} mg = ${epiIV.volumeMl_1in10000} mL`} strong />
            {nrp ? <Row k="Newborn IV · 0.1 mg/mL" v={`${nrp.lowMg}–${nrp.highMg} mg = ${nrp.lowMl}–${nrp.highMl} mL`} /> : null}
          </Card>
        ) : null}

        {sbp != null ? (
          <Card title="Lowest acceptable systolic BP">
            <Row k="Hypotension below" v={`${sbp} mmHg`} strong />
          </Card>
        ) : null}

        <Card title="Burns — Parkland" note={wtNote}>
          <Field label="Burned area" value={tbsa} onChange={setTbsa} unit="% TBSA" />
          {burn ? (
            <>
              <Row k="Total in 24 h" v={`${burn.totalMl} mL`} strong />
              <Row k="First 8 h" v={`${burn.first8Ml} mL · ${burn.rateFirst8} mL/h`} />
              <Row k="Next 16 h" v={`${burn.next16Ml} mL · ${burn.rateNext16} mL/h`} />
            </>
          ) : null}
        </Card>

        <Score title="PRAM (asthma)" items={PRAM} values={pram} onChange={(i, v) => setPram((p) => p.map((x, j) => (j === i ? v : x)))}
          result={calc.pramScore(...pram)} bands="Mild 0–3 · Moderate 4–7 · Severe 8–12" />
        <Score title="Westley (croup)" items={WESTLEY} values={westley} onChange={(i, v) => setWestley((p) => p.map((x, j) => (j === i ? v : x)))}
          result={calc.westleyScore(...westley)} bands="Mild ≤2 · Moderate 3–5 · Severe 6–11 · Impending failure ≥12" />
      </KeyboardScroll>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  inputs: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 12 },
  label: { color: colors.text, fontWeight: "800", fontSize: 14 },
  field: { flexDirection: "row", alignItems: "center", borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.bg, paddingHorizontal: 12 },
  input: { flex: 1, minWidth: 0, height: 46, fontSize: 17, color: colors.text },
  unit: { color: colors.muted, fontWeight: "700" },
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 8 },
  cardTitle: { color: colors.text, fontSize: 16.5, fontWeight: "800" },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 },
  k: { color: colors.muted, fontSize: 14.5, flexShrink: 1 },
  v: { color: colors.text, fontSize: 15.5, fontWeight: "700", textAlign: "right", flexShrink: 1, fontVariant: ["tabular-nums"] },
  note: { color: colors.subtle, fontSize: 12.5, lineHeight: 17 },
});
