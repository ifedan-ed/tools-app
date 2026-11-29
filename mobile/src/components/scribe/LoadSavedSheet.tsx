// Load saved…, the website's per-tab Load: this type's saved encounters
// (GET /encounters/saved), with "Search saved encounters..." and each one's
// Delete (asked first). Opening one saves the page first, then opens it in
// its place.
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { day } from "@/lib/format";
import { noteType, type TypeId } from "@/lib/noteTypes";
import { savedEncounters, type SavedEncounter } from "@/lib/notekit/requests";
import { send as sendLater } from "@/lib/outbox";
import { findDraftByEncounter } from "@/lib/scribe/drafts";
import { forgetDraft } from "@/lib/scribe/store";
import { colors } from "@/lib/theme";
import { Confirm } from "../Confirm";
import { Icon } from "../Icon";
import { Sheet } from "../Sheet";
import { tap } from "../ui";
import { sc } from "./styles";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const when = (iso: string) => { const d = new Date(iso); return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };

export function LoadSavedSheet({ open, onClose, type, onOpen }: { open: boolean; onClose: () => void; type: TypeId; onOpen: (encounterId: number) => void }) {
  const qc = useQueryClient();
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<SavedEncounter | null>(null);
  const [menu, setMenu] = useState<SavedEncounter | null>(null);
  const saved = useQuery({ queryKey: ["encounters"], queryFn: () => savedEncounters().then((r) => r.encounters || []), enabled: open });
  const q = query.trim().toLowerCase();
  const mine = (saved.data || []).filter((e) => e.enc_type === type && (!q || e.label.toLowerCase().includes(q) || (e.note_preview || "").toLowerCase().includes(q)));
  const remove = async (e: SavedEncounter) => {
    qc.setQueryData<SavedEncounter[]>(["encounters"], (list) => (list || []).filter((x) => x.id !== e.id));
    const d = findDraftByEncounter(e.id);
    if (d) await forgetDraft(d.id);
    await sendLater("DELETE", `/encounters/saved/${e.id}`, undefined, { label: "Delete encounter" });
  };
  return (
    <Sheet open={open} title="Saved Encounters" tall onClose={onClose}>
      <View style={st.search}>
        <Icon name="search" size={18} color={colors.subtle} />
        <TextInput style={st.searchInput} value={query} onChangeText={setQuery} placeholder="Search saved encounters..." placeholderTextColor={colors.subtle}
          accessibilityLabel="Search saved encounters" />
      </View>
      <FlatList
        data={mine}
        keyExtractor={(e) => String(e.id)}
        ListEmptyComponent={<Text style={st.none}>{saved.isLoading ? "Loading…" : "Nothing saved here"}</Text>}
        renderItem={({ item }) => (
          <View style={st.row}>
            <Pressable onPress={() => { tap(); onClose(); onOpen(item.id); }} style={{ flex: 1, gap: 2 }} accessibilityRole="button" accessibilityLabel={item.label}>
              <Text style={st.label} numberOfLines={1}>{item.label}</Text>
              <Text style={st.meta} numberOfLines={2}>{[when(item.updated_at), item.expires_at ? `until ${day(item.expires_at)}` : "", (item.note_preview || "").replace(/\s+/g, " ")].filter(Boolean).join(" · ")}</Text>
            </Pressable>
            <Pressable onPress={() => { tap(); setMenu(item); }} style={st.more} accessibilityRole="button" accessibilityLabel={`More for ${item.label}`}>
              <Icon name="more" size={22} color={colors.muted} />
            </Pressable>
          </View>
        )}
      />
      <Sheet open={!!menu} title={menu?.label || ""} onClose={() => setMenu(null)}>
        <Pressable onPress={() => { tap(); setDeleting(menu); setMenu(null); }} style={sc.sheetRow} accessibilityRole="button" accessibilityLabel="Delete">
          <Icon name="trash" size={22} color="#dc2626" />
          <Text style={[sc.sheetText, sc.danger]}>Delete</Text>
        </Pressable>
      </Sheet>
      <Confirm open={!!deleting} title={`Delete this ${noteType(type).name}?`} message="It's deleted here and on the website." confirmLabel="Delete for good" destructive
        onCancel={() => setDeleting(null)} onConfirm={() => { const e = deleting; setDeleting(null); if (e) remove(e); }} />
    </Sheet>
  );
}

const st = StyleSheet.create({
  search: { flexDirection: "row", alignItems: "center", gap: 8, height: 44, borderRadius: 12, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12, margin: 12 },
  searchInput: { flex: 1, height: 42, fontSize: 16, color: colors.text },
  none: { color: colors.muted, padding: 24, textAlign: "center", fontSize: 15 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 18, paddingRight: 6, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  label: { color: colors.text, fontSize: 16, fontWeight: "700" },
  meta: { color: colors.muted, fontSize: 13.5, lineHeight: 18 },
  more: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
