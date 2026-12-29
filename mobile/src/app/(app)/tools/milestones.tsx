// Developmental milestones by age and domain. Like the website, the server's
// table is used when it has one; otherwise the built-in table (AAP Bright
// Futures, Nelson), which ships with the app and so works offline.
import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { ReadingText } from "@/components/ReadingText";
import { Chip } from "@/components/ui";
import BUILT_IN from "@/reference/milestones.json";
import { api } from "@/lib/api";
import { colors, gutter, page } from "@/lib/theme";

type Data = Record<string, Record<string, string[]>>;

/** "2 months", "18 months", "3 years", "Newborn" -> months, for ordering. */
function ageInMonths(label: string): number {
  const m = label.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(month|mo|year|yr|week|wk|day)/);
  if (!m) return /newborn|birth/.test(label.toLowerCase()) ? 0 : 999;
  const n = parseFloat(m[1]);
  return m[2].startsWith("y") ? n * 12 : m[2].startsWith("w") ? n / 4.3 : m[2].startsWith("d") ? n / 30 : n;
}

export default function Milestones() {
  const q = useQuery({ queryKey: ["milestones"], queryFn: () => api.get<{ milestones: Data }>("/milestones-data").then((r) => r.milestones || {}), staleTime: 24 * 3600_000 });
  const fromServer = q.data && Object.keys(q.data).length ? q.data : null;
  const data: Data = fromServer || (BUILT_IN as Data);
  const ages = useMemo(() => {
    const keys = Object.keys(data);
    return fromServer ? keys.sort((a, b) => ageInMonths(a) - ageInMonths(b)) : keys;
  }, [data, fromServer]);
  const [picked, setPicked] = useState<string | null>(null);
  const age = picked && ages.includes(picked) ? picked : ages[0];
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Milestones" />
      <ScrollView contentContainerStyle={{ ...page, padding: gutter, gap: 12, paddingBottom: 40 }}>
        <View style={st.chips}>{ages.map((a) => <Chip key={a} label={a} on={a === age} onPress={() => setPicked(a)} />)}</View>
        <Text style={st.age}>{age}</Text>
        {Object.entries(data[age] || {}).map(([domain, items]) => (
          <View key={domain} style={st.card}>
            <Text style={st.title}>{domain}</Text>
            {items.map((t, i) => <ReadingText key={i} selectable style={st.item}>•  {t}</ReadingText>)}
          </View>
        ))}
        {!fromServer ? <ReadingText selectable style={st.src}>AAP Bright Futures; Nelson Textbook of Pediatrics.</ReadingText> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  age: { color: colors.text, fontSize: 19, fontWeight: "800", marginTop: 4 },
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 6 },
  title: { color: colors.text, fontSize: 16.5, fontWeight: "800" },
  item: { color: colors.text, fontSize: 15, lineHeight: 21 },
  src: { color: colors.subtle, fontSize: 12.5 },
});
