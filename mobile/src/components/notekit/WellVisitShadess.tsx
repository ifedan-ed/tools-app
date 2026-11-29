// SSHADESS (ages 12+), as the website's Well Visit tab has it
// (public/js/shadess.js): eight domains of strengths, school, home,
// activities, drugs, emotions, sexuality and safety, each answered yes/no
// or in free text, with a comment, a Skip, and a concern flag. Generating
// fills the Note tab's SSHADESS field by itself, as the website's does.
//
// On a Scribe Well Visit page its state is the note's own (`value`,
// `onChange`: kept and saved with the note), and its conversation box is the
// page's (`transcriptSlot`), recorded by the app-wide recorder into SSHADESS
// so the words land there with the page closed too.
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Icon } from "@/components/Icon";
import { ModelPicker, TranscriptBox, useNoteModel } from "@/components/notekit/Encounter";
import { Picker } from "@/components/Sheet";
import { Button, tap, useToast } from "@/components/ui";
import { useFeatures } from "@/lib/notekit/features";
import {
  answerShadess, blankShadess, hasShadessData, setShadessComment, setShadessSkipped, SHADESS_DOMAINS, toggleShadessConcern,
  writeShadess, type ShadessAnswers,
} from "@/lib/notekit/shadess";
import { readAloud, stopReading } from "@/lib/notekit/speech";
import { colors } from "@/lib/theme";

export type ShadessValue = { age: string; gender: string; transcript: string; answers?: ShadessAnswers; assessment: string; assessmentModel?: string };

