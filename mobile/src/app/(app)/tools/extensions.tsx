// The person's pagers and extensions, searchable; a tap calls the number.
import { useMemo, useState } from "react";
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { Icon } from "@/components/Icon";
import { KeyboardScroll } from "@/components/KeyboardRoom";
import { Empty, ErrorBox, Loading, tap } from "@/components/ui";
import { api } from "@/lib/api";
import { colors, gutter, page } from "@/lib/theme";
import type { Extension } from "@/lib/types";

export default function Extensions() {
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["extensions"], queryFn: () => api.get<{ items: Extension[] }>("/extensions").then((r) => r.items || []) });
  const groups = useMemo(() => {
    const f = q.trim().toLowerCase();
    const items = (list.data || []).filter((e) => !f || [e.location, e.name, e.number, e.notes, e.type].some((v) => (v || "").toLowerCase().includes(f)));
    const out = new Map<string, Extension[]>();
    for (const e of items) {
      const k = e.location || "Other";
      out.set(k, [...(out.get(k) || []), e]);
    }
    return Array.from(out.entries());
  }, [list.data, q]);

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Pagers & extensions" />
      <View style={st.searchWrap}>
        <View style={st.search}>
          <Icon name="search" size={18} color={colors.subtle} />
          <TextInput style={st.searchInput} value={q} onChangeText={setQ} placeholder="Search names, places, numbers" placeholderTextColor={colors.subtle} autoCorrect={false} />
        </View>
      </View>
      {!list.data ? (list.error ? <ErrorBox message={(list.error as Error).message} onRetry={() => list.refetch()} /> : <Loading />) : (
        <KeyboardScroll contentContainerStyle={{ ...page, padding: gutter, paddingTop: 4, gap: 14, paddingBottom: 40 }}>
          {!groups.length ? <Empty icon="callOut" title={q ? "Nothing matches" : "No numbers yet"} /> : null}
          {groups.map(([place, items]) => (
            <View key={place} style={{ gap: 6 }}>
              <Text style={st.place}>{place}</Text>
              <View style={st.card}>
                {items.map((e, i) => (
                  <Pressable key={e.id} style={({ pressed }) => [st.row, i > 0 && st.rowLine, pressed && { backgroundColor: colors.bg }]}
                    onPress={() => { tap(); Linking.openURL(`tel:${e.number.replace(/[^\d+*#,]/g, "")}`).catch(() => {}); }}
                    accessibilityLabel={`Call ${e.name || place} ${e.number}`}>
                    <View style={{ flex: 1 }}>
                      <Text style={st.name}>{e.name || e.type || "—"}</Text>
                      {e.notes ? <Text style={st.notes} numberOfLines={2}>{e.notes}</Text> : null}
                    </View>
                    <Text style={st.number}>{e.number}</Text>
                    <Icon name="callOut" size={18} color={colors.primary} />
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </KeyboardScroll>
      )}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  searchWrap: { padding: gutter, paddingBottom: 8 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, height: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 12 },
  searchInput: { flex: 1, height: 42, color: colors.text, fontSize: 15.5 },
  place: { color: colors.muted, fontWeight: "800", fontSize: 13, textTransform: "uppercase", letterSpacing: 0.6 },
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  rowLine: { borderTopWidth: 1, borderTopColor: colors.border },
  name: { color: colors.text, fontSize: 15.5, fontWeight: "700" },
  notes: { color: colors.muted, fontSize: 13, marginTop: 2 },
  number: { color: colors.primary, fontSize: 16, fontWeight: "800", fontVariant: ["tabular-nums"] },
});
