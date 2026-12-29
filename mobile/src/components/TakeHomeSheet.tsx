// Patient take home: a plain-language summary of the last answer, with
// Copy, Export PDF (where the phone can make one; otherwise the text, to
// share), Share, translate (and back to the original), and email to a
// caregiver — the website's Patient take home modal
// (public/js/clinicalAssistant.js:2384-2499 for the sheet itself, :2441-2478
// for its translate). A fresh sheet writes a new summary every time it
// opens, the same reset openPatientTakehome does on every click.
import { useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { useQuery } from "@tanstack/react-query";
import { SafeAreaView } from "react-native-safe-area-context";

import { answerPlainText } from "@/lib/answerPlain";
import { exportTakeHomePdf, PDF_UNAVAILABLE, shareText } from "@/lib/chatExport";
import { TRANSLATE_NAMES, translateLanguages } from "@/lib/notekit/requests";
import { emailTakehome, generateTakehome } from "@/lib/takehome";
import { translateText } from "@/lib/translate";
import { colors, gutter } from "@/lib/theme";
import { Confirm } from "./Confirm";
import { Icon, type IconName } from "./Icon";
import { Markdown } from "./Markdown";
import { Picker } from "./Sheet";
import { Button, tap, useToast } from "./ui";

export function TakeHomeSheet({ visible, answer, onClose }: { visible: boolean; answer: string; onClose: () => void }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [translated, setTranslated] = useState<{ lang: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [noPdf, setNoPdf] = useState(false);
  const languages = useQuery({ queryKey: ["translate-languages"], queryFn: translateLanguages, staleTime: 3_600_000, enabled: !!text });
  const targets = [{ value: "", name: "Original" }, ...(languages.data || []).map((code) => ({ value: code, name: TRANSLATE_NAMES[code] }))];
  const shown = translated ? translated.text : text;

  const generate = async () => {
    setBusy(true);
    setText("");
    setTranslated(null);
    setEmail("");
    try {
      const r = await generateTakehome(answer);
      if (!r.success) throw new Error(r.error || "Take-home generation failed");
      setText(r.text || "");
    } catch (e: any) {
      toast(e.message || "Take-home generation failed", { error: true });
    }
    setBusy(false);
  };
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(generate, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const translateTo = async (target: string) => {
    if (!target) { setTranslated(null); return; }
    if (!text.trim()) return;
    setBusy(true);
    try {
      const r = await translateText(text, target);
      if (!r.success) throw new Error(r.error || "Translation failed");
      setTranslated({ lang: target, text: r.translated || "" });
    } catch (e: any) {
      toast(e.message || "Translation failed", { error: true });
    }
    setBusy(false);
  };

  // The words, without Markdown marks (lib/answerPlain.ts), ready to paste into a message to the family.
  const copy = async () => { tap(); await Clipboard.setStringAsync(answerPlainText(shown)); toast("Take home copied"); };
  const share = async () => {
    tap();
    if (!shown.trim()) return;
    try { await Share.share({ message: shown.trim() }); } catch { /* the person dismissed the share sheet */ }
  };
  const exportPdf = async () => {
    tap();
    if (!shown.trim()) return;
    try {
      if ((await exportTakeHomePdf(shown.trim())) === "shared") return;
    } catch (e: any) {
      toast(e?.message || "The PDF couldn't be made", { error: true });
    }
    setNoPdf(true);
  };
  const send = async () => {
    const to = email.trim();
    if (!to) { toast("Enter an email address", { error: true }); return; }
    setSending(true);
    try {
      const r = await emailTakehome(to, text.trim(), translated?.lang);
      if (!r.success) throw new Error(r.error || "Could not send the email");
      toast(`Take home sent to ${to}`);
      setEmail("");
    } catch (e: any) {
      toast(e.message || "Could not send the email", { error: true });
    }
    setSending(false);
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={["top", "bottom", "left", "right"]} style={{ flex: 1, backgroundColor: colors.card }} testID="takehome-sheet">
        <View style={st.head}>
          <Text style={st.h1} accessibilityRole="header">Patient take home</Text>
          <Pressable onPress={onClose} style={st.close} accessibilityRole="button" accessibilityLabel="Close"><Icon name="x" size={22} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: gutter, gap: 14, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
          {busy && !text ? (
            <View style={st.status}><ActivityIndicator color={colors.muted} /><Text style={st.statusText}>Writing summary…</Text></View>
          ) : null}
          {text ? (
            <>
              {busy ? <View style={st.status}><ActivityIndicator color={colors.muted} size="small" /><Text style={st.statusText}>Translating…</Text></View> : null}
              <Markdown variant="chat">{shown}</Markdown>
              <View style={st.row}>
                <Outline icon="copy" label="Copy" onPress={copy} />
                <Outline icon="filePdf" label="Export PDF" onPress={exportPdf} />
                <Outline icon="share" label="Share" onPress={share} />
              </View>
              {targets.length > 1 ? (
                <View style={{ gap: 8 }}>
                  <Picker label="Translate" value={translated?.lang || ""} options={targets} onChange={translateTo} />
                  {translated ? (
                    <Pressable onPress={() => { tap(); setTranslated(null); }} hitSlop={8} style={st.original} accessibilityRole="button" accessibilityLabel="Show original">
                      <Text style={st.originalText}>Show original</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              <View style={st.emailRow}>
                <TextInput style={st.emailInput} value={email} onChangeText={setEmail} placeholder="Email address" placeholderTextColor={colors.muted}
                  keyboardType="email-address" autoCapitalize="none" autoComplete="email" accessibilityLabel="Email address" />
                <Button small kind="primary" label="Send" busy={sending} onPress={send} />
              </View>
            </>
          ) : null}
        </ScrollView>
        <Confirm open={noPdf} title="Export PDF" message={PDF_UNAVAILABLE} confirmLabel="Share as text"
          onCancel={() => setNoPdf(false)}
          onConfirm={async () => {
            setNoPdf(false);
            if ((await shareText(shown.trim(), "Patient take home")) === "copied") toast("Copied — paste it where you need it");
          }} />
      </SafeAreaView>
    </Modal>
  );
}

/** A neutral outline button (Copy · Export PDF · Share). */
function Outline({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.outline, pressed && { backgroundColor: colors.fill }]} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name={icon} size={18} color={colors.ink} />
      <Text style={st.outlineText}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 52, paddingLeft: gutter, paddingRight: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  h1: { color: colors.ink, fontSize: 18, fontWeight: "700" },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  status: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusText: { color: colors.muted, fontSize: 14.5, fontWeight: "500" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  outline: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.hairline },
  outlineText: { color: colors.ink, fontSize: 14.5, fontWeight: "600" },
  original: { minHeight: 32, justifyContent: "center", alignSelf: "flex-start" },
  originalText: { color: colors.primary, fontSize: 13.5, fontWeight: "600" },
  emailRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  emailInput: { flex: 1, height: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.hairline, paddingHorizontal: 12, fontSize: 15, color: colors.ink },
});
