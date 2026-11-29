// Refine, as a sheet over the note with the keyboard up: what to change, in
// the website's words ("Tell AI to modify …"), with a microphone for a short
// spoken instruction (refused while a visit records, as every spoken question
// is — lib/mic.ts); Refine, Shorter, and for a hospital course What's
// Missing?. It closes on success ("Refined", "Shortened"); Undo is then in the
// note's header.
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { colors } from "@/lib/theme";
import { useDictation } from "@/lib/useDictation";
import { Icon } from "../Icon";
import { Sheet } from "../Sheet";
import { Button, tap, useToast } from "../ui";

export function RefineSheet({ open, title = "Refine", onClose, onRefine, onShorter, onMissing, busy }: {
  open: boolean; title?: string; onClose: () => void; busy?: string;
  onRefine: (instructions: string) => Promise<void>; onShorter: () => Promise<void>; onMissing?: () => Promise<void>;
}) {
  const toast = useToast();
  const [text, setText] = useState("");
  const dictation = useDictation((said) => setText((t) => (t.trim() ? `${t.trim()} ${said}` : said)), (m) => toast(m, { error: true }));
  const listening = dictation.state === "recording";
  const run = async (fn: () => Promise<void>, done: string) => {
    try { await fn(); setText(""); onClose(); toast(done); } catch (e: any) { toast(e?.message || "Failed", { error: true }); }
  };
  return (
    <Sheet open={open} title={title} onClose={onClose}>
      <View style={st.body}>
        <View style={st.field}>
          <TextInput style={st.input} value={text} onChangeText={setText} multiline autoFocus={open}
            placeholder="Tell AI to modify (e.g., 'make it shorter', 'add that patient has asthma history')" placeholderTextColor={colors.subtle}
            accessibilityLabel="What to change" />
          <Pressable onPress={() => { tap(); if (listening) dictation.finish(); else dictation.start(); }} style={st.mic} hitSlop={6}
            accessibilityRole="button" accessibilityLabel={listening ? "Done speaking" : "Speak the change"}>
            <Icon name={listening ? "stop" : "mic"} size={20} color={listening ? colors.danger : colors.muted} />
          </Pressable>
        </View>
        <View style={st.row}>
          <Button kind="primary" icon="edit" label="Refine" busy={busy === "refine"} disabled={!!busy || !text.trim()} style={{ flex: 2, minHeight: 52 }}
            onPress={() => run(() => onRefine(text), "Refined")} />
          <Button icon="sort" label="Shorter" busy={busy === "shorten"} disabled={!!busy} style={{ flex: 1, minHeight: 52 }}
            onPress={() => run(onShorter, "Shortened")} />
        </View>
        {onMissing ? <Button icon="info" label="What's Missing?" busy={busy === "clarify"} disabled={!!busy} onPress={() => run(onMissing, "Review what's missing below")} /> : null}
        <Text style={st.caption}>Undo is in the note&apos;s header after a change.</Text>
      </View>
    </Sheet>
  );
}

const st = StyleSheet.create({
  body: { padding: 16, gap: 12 },
  field: { flexDirection: "row", alignItems: "flex-start", borderRadius: 12, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  input: { flex: 1, minHeight: 96, padding: 12, fontSize: 16, color: colors.text, textAlignVertical: "top" },
  mic: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", gap: 10 },
  caption: { color: colors.subtle, fontSize: 12.5 },
});
