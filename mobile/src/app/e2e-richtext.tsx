// The reading-text screen, in builds with the "e2e" profile only (any other
// build sends the link to the start, as e2e-crash does): selectable reading
// text drawn by the app's own native text view (modules/rich-text), for the
// walkthrough that checks it on EAS's Android emulator and iPhone simulator
// (.maestro/rich-text.yaml). No sign-in and no server: the answer is
// written here.
//
// - an answer in the chat's look (components/Markdown.tsx): headings, bold,
//   inline maths as Unicode, a link and citation numbers, each number
//   saying here when it is tapped (the Sources sheet's place);
// - a paragraph that is one link, which says here when it is opened;
// - a calculator's result (components/calc.tsx): a verdict, and a value in
//   a row beside its label, which takes its words' width;
// - a box to paste into, so the walkthrough can read what Copy put on the
//   phone's clipboard.
import { useEffect, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";
import { router } from "expo-router";

import { Row, Source, Verdict } from "@/components/calc";
import { Markdown } from "@/components/Markdown";
import { ReadingText } from "@/components/ReadingText";
import { colors } from "@/lib/theme";
import type { Source as AnswerSource } from "@/lib/types";

const E2E = process.env.EXPO_PUBLIC_E2E === "1";

const ANSWER = [
  "## Fever in a child",
  "",
  "Give **paracetamol** 15 mg/kg every 4 to 6 hours [1], at most 4 doses in 24 hours. Weigh the child: a dose by age misses $x^2$-sized errors [2].",
  "",
  "See [the NICE guideline](https://www.nice.org.uk/guidance/ng143) for the traffic-light table [1, 2].",
].join("\n");

const SOURCES = [{ number: 1, title: "Nelson Textbook of Pediatrics" }, { number: 2, title: "BNF for Children" }] as unknown as AnswerSource[];

export default function E2ERichText() {
  const [cited, setCited] = useState("");
  const [pasted, setPasted] = useState("");
  useEffect(() => {
    if (!E2E) router.replace("/");
  }, []);
  if (!E2E) return null;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 60, gap: 12, backgroundColor: colors.bg }} testID="rt-screen">
      <View testID="rt-answer">
        <Markdown variant="chat" sources={SOURCES} onCite={(n) => setCited(`Opened source ${n}`)}>{ANSWER}</Markdown>
      </View>
      {/* A paragraph that is one link, so a tap at its middle is a tap on the link. */}
      <ReadingText selectable style={{ fontSize: 16, color: colors.text }} testID="rt-link">
        <ReadingText style={{ color: colors.primary, textDecorationLine: "underline" }} onPress={() => setCited("Opened the dosing table")}>Open the dosing table for paracetamol by weight</ReadingText>
      </ReadingText>
      <Text style={{ color: colors.muted, fontSize: 14 }} testID="rt-cited">{cited || "Nothing opened"}</Text>
      <Verdict text="Normal weight" sub="BMI between the 5th and 85th centile" color="#065f46" bg="#ecfdf5" />
      <Row k="BMI" v="17.2" sub="kg/m²" strong />
      <Source text="CDC 2000 growth charts" />
      <TextInput value={pasted} onChangeText={setPasted} placeholder="Paste here" multiline testID="rt-paste"
        style={{ minHeight: 80, borderWidth: 1, borderColor: colors.border, borderRadius: 8, padding: 10, fontSize: 16, color: colors.text }} />
    </ScrollView>
  );
}
