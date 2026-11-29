// Diagnoses as on the website's note pages: ICD-10 search (the NLM service,
// as the website uses), the chosen ones as tags to remove, and the common
// pediatric codes as quick picks.
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Icon } from "@/components/Icon";
import { tap } from "@/components/ui";
import { addDx, COMMON_DX, searchIcd10, type Dx } from "@/lib/notekit/dx";
import { colors } from "@/lib/theme";

export function DxPicker({ value, onChange }: { value: Dx[]; onChange: (list: Dx[]) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Dx[]>([]);
  // Searched once typing pauses, as the website waits 280 ms.
  useEffect(() => {
    const q = query.trim();
    let live = true;
    const timer = setTimeout(() => { searchIcd10(q).then((r) => { if (live) setResults(q ? r : []); }); }, 280);
    return () => { live = false; clearTimeout(timer); };
  }, [query]);
  const pick = (dx: Dx) => { tap(); onChange(addDx(value, dx)); setQuery(""); setResults([]); };
  return (
    <View style={st.card}>
      <Text style={st.title}>Diagnoses (ICD-10)</Text>
      <View style={st.search}>
        <Icon name="search" size={18} color={colors.subtle} />
        <TextInput style={st.input} value={query} onChangeText={setQuery} placeholder="Search ICD-10, e.g. otitis or J06" placeholderTextColor={colors.subtle}
          autoCorrect={false} autoCapitalize="none" accessibilityLabel="Search ICD-10" />
      </View>
      {results.length ? (
        <View style={st.results}>
          {results.map((dx) => (
            <Pressable key={`${dx.code}${dx.name}`} onPress={() => pick(dx)} style={st.result} accessibilityRole="button" accessibilityLabel={`${dx.code} ${dx.name}`}>
              <Text style={st.code}>{dx.code}</Text>
              <Text style={st.name}>{dx.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {value.length ? (
        <View style={st.tags}>
          {value.map((dx, i) => (
            <View key={`${dx.code}${dx.name}`} style={st.tag}>
              <Text style={st.tagText}>{dx.code ? <Text style={{ fontWeight: "800" }}>{dx.code} </Text> : null}{dx.name}</Text>
              <Pressable onPress={() => { tap(); onChange(value.filter((_, j) => j !== i)); }} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${dx.name}`}>
                <Icon name="x" size={16} color={colors.primary} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      <Text style={st.sub}>Common</Text>
      <View style={st.tags}>
        {COMMON_DX.map((dx) => (
          <Pressable key={dx.code} onPress={() => pick(dx)} style={st.chip} accessibilityRole="button" accessibilityLabel={`${dx.code} ${dx.name}`}>
            <Text style={st.chipText}>{dx.code} {dx.name}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 10 },
  title: { color: colors.text, fontSize: 16.5, fontWeight: "800" },
  search: { flexDirection: "row", alignItems: "center", gap: 8, height: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10 },
  input: { flex: 1, height: 42, fontSize: 15, color: colors.text },
  results: { borderRadius: 10, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  result: { flexDirection: "row", gap: 8, paddingHorizontal: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border },
  code: { color: colors.primary, fontWeight: "800", fontSize: 14, minWidth: 60 },
  name: { flex: 1, color: colors.text, fontSize: 14 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, backgroundColor: colors.primarySoft, paddingLeft: 10, paddingRight: 8, paddingVertical: 5, maxWidth: "100%" },
  tagText: { color: colors.primaryDark, fontSize: 13.5, flexShrink: 1 },
  sub: { color: colors.muted, fontSize: 13, fontWeight: "700" },
  chip: { borderRadius: 999, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: colors.card },
  chipText: { color: colors.text, fontSize: 13 },
});
