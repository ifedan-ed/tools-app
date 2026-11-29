// Pieces the Well Visit's panels share (SSHADESS, Milestones): the model a
// panel's own text is written with, and an encounter transcript box, typed
// or dictated (Listen in) through the server's transcription. A Scribe note
// page records through the app-wide recorder instead (components/scribe),
// and saves itself (lib/scribe/save.ts).
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery } from "@tanstack/react-query";

import { Picker } from "@/components/Sheet";
import { Button, useToast } from "@/components/ui";
import * as R from "@/lib/notekit/requests";
import { colors } from "@/lib/theme";
import { useDictation } from "@/lib/useDictation";

/** The note models, the administrator's default first chosen (GET /api/models). */
export function useNoteModel(): [string, (id: string) => void, R.Model[]] {
  const models = useQuery({ queryKey: ["note-models"], queryFn: R.noteModels, staleTime: 10 * 60_000 });
  const [chosen, setChosen] = useState<string | null>(null);
  const list = models.data?.models || [];
  const model = chosen ?? (models.data?.defaultModel || list[0]?.id || "");
  return [model, setChosen, list];
}

export function ModelPicker({ value, onChange, models }: { value: string; onChange: (id: string) => void; models: R.Model[] }) {
  if (models.length < 2) return null;
  return <Picker label="Model" value={value} options={models.map((m) => ({ value: m.id, name: m.name }))} onChange={onChange} />;
}

/** What was said in the encounter: typed, or dictated and transcribed by the server. A Listen in cut off by a kill goes
 * into Scribe's list at the next launch (lib/useDictation.ts `survives`). */
export function TranscriptBox({ value, onChange, module, placeholder }: { value: string; onChange: (text: string) => void; module: string; placeholder: string }) {
  const toast = useToast();
  const dictation = useDictation((text) => onChange(value ? `${value.trimEnd()} ${text}` : text), (message) => toast(message, { error: true }),
    { module, what: "transcribing the encounter", use: "recording", survives: true });
  const recording = dictation.state === "recording";
  return (
    <View style={st.card}>
      <View style={st.head}>
        <Text style={st.title}>Encounter</Text>
        <Button small kind={recording ? "danger" : "quiet"} icon={recording ? "stop" : "mic"} busy={dictation.state === "transcribing"}
          label={recording ? "Stop" : dictation.state === "transcribing" ? "Transcribing" : "Listen in"}
          onPress={() => (recording ? dictation.finish() : dictation.start())} />
      </View>
      <TextInput style={st.box} value={value} onChangeText={onChange} multiline textAlignVertical="top" placeholder={placeholder}
        placeholderTextColor={colors.subtle} accessibilityLabel="Encounter transcript" />
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 10 },
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, color: colors.text, fontSize: 16.5, fontWeight: "800" },
  box: { minHeight: 120, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 10, fontSize: 15, lineHeight: 21, color: colors.text },
});
