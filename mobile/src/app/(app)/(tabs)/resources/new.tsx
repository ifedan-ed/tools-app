// A new resource, as the website's My Resources form makes one: the topic,
// slides or an article (how many slides, how many words), the model, theme
// and session type where there is a choice, what to draw on (the person's
// own files among it), and optional
// details and instructions. Generate queues it on the server; the list
// follows it until it lands.
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Choice, Field, num } from "@/components/calc";
import { ChooseFiles } from "@/components/ChooseFiles";
import { DrawOn } from "@/components/DrawOn";
import { Header } from "@/components/Header";
import { KeyboardScroll } from "@/components/KeyboardRoom";
import { Picker } from "@/components/Sheet";
import { Button, ErrorBox, useToast } from "@/components/ui";
import { generateResource, NO_EXTRAS, resourceOptions, type Sources } from "@/lib/resources";
import { colors, gutter, page } from "@/lib/theme";

export default function NewResource() {
  const qc = useQueryClient();
  const toast = useToast();
  const options = useQuery({ queryKey: ["resource-options"], queryFn: resourceOptions, staleTime: 10 * 60_000 });
  const o = options.data;
  const [topic, setTopic] = useState("");
  const [kind, setKind] = useState<"presentation" | "article">("presentation");
  const [slides, setSlides] = useState("8");
  const [words, setWords] = useState("800");
  const [model, setModel] = useState("");
  const [theme, setTheme] = useState("");
  const [format, setFormat] = useState("");
  const [sources, setSources] = useState<Sources>(NO_EXTRAS);
  const [files, setFiles] = useState<string[]>([]);
  const [details, setDetails] = useState("");
  const [refinement, setRefinement] = useState("");
  const [busy, setBusy] = useState(false);

  const models = o?.models || [];
  const themes = o?.themes || [];
  const chosenModel = model || o?.defaultModel || models[0] || "";
  // Only a theme the server offers for new decks (its options list; the
  // themes it keeps for older decks are never listed, so never sent).
  const chosenTheme = themes.some((t) => t.id === theme) ? theme : themes[0]?.id || "";
  // At least 3 slides and 200 words, otherwise as asked: no ceiling.
  const slideCount = Math.max(3, Math.round(num(slides) || 8));
  const wordCount = Math.max(200, Math.round((num(words) || 800) / 100) * 100);

  const generate = async () => {
    if (!topic.trim()) { toast("Enter a topic first", { error: true }); return; }
    setBusy(true);
    try {
      await generateResource({
        topic, kind, slideCount, wordCount, model: chosenModel, theme: kind === "presentation" ? chosenTheme : "",
        format: kind === "presentation" ? format : "", details, refinement, sources, uploads: files,
      });
      qc.invalidateQueries({ queryKey: ["resource-jobs"] });
      toast("Queued — it's in your list when it's done");
      router.back();
    } catch (e: any) {
      toast(e?.message || "Generation could not be started", { error: true });
      setBusy(false);
    }
  };

  return (
    <SafeAreaView edges={["top", "bottom", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="New resource" />
      <KeyboardScroll contentContainerStyle={{ ...page, padding: gutter, gap: 16, paddingBottom: 30 }}>
        {options.error && !o ? <ErrorBox message={(options.error as Error).message} onRetry={() => options.refetch()} /> : null}
        <View style={{ gap: 6 }}>
          <Text style={st.label}>Topic</Text>
          <TextInput style={st.input} value={topic} onChangeText={setTopic} placeholder="e.g. febrile seizures in under-fives"
            placeholderTextColor={colors.subtle} accessibilityLabel="Topic" returnKeyType="done" />
        </View>
        <Choice label="Format" value={kind} options={[["presentation", "Presentation"], ["article", "Article"]]} onChange={setKind} />
        <View style={{ flexDirection: "row", gap: 12 }}>
          {kind === "presentation"
            ? <Field label="Slides" value={slides} onChange={setSlides} keyboard="number-pad" placeholder="at least 3" />
            : <Field label="Words" value={words} onChange={setWords} keyboard="number-pad" placeholder="at least 200" />}
          <View style={{ flex: 1 }} />
        </View>
        {models.length > 1 ? (
          <Picker label="Model" value={chosenModel} options={models.map((m) => ({ value: m, name: m }))} onChange={setModel} />
        ) : null}
        {kind === "presentation" && themes.length > 1 ? (
          <Picker label="Theme" value={chosenTheme} options={themes.map((t) => ({ value: t.id, name: t.name, about: t.description }))} onChange={setTheme} />
        ) : null}
        {kind === "presentation" && (o?.formats || []).length ? (
          <Picker label="Session type" value={format}
            options={[{ value: "", name: "Free — let the model choose" },
              ...(o?.formats || []).map((f) => ({ value: f.id, name: f.name, about: [f.audience ? `For ${f.audience}` : "", f.description || ""].filter(Boolean).join(". ") }))]}
            onChange={setFormat} />
        ) : null}
        <DrawOn value={sources} onChange={setSources} options={o} />
        <ChooseFiles value={files} onChange={setFiles} />
        <View style={{ gap: 6 }}>
          <Text style={st.label}>Details (optional)</Text>
          <TextInput style={[st.input, st.area]} value={details} onChangeText={setDetails} multiline textAlignVertical="top"
            placeholder="Topics to cover, one per line" placeholderTextColor={colors.subtle} accessibilityLabel="Details" />
        </View>
        <View style={{ gap: 6 }}>
          <Text style={st.label}>Instructions (optional)</Text>
          <TextInput style={[st.input, st.area]} value={refinement} onChangeText={setRefinement} multiline textAlignVertical="top"
            placeholder="e.g. for FY1s, case-based, emphasise red flags, use 3 diagrams" placeholderTextColor={colors.subtle} accessibilityLabel="Instructions" />
        </View>
      </KeyboardScroll>
      <View style={st.foot}>
        <Button kind="primary" icon="sparkles" label="Generate" busy={busy} disabled={!topic.trim()} onPress={generate} />
      </View>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  label: { color: colors.muted, fontSize: 13.5, fontWeight: "700" },
  input: { minHeight: 46, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 12, fontSize: 16, color: colors.text },
  area: { minHeight: 96, paddingTop: 10, paddingBottom: 10 },
  foot: { padding: 12, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border },
});
