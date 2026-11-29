// The parent handout, as the website writes it (POST /patient-education): the
// parent's language (8), the diagnosis to emphasize and the medications, then
// the handout to edit, Copy, Share, and Translate into any of the server's
// languages (16, and Original to go back).
import { useMemo, useState } from "react";
import { ScrollView, Share, StyleSheet, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useQuery } from "@tanstack/react-query";

import * as R from "@/lib/notekit/requests";
import { colors } from "@/lib/theme";
import { Picker, Sheet } from "../Sheet";
import { Button, useToast } from "../ui";

export function HandoutSheet({ open, onClose, note, age, model }: { open: boolean; onClose: () => void; note: string; age: string; model?: string }) {
  const toast = useToast();
  const [language, setLanguage] = useState("English");
  const [diagnosis, setDiagnosis] = useState("");
  const [meds, setMeds] = useState("");
  const [text, setText] = useState("");
  const [original, setOriginal] = useState<string | null>(null);
  const [shown, setShown] = useState("");
  const [busy, setBusy] = useState(false);
  const languages = useQuery({ queryKey: ["translate-languages"], queryFn: R.translateLanguages, staleTime: 3_600_000, enabled: !!text });
  const targets = useMemo(() => [{ value: "", name: "Original" }, ...(languages.data || []).map((code) => ({ value: code, name: R.TRANSLATE_NAMES[code] }))], [languages.data]);

  const write = async () => {
    if (!note.trim()) { toast("No note for a handout", { error: true }); return; }
    setBusy(true);
    try {
      const r = await R.patientEducation({ noteText: note.trim(), diagnosis, medications: meds, patientAge: age, language, model });
      if (r.success) { setText(r.handout || ""); setOriginal(null); setShown(""); toast("Handout written"); } else toast(r.error || "Handout failed", { error: true });
    } catch (e: any) { toast(e.message, { error: true }); }
    setBusy(false);
  };
  const translateTo = async (target: string) => {
    if (!target) { if (original != null) setText(original); setShown(""); return; }
    const source = shown ? original || "" : text;
    if (!source.trim()) return;
    setBusy(true);
    try {
      const r = await R.translate(source, target);
      if (!r.success) throw new Error(r.error || "Translation failed");
      if (!shown) setOriginal(text);
      setShown(target);
      setText(r.translated || "");
    } catch (e: any) { toast(e.message, { error: true }); }
    setBusy(false);
  };
  return (
    <Sheet open={open} title="Parent handout" tall onClose={onClose}>
      <ScrollView contentContainerStyle={st.body} keyboardShouldPersistTaps="handled">
        <Picker label="Parent language" value={language} options={R.HANDOUT_LANGUAGES.map((l) => ({ value: l, name: l }))} onChange={setLanguage} />
        <TextInput style={st.field} value={diagnosis} onChangeText={setDiagnosis} placeholder="Diagnosis to emphasize" placeholderTextColor={colors.subtle} accessibilityLabel="Diagnosis to emphasize" />
        <TextInput style={st.field} value={meds} onChangeText={setMeds} placeholder="Medications and doses" placeholderTextColor={colors.subtle} accessibilityLabel="Medications and doses" />
        <Button kind="primary" icon="sparkles" label="Write handout" busy={busy && !text} disabled={busy} onPress={write} />
        {text ? (
          <>
            <TextInput style={st.handout} value={text} onChangeText={setText} multiline accessibilityLabel="The handout" />
            <View style={st.row}>
              <Button small kind="primary" icon="copy" label="Copy" onPress={async () => { await Clipboard.setStringAsync(text.trim()); toast("Copied"); }} style={{ flex: 1 }} />
              <Button small icon="share" label="Share" onPress={() => { Share.share({ message: text }).catch(() => {}); }} style={{ flex: 1 }} />
            </View>
            {targets.length > 1 ? <Picker label="Translate" value={shown} options={targets} onChange={translateTo} /> : null}
          </>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const st = StyleSheet.create({
  body: { padding: 16, gap: 12, paddingBottom: 30 },
  field: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, fontSize: 16, color: colors.text },
  handout: { minHeight: 220, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12, fontSize: 15.5, lineHeight: 22, color: colors.text, textAlignVertical: "top" },
  row: { flexDirection: "row", gap: 10 },
});