export function WellVisitShadess({ onGenerated, value, onChange, transcriptSlot }: {
  onGenerated: (assessment: string) => void;
  /** Kept by the caller (a Scribe note) instead of here. */
  value?: ShadessValue; onChange?: (next: ShadessValue) => void;
  /** The conversation box, the caller's (recorded through the app-wide recorder) instead of a Listen in here. */
  transcriptSlot?: ReactNode;
}) {
  const toast = useToast();
  const features = useFeatures();
  const [own, setOwn] = useState<ShadessValue>(() => ({ age: "", gender: "", transcript: "", answers: blankShadess(), assessment: "", assessmentModel: "" }));
  const v = value ?? own;
  const put = (patch: Partial<ShadessValue>) => (onChange ? onChange({ ...v, ...patch }) : setOwn((cur) => ({ ...cur, ...patch })));
  const { age, gender, transcript, assessment } = v;
  const answers = v.answers || blankShadess();
  const assessmentModel = v.assessmentModel || "";
  const setAge = (t: string) => put({ age: t });
  const setGender = (t: string) => put({ gender: t });
  const setTranscript = (t: string) => put({ transcript: t });
  const setAnswers = (fn: (a: ShadessAnswers) => ShadessAnswers) => put({ answers: fn(answers) });
  const setAssessment = (t: string) => put({ assessment: t });
  const [model, setModel, models] = useNoteModel();
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);

  const generate = async () => {
    if (!hasShadessData(answers) && !transcript.trim()) { toast("Fill in at least one domain before generating", { error: true }); return; }
    setBusy(true);
    try {
      const r = await writeShadess(answers, age, gender, transcript, model);
      if (r.success) {
        put({ assessment: r.assessment || "", assessmentModel: r.model || "" });
        onGenerated(r.assessment || "");
        toast("SSHADESS assessment generated");
      } else toast(r.error || "Generation failed", { error: true });
    } catch (e: any) { toast(e.message, { error: true }); }
    setBusy(false);
  };

  const reset = () => {
    put({ answers: blankShadess(), age: "", gender: "", transcript: "", assessment: "", assessmentModel: "" });
    toast("SSHADESS form cleared for new patient");
  };

  const read = async () => {
    tap();
    if (reading) { stopReading(); setReading(false); return; }
    setReading(true);
    try { await readAloud(assessment.trim(), () => setReading(false)); } catch (e: any) { setReading(false); toast(e.message, { error: true }); }
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={st.card}>
        <View style={st.row}>
          <TextInput style={[st.input, { flex: 1 }]} value={age} onChangeText={setAge} placeholder="e.g., 14 years" placeholderTextColor={colors.subtle} accessibilityLabel="Patient age" />
          <Picker label="Gender" value={gender} options={[{ value: "", name: "Select" }, { value: "Male", name: "Male" }, { value: "Female", name: "Female" }, { value: "Non-binary/Other", name: "Non-binary/Other" }]} onChange={setGender} />
        </View>
        <ModelPicker value={model} onChange={setModel} models={models} />
      </View>

      {transcriptSlot ?? <TranscriptBox value={transcript} onChange={setTranscript} module="shadess" placeholder="Dictate the SSHADESS conversation, or type notes" />}

      {SHADESS_DOMAINS.map((domain) => {
        const ans = answers[domain.key] ?? { questions: {}, comment: "", concern: false, skipped: false };
        return (
          <View key={domain.key} style={[st.card, { borderLeftWidth: 3, borderLeftColor: domain.color, opacity: ans.skipped ? 0.5 : 1 }]}>
            <View style={st.domainHead}>
              <Text style={st.domainTitle}>{domain.label}</Text>
              {ans.concern ? <Text style={st.concern}>⚠ Concern</Text> : null}
              <Pressable onPress={() => { tap(); setAnswers((a) => toggleShadessConcern(a, domain.key)); }} accessibilityRole="button" accessibilityLabel={`Toggle concern flag for ${domain.label}`}>
                <Icon name={ans.concern ? "flagFill" : "flag"} size={16} color={ans.concern ? colors.danger : colors.muted} />
              </Pressable>
              <Button small kind={ans.skipped ? "primary" : "quiet"} label="Skip" onPress={() => setAnswers((a) => setShadessSkipped(a, domain.key, !ans.skipped))} />
            </View>
            <Text style={st.domainIntro}>{domain.intro}</Text>
            {domain.questions.map((q) => (
              <View key={q.id} style={st.qRow}>
                <Text style={st.qText}>{q.text}{q.concern_if !== undefined ? <Text style={st.qFlag}> (flag if {q.concern_if ? "Yes" : "No"})</Text> : null}</Text>
                {q.type === "yn" ? (
                  <View style={st.ynBtns}>
                    {(["yes", "no"] as const).map((v) => {
                      const on = ans.questions[q.id] === v;
                      return (
                        <Button key={v} small kind={on ? "primary" : "quiet"} label={v === "yes" ? "Yes" : "No"}
                          onPress={() => setAnswers((a) => answerShadess(a, domain.key, q, v))} />
                      );
                    })}
                  </View>
                ) : (
                  <TextInput style={st.qInput} value={ans.questions[q.id] || ""} onChangeText={(t) => setAnswers((a) => answerShadess(a, domain.key, q, t))}
                    placeholder={q.placeholder} placeholderTextColor={colors.subtle} accessibilityLabel={q.text} />
                )}
              </View>
            ))}
            <TextInput style={st.comment} value={ans.comment} onChangeText={(t) => setAnswers((a) => setShadessComment(a, domain.key, t))}
              multiline placeholder="Additional notes…" placeholderTextColor={colors.subtle} accessibilityLabel={`${domain.label} notes`} />
          </View>
        );
      })}

      <Button kind="primary" icon="sparkles" label="Generate SSHADESS Assessment" busy={busy} onPress={generate} />

      {assessment ? (
        <View style={st.card}>
          <View style={st.row}>
            <Text style={st.domainTitle}>SSHADESS Assessment</Text>
            {assessmentModel ? <Text style={st.modelTag} numberOfLines={1}>{assessmentModel.split("/").pop()}</Text> : null}
          </View>
          <TextInput style={st.output} value={assessment} onChangeText={setAssessment} multiline textAlignVertical="top" accessibilityLabel="SSHADESS assessment" />
          <View style={st.actionsRow}>
            <Button small kind="primary" icon="reset" label="New Patient" onPress={reset} />
            {features.read_aloud ? <Button small icon={reading ? "stop" : "wave"} label={reading ? "Stop" : "Read"} onPress={read} /> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  input: { height: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, fontSize: 15, color: colors.text },
  domainHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  domainTitle: { flex: 1, color: colors.text, fontSize: 15.5, fontWeight: "800" },
  concern: { color: colors.danger, fontSize: 12, fontWeight: "800" },
  domainIntro: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
  qRow: { gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  qText: { color: colors.text, fontSize: 14 },
  qFlag: { color: colors.subtle, fontSize: 11.5 },
  ynBtns: { flexDirection: "row", gap: 6 },
  qInput: { height: 40, borderRadius: 8, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, fontSize: 14, color: colors.text },
  comment: { minHeight: 44, borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 8, fontSize: 13.5, color: colors.text },
  modelTag: { color: colors.muted, fontSize: 12, fontWeight: "700", maxWidth: 140 },
  output: { minHeight: 180, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 10, fontSize: 15, lineHeight: 21, color: colors.text },
  actionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
