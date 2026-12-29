// Asthma assessment (GINA 2026): a form of tap targets and a result that
// follows every tap, with the website's own rules (src/lib/asthma.ts →
// src/shared/calculators/asthma.js). A control review or an acute
// exacerbation. Nothing is stored or sent: the answers live in this screen.
// The result's words can be selected in part (ReadingText); the questions
// and choices can't, and Copy takes the whole summary.
import { useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import * as Sharing from "expo-sharing";

import { Header } from "@/components/Header";
import { Icon, type IconName } from "@/components/Icon";
import { ReadingText } from "@/components/ReadingText";
import { Segmented, tap, useToast } from "@/components/ui";
import { asthma, emptyInput, summaryAsHtml, type AsthmaInput, type BandId, type Tone } from "@/lib/asthma";
import { shareText } from "@/lib/chatExport";
import { canPrintPdf, pdfFromHtml } from "@/lib/print";
import { colors, gutter, page } from "@/lib/theme";

type Mode = "review" | "acute";

const TONES: Record<Tone, { fg: string; bg: string; bd: string }> = {
  good: { fg: "#047857", bg: "#ecfdf5", bd: "#a7f3d0" },
  warn: { fg: "#b45309", bg: "#fffbeb", bd: "#fcd34d" },
  bad: { fg: "#b91c1c", bg: "#fef2f2", bd: "#fecaca" },
  critical: { fg: "#ffffff", bg: "#991b1b", bd: "#7f1d1d" },
  none: { fg: colors.text, bg: colors.card, bd: colors.border },
};
const BAND_ICONS: Record<BandId, IconName> = { u5: "baby", "6-11": "user", "12+": "user" };

function Section({ n, title, sub, children }: { n: number; title: string; sub?: string; children: ReactNode }) {
  return (
    <View style={st.section}>
      <View style={st.sectionHead}>
        <View style={st.num}><Text style={st.numText}>{n}</Text></View>
        <View style={{ flex: 1 }}>
          <Text style={st.h2} accessibilityRole="header">{title}</Text>
          {sub ? <Text style={st.sub}>{sub}</Text> : null}
        </View>
      </View>
      {children}
    </View>
  );
}

/** Two answers; `goodFirst` when the first is the reassuring one (Correct, Good). */
function YesNo({ label, note, value, onChange, labels = ["Yes", "No"], goodFirst, out }: {
  label: string; note?: string; value: boolean | null | undefined; onChange: (v: boolean | null) => void; labels?: [string, string]; goodFirst?: boolean; out?: string;
}) {
  const tones: Tone[] = goodFirst ? ["good", "warn"] : ["warn", "good"];
  return (
    <View style={st.q}>
      <View style={{ flex: 1 }}>
        <Text style={[st.qText, out ? { color: colors.subtle } : null]}>{label}</Text>
        {note ? <Text style={st.qNote}>{note}</Text> : null}
        {out ? <Text style={[st.qNote, { color: colors.primaryDark }]}>{out}</Text> : null}
      </View>
      {out ? null : (
        <View style={st.yn}>
          {[true, false].map((v, i) => {
            const on = value === v;
            const t = TONES[tones[i]];
            return (
              <Pressable key={String(v)} onPress={() => { tap(); onChange(on ? null : v); }} accessibilityRole="button"
                accessibilityLabel={`${label} ${labels[i]}`} accessibilityState={{ selected: on }}
                style={[st.ynBtn, on && { backgroundColor: t.bg, borderColor: t.fg }]}>
                <Text style={[st.ynText, on && { color: t.fg }]}>{labels[i]}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

function Check({ text, on, onPress }: { text: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={[st.check, on && st.checkOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={text}>
      <View style={[st.box, on && st.boxOn]}>{on ? <Icon name="check" size={14} color="#fff" /> : null}</View>
      <Text style={[st.checkText, on && { color: colors.navy }]}>{text}</Text>
    </Pressable>
  );
}

function Radio({ text, on, onPress, tone }: { text: string; on: boolean; onPress: () => void; tone?: Tone }) {
  const t = on && tone ? TONES[tone === "critical" ? "bad" : tone] : null;
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={[st.radio, on && st.radioOn, t && { borderColor: t.fg, backgroundColor: t.bg }]}
      accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={text}>
      <View style={[st.dot, on && { borderWidth: 6, borderColor: t ? t.fg : colors.primary }]} />
      <Text style={[st.radioText, on && { color: colors.navy, fontWeight: "700" }]}>{text}</Text>
    </Pressable>
  );
}

function Sub({ text }: { text: string }) {
  return <Text style={st.subhead}>{text}</Text>;
}

function Bullets({ items, color }: { items: string[]; color?: string }) {
  return (
    <View style={{ gap: 5 }}>
      {items.map((i) => (
        <View key={i} style={{ flexDirection: "row", gap: 8 }}>
          <Text style={[st.body, { color: color || colors.subtle }]}>•</Text>
          <ReadingText selectable style={[st.body, { flex: 1 }, color ? { color } : null]}>{i}</ReadingText>
        </View>
      ))}
    </View>
  );
}

function Block({ k, icon, children }: { k: string; icon?: IconName; children: ReactNode }) {
  return (
    <View style={st.block}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {icon ? <Icon name={icon} size={15} color={colors.muted} /> : null}
        <Text style={st.k}>{k}</Text>
      </View>
      {children}
    </View>
  );
}

function Cite({ text }: { text: string }) {
  return <ReadingText selectable style={st.cite}>{text}</ReadingText>;
}

function Tile({ k, title, sub, tone, children }: { k: string; title: string; sub?: string; tone: Tone; children?: ReactNode }) {
  const t = TONES[tone];
  return (
    <View style={[st.tile, { backgroundColor: t.bg, borderColor: t.bd }]} accessibilityRole="summary">
      <Text style={[st.k, tone === "critical" && { color: "#fff" }]}>{k}</Text>
      <ReadingText selectable style={[st.tileTitle, { color: tone === "none" ? colors.text : t.fg }]}>{title}</ReadingText>
      {sub ? <ReadingText selectable style={[st.tileSub, tone === "critical" && { color: "#fff" }]}>{sub}</ReadingText> : null}
      {children}
    </View>
  );
}

export default function Asthma() {
  const toast = useToast();
  const scroll = useRef<ScrollView>(null);
  const resultY = useRef(0);
  const [mode, setMode] = useState<Mode>("review");
  const [input, setInput] = useState<AsthmaInput>(emptyInput());
  const [findings, setFindings] = useState<Record<string, string>>({});
  const band = input.band;

  const update = (patch: Partial<AsthmaInput>) => setInput((s) => ({ ...s, ...patch }));
  const toggle = (key: "risks" | "comorbidities", id: string) =>
    setInput((s) => ({ ...s, [key]: s[key].includes(id) ? s[key].filter((x) => x !== id) : [...s[key], id] }));
  const chooseBand = (b: BandId) => { if (b !== band) { setInput(emptyInput(b)); setFindings({}); } };

  const result = band ? asthma.assessAsthma(input) : null;
  const acute = band ? asthma.assessExacerbation(band, findings) : null;
  const prog = asthma.progress(input);
  const reliever = band === "u5" ? "saba" : input.reliever;

  // The clinical summary, built by the rules from the boxes ticked.
  const sections = () => (mode === "acute" ? (band ? asthma.acuteSummarySections(band, acute, new Date()) : null) : asthma.summarySections(result, null, new Date()));
  const summary = () => asthma.sectionsText(sections());
  const copy = async () => { const t = summary(); if (!t) return; tap(); await Clipboard.setStringAsync(t); toast("Summary copied"); };
  const share = async () => { const t = summary(); if (!t) return; tap(); if ((await shareText(t, "Asthma assessment")) === "copied") toast("Summary copied"); };
  const pdf = async () => {
    const s = sections();
    if (!s) return;
    tap();
    try {
      const uri = await pdfFromHtml(summaryAsHtml(s));
      if (uri) { await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: "Asthma assessment" }); return; }
    } catch { /* falls through to the text */ }
    await share();
  };
  const reset = () => { tap(); setInput(emptyInput()); setFindings({}); scroll.current?.scrollTo({ y: 0, animated: true }); };
  const jump = () => scroll.current?.scrollTo({ y: Math.max(0, resultY.current - 8), animated: true });

  const level = result?.control.level ? asthma.CONTROL_LEVELS[result.control.level] : null;
  const barTone: Tone = mode === "acute" ? (acute?.tone || "none") : (level?.tone || "none");
  const barLabel = mode === "acute" ? (acute?.label || "Result") : (level?.label || "Result");

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Asthma assessment" subtitle="GINA 2026" />
      <ScrollView ref={scroll} stickyHeaderIndices={[1]} contentContainerStyle={{ ...page, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" testID="asthma-scroll">
        <View style={{ paddingHorizontal: gutter, paddingTop: 12, gap: 10 }}>
          <Segmented value={mode} options={[["review", "Control review"], ["acute", "Acute exacerbation"]]} onChange={(m) => { setMode(m); setFindings({}); }} />
        </View>

        <View style={st.bar}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1 }}>
            {mode === "review"
              ? <>{[0, 1, 2, 3].map((i) => <View key={i} style={[st.barDot, i < prog.done && { backgroundColor: colors.primary }]} />)}<Text style={st.barText}>{prog.done} of {prog.total}</Text></>
              : <Text style={st.barText}>{acute ? `${acute.answered} of ${acute.total} findings` : "Choose the age"}</Text>}
          </View>
          <Pressable onPress={jump} accessibilityRole="button" accessibilityLabel={`Result: ${barLabel}`}
            style={[st.barBtn, { backgroundColor: TONES[barTone].bg, borderColor: TONES[barTone].bd }]}>
            <Text style={[st.barBtnText, { color: barTone === "none" ? colors.muted : TONES[barTone].fg }]}>{barLabel}</Text>
          </Pressable>
        </View>

        <View style={{ paddingHorizontal: gutter, gap: 12 }}>
          <Section n={1} title="Age" sub="It sets the questions and the treatment steps.">
            <View style={st.bands}>
              {asthma.BANDS.map((b) => {
                const on = band === b.id;
                return (
                  <Pressable key={b.id} onPress={() => { tap(); chooseBand(b.id); }} style={[st.band, on && st.bandOn]}
                    accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={b.label}>
                    <Icon name={BAND_ICONS[b.id]} size={b.id === "6-11" ? 18 : 22} color={on ? colors.primaryDark : colors.subtle} />
                    <Text style={[st.bandShort, on && { color: colors.primaryDark }]}>{b.short}</Text>
                    <Text style={st.bandLabel}>{b.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Section>

          {band && mode === "review" ? (
            <>
              <Section n={2} title="Symptom control" sub={`In the past 4 weeks, has ${band === "12+" ? "the patient" : "the child"} had:`}>
                {asthma.controlQuestions(band).map((q) => (
                  <YesNo key={q.id} label={q.text} note={q.note} value={input.control[q.id]}
                    out={q.id === "reliever" && !asthma.relieverQuestionCounts(band, reliever) ? "Not counted: the reliever is ICS-formoterol." : undefined}
                    onChange={(v) => update({ control: { ...input.control, [q.id]: v } })} />
                ))}
                {result?.control.level === "well" && typeof result.step === "number" ? (
                  <YesNo label="Well controlled for the last 2–3 months?" note="GINA considers stepping down after 2–3 months of good control."
                    value={input.stable} goodFirst onChange={(v) => update({ stable: v })} />
                ) : null}
              </Section>

              <Section n={3} title="Risk factors" sub="Tick any that apply.">
                <Sub text="For exacerbations" />
                {asthma.riskFactors(band).exacerbation.map((r) => <Check key={r.id} text={r.text} on={input.risks.includes(r.id)} onPress={() => toggle("risks", r.id)} />)}
                <Sub text="For persistent airflow limitation" />
                {asthma.riskFactors(band).airflow.map((r) => <Check key={r.id} text={r.text} on={input.risks.includes(r.id)} onPress={() => toggle("risks", r.id)} />)}
              </Section>

              <Section n={4} title="Current treatment">
                {band !== "u5" ? (
                  <>
                    <Sub text="Reliever" />
                    {asthma.relievers(band).map((r) => (
                      <Radio key={r.id} text={r.label} on={input.reliever === r.id}
                        onPress={() => update({ reliever: r.id, step: input.step == null ? null : asthma.normalizeStep(band, r.id, input.step) })} />
                    ))}
                  </>
                ) : null}
                {band === "u5" || input.reliever ? (
                  <>
                    <Sub text="Current step" />
                    {asthma.currentSteps(band, reliever).map((s) => (
                      <Radio key={String(s.id)} text={s.label} on={input.step === s.id} onPress={() => update({ step: input.step === s.id ? null : s.id })} />
                    ))}
                  </>
                ) : <Text style={st.sub}>Choose the reliever to see the steps{band === "12+" ? " for its track" : ""}.</Text>}
                <YesNo label="Inhaler technique checked" note="Watch the patient use it." value={input.technique} labels={["Correct", "Errors"]} goodFirst onChange={(v) => update({ technique: v })} />
                <YesNo label="Adherence checked" note="Ask how often it is taken, without blame." value={input.adherence} labels={["Good", "Poor"]} goodFirst onChange={(v) => update({ adherence: v })} />
                <Sub text="Comorbidities" />
                {asthma.comorbidities(band).map((c) => <Check key={c.id} text={c.text} on={input.comorbidities.includes(c.id)} onPress={() => toggle("comorbidities", c.id)} />)}
              </Section>
            </>
          ) : null}

          {band && mode === "acute" ? (
            <Section n={2} title="Findings now" sub="Mild needs all mild features; any one severe feature makes it severe.">
              {asthma.exacerbationFindings(band).map((f) => (
                <View key={f.id} style={{ gap: 6, marginBottom: 6 }}>
                  <Text style={st.findLabel}>{f.label}</Text>
                  {f.note ? <Text style={st.qNote}>{f.note}</Text> : null}
                  {f.options.map(([id, text, sev]) => (
                    <Radio key={id} text={text} on={findings[f.id] === id} tone={sev === "mild" ? "good" : sev === "moderate" ? "warn" : "bad"}
                      onPress={() => setFindings((s) => ({ ...s, [f.id]: s[f.id] === id ? "" : id }))} />
                  ))}
                </View>
              ))}
            </Section>
          ) : null}

          <View style={st.result} onLayout={(e) => { resultY.current = e.nativeEvent.layout.y; }} testID="asthma-result" accessibilityLiveRegion="polite">
            {!band ? (
              <View style={st.empty}>
                <Icon name="lungs" size={34} color={colors.primary} />
                <Text style={st.emptyTitle}>Choose the age band to begin</Text>
                <Text style={st.sub}>The result builds here as you tap.</Text>
              </View>
            ) : mode === "acute" && acute ? (
              <>
                <Tile k="Exacerbation severity" tone={acute.tone || "none"} title={acute.severity ? acute.label || "" : `${acute.answered} of ${acute.total} findings`}
                  sub={acute.drivers.length ? acute.drivers.join(" · ") : acute.severity ? undefined : "Mild needs every finding; any severe one shows at once."} />
                {acute.severity ? <Block k="First steps" icon="hospital"><Bullets items={acute.steps} /><Cite text={acute.source} /></Block> : null}
              </>
            ) : result ? (
              <>
                <Tile k="Symptom control" tone={level?.tone || "none"} title={level ? level.label : `Answer the ${result.control.total} questions`}
                  sub={level ? `${result.control.yes} of ${result.control.total} answered yes` : `${result.control.answered} of ${result.control.total} answered`} />
                <Tile k="Risk" tone={result.risk.tone} title={result.risk.text}>
                  {result.risk.exacerbation.length || result.risk.airflow.length
                    ? <Bullets items={result.risk.exacerbation.map((x) => x.text).concat(result.risk.airflow.map((x) => `${x.text} (airflow)`))} /> : null}
                </Tile>
                {result.action ? (
                  <View style={[st.action, { backgroundColor: TONES[result.action.tone].bg, borderColor: TONES[result.action.tone].bd }]}>
                    <Text style={st.k}>What GINA suggests</Text>
                    <ReadingText selectable style={[st.actionTitle, { color: TONES[result.action.tone].fg }]}>
                      {result.action.label}{result.plan ? ` → ${result.plan.label}` : ""}{result.track ? `  ·  Track ${result.track}` : ""}
                    </ReadingText>
                    <Bullets items={result.action.reasons} color={colors.text} />
                  </View>
                ) : (
                  <View style={st.waiting}><Icon name="info" size={18} color={colors.primary} /><Text style={[st.body, { flex: 1 }]}>Answer the symptom questions{band !== "u5" ? ", the reliever" : ""} and the current step to see what GINA suggests.</Text></View>
                )}
                {result.initialRows.length ? (
                  <Block k="GINA's starting treatment by symptoms">
                    {result.initialRows.map((r) => (
                      <View key={r.when} style={st.row}><Text style={st.rowK}>{r.when}</Text><ReadingText selectable style={st.body}>{band === "12+" ? `Track 1: ${r.t1}\nTrack 2: ${r.t2}` : r.text}</ReadingText></View>
                    ))}
                    <Cite text={band === "12+" ? "SG Table 3, p.22" : "SG Table 4, p.28"} />
                  </Block>
                ) : null}
                {result.plan ? (
                  <Block k={result.plan.title}>
                    {result.plan.options.map((o) => (
                      <View key={o.text} style={[st.option, o.preferred && st.optionPref]}>
                        {o.preferred ? <Text style={st.pref}>Preferred</Text> : null}
                        <ReadingText selectable style={st.body}>{o.text}</ReadingText>
                        {o.dose ? <ReadingText selectable style={st.dose}>{o.dose}</ReadingText> : null}
                      </View>
                    ))}
                    {result.plan.note ? <ReadingText selectable style={st.note}>{result.plan.note}</ReadingText> : null}
                    <Cite text={result.plan.source} />
                  </Block>
                ) : null}
                {result.icsDoses ? (
                  <Block k={result.icsDoses.title}>
                    <View style={st.row}><Text style={[st.rowK, { flex: 1 }]}>ICS</Text><Text style={st.cell}>Low</Text><Text style={st.cell}>{band === "u5" ? "Double" : "Medium"}</Text></View>
                    {result.icsDoses.rows.map(([name, low, med]) => (
                      <View key={name} style={st.row}><Text style={[st.body, { flex: 1 }]}>{name}</Text><Text style={st.cell}>{low}</Text><Text style={st.cell}>{med}</Text></View>
                    ))}
                    <Cite text={result.icsDoses.source} />
                  </Block>
                ) : null}
                {result.checks ? <Block k="Check before stepping up" icon="lists"><Bullets items={result.checks.items} /><Cite text={result.checks.source} /></Block> : null}
                {result.notes.map((n) => <ReadingText key={n} selectable style={st.note}>{n}</ReadingText>)}
                <Block k="When to refer" icon="steth">
                  {result.refer.now ? <Bullets items={result.refer.reasons} color={TONES.bad.fg} /> : <Text style={st.sub}>Nothing in the answers calls for referral now.</Text>}
                  <Text style={[st.k, { marginTop: 6 }]}>All GINA reasons to refer</Text>
                  <Bullets items={result.refer.list} />
                  <Cite text={result.refer.source} />
                </Block>
                <Block k="Action plan" icon="note"><Bullets items={result.actionPlan.items} /><Cite text={result.actionPlan.source} /></Block>
              </>
            ) : null}

            {band ? (
              <View style={st.foot}>
                <Text style={st.disclaimer}>This supports, not replaces, clinical judgement.</Text>
                <ReadingText selectable style={st.cite}>Source: {mode === "acute" ? acute?.source : result?.source} SG = Summary Guide; Report = Strategy Report.</ReadingText>
                <View style={st.actions}>
                  <ActionBtn icon="copy" label="Copy" onPress={copy} primary />
                  <ActionBtn icon="share" label="Share" onPress={share} />
                  {canPrintPdf() ? <ActionBtn icon="filePdf" label="PDF" onPress={pdf} /> : null}
                  <ActionBtn icon="reset" label="Start again" onPress={reset} />
                </View>
                <Text style={st.private}>Runs on this phone. Nothing is saved or sent.</Text>
              </View>
            ) : null}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function ActionBtn({ icon, label, onPress, primary }: { icon: IconName; label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[st.act, primary && st.actPrimary]}>
      <Icon name={icon} size={17} color={primary ? "#fff" : colors.text} />
      <Text style={[st.actText, primary && { color: "#fff" }]}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: gutter, paddingVertical: 9, marginBottom: 10, backgroundColor: "rgba(249,250,251,0.97)", borderBottomWidth: 1, borderBottomColor: colors.border },
  barDot: { width: 20, height: 6, borderRadius: 3, backgroundColor: colors.border },
  barText: { color: colors.muted, fontSize: 13, marginLeft: 4, fontVariant: ["tabular-nums"] },
  barBtn: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  barBtnText: { fontSize: 13.5, fontWeight: "800" },
  section: { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 8 },
  sectionHead: { flexDirection: "row", gap: 12, alignItems: "flex-start", marginBottom: 4 },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: "#dbeafe", alignItems: "center", justifyContent: "center" },
  numText: { color: colors.primaryDark, fontWeight: "800", fontSize: 13.5 },
  h2: { color: colors.navy, fontSize: 17, fontWeight: "800" },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 19 },
  subhead: { color: colors.muted, fontSize: 12.5, fontWeight: "800", letterSpacing: 0.5, textTransform: "uppercase", marginTop: 10 },
  bands: { flexDirection: "row", gap: 8 },
  band: { flex: 1, alignItems: "center", gap: 3, paddingVertical: 14, paddingHorizontal: 4, borderRadius: 14, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card },
  bandOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  bandShort: { color: colors.navy, fontSize: 18, fontWeight: "800", marginTop: 2 },
  bandLabel: { color: colors.muted, fontSize: 12, textAlign: "center" },
  q: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#f3f4f6" },
  qText: { color: colors.text, fontSize: 15, lineHeight: 20 },
  qNote: { color: colors.muted, fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  yn: { flexDirection: "row", gap: 6 },
  ynBtn: { minWidth: 62, minHeight: 46, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.card },
  ynText: { color: colors.muted, fontSize: 15, fontWeight: "700" },
  check: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 12, minHeight: 48, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card },
  checkOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: "#d1d5db", alignItems: "center", justifyContent: "center", marginTop: 1 },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  checkText: { flex: 1, color: colors.text, fontSize: 14.5, lineHeight: 20 },
  radio: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 13, paddingVertical: 11, minHeight: 48, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.card },
  radioOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: "#d1d5db" },
  radioText: { flex: 1, color: colors.text, fontSize: 14.5, lineHeight: 20 },
  findLabel: { color: colors.text, fontSize: 15, fontWeight: "800", marginTop: 6 },
  result: { backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 10, marginTop: 4 },
  empty: { alignItems: "center", gap: 6, paddingVertical: 26 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: "800" },
  tile: { borderRadius: 14, borderWidth: 1.5, padding: 14, gap: 4 },
  tileTitle: { fontSize: 22, fontWeight: "800" },
  tileSub: { color: colors.muted, fontSize: 13.5 },
  k: { color: colors.muted, fontSize: 11.5, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase" },
  action: { borderRadius: 14, borderWidth: 1.5, padding: 14, gap: 6 },
  actionTitle: { fontSize: 18, fontWeight: "800", lineHeight: 24 },
  waiting: { flexDirection: "row", gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.bg },
  block: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, gap: 8 },
  body: { color: colors.text, fontSize: 14.5, lineHeight: 21 },
  option: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, gap: 6 },
  optionPref: { borderColor: "#93c5fd", backgroundColor: "#f8fbff" },
  pref: { alignSelf: "flex-start", fontSize: 11.5, fontWeight: "800", color: colors.primaryDark, backgroundColor: "#dbeafe", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: "hidden" },
  dose: { color: colors.navy, fontSize: 14.5, fontWeight: "700", backgroundColor: colors.bg, padding: 9, borderRadius: 9, overflow: "hidden" },
  note: { color: colors.muted, fontSize: 13.5, lineHeight: 19, backgroundColor: colors.bg, padding: 11, borderRadius: 10, overflow: "hidden" },
  cite: { color: colors.subtle, fontSize: 12, lineHeight: 17 },
  row: { flexDirection: "row", gap: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: "#f3f4f6", flexWrap: "wrap" },
  rowK: { color: colors.muted, fontSize: 13, fontWeight: "700" },
  cell: { width: 76, color: colors.text, fontSize: 13.5, fontVariant: ["tabular-nums"], textAlign: "right" },
  foot: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, gap: 8 },
  disclaimer: { color: colors.text, fontSize: 14.5, fontWeight: "700" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  act: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  actPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  actText: { color: colors.text, fontSize: 15, fontWeight: "700" },
  private: { color: colors.muted, fontSize: 12.5 },
});
