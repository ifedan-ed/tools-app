// Personal notes — the same notes as on the web, opened from More. Written or changed without a
// connection, they are kept on the phone and sent when it comes back. A note
// moved to trash waits there until restored or the trash is emptied, as on
// the website; the microphone starts a dictated note.
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Header } from "@/components/Header";
import { Icon } from "@/components/Icon";
import { KeyboardScroll } from "@/components/KeyboardRoom";
import { Button, Empty, ErrorBox, Loading, Segmented, tap, useToast } from "@/components/ui";
import { api } from "@/lib/api";
import { dictateKey } from "@/lib/dictation";
import { when } from "@/lib/format";
import { htmlToText } from "@/lib/html";
import { colors, gutter, page } from "@/lib/theme";
import type { Note } from "@/lib/types";

type Trashed = Note & { deleted_at?: string | null };

export default function Notes() {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [pane, setPane] = useState<"notes" | "trash">("notes");
  const [emptying, setEmptying] = useState(false);
  const notes = useQuery({ queryKey: ["notes"], queryFn: () => api.get<{ notes: Note[] }>("/notes").then((r) => r.notes || []) });
  const trash = useQuery({ queryKey: ["notes-trash"], queryFn: () => api.get<{ notes: Trashed[] }>("/notes/trash").then((r) => r.notes || []) });
  const list = pane === "notes" ? notes : trash;
  const shown = useMemo(() => {
    const f = q.trim().toLowerCase();
    return ((list.data || []) as Trashed[]).filter((n) => !f || n.title.toLowerCase().includes(f) || htmlToText(n.body).toLowerCase().includes(f));
  }, [list.data, q]);
  const binned = (trash.data || []).length;

  const restore = async (n: Trashed) => {
    try {
      await api.post(`/notes/${n.id}/restore`);
      toast("Note restored");
      qc.invalidateQueries({ queryKey: ["notes"] });
      qc.invalidateQueries({ queryKey: ["notes-trash"] });
    } catch (e: any) { toast(e?.message || "Could not restore", { error: true }); }
  };
  const emptyTrash = async () => {
    try {
      await api.post("/notes/trash/empty");
      setEmptying(false);
      toast("Trash emptied");
      qc.invalidateQueries({ queryKey: ["notes-trash"] });
    } catch (e: any) { toast(e?.message || "Could not empty the trash", { error: true }); }
  };

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Notes" right={
        <View style={st.actions}>
          <Pressable style={st.mic} onPress={() => { tap(); router.push({ pathname: "/note/[id]", params: { id: "new", dictate: dictateKey() } }); }} accessibilityLabel="Dictate a note">
            <Icon name="mic" size={20} color={colors.primary} />
          </Pressable>
          <Pressable style={st.add} onPress={() => { tap(); router.push({ pathname: "/note/[id]", params: { id: "new" } }); }} accessibilityLabel="New note">
            <Icon name="plus" size={20} color="#fff" />
            <Text style={st.addText}>New</Text>
          </Pressable>
        </View>
      } />
      <View style={[st.searchWrap, st.first]}>
        <Segmented value={pane} onChange={(v) => { setPane(v); setEmptying(false); }} options={[["notes", "Notes"], ["trash", binned ? `Trash (${binned})` : "Trash"]]} />
      </View>
      <View style={st.searchWrap}>
        <View style={st.search}>
          <Icon name="search" size={18} color={colors.subtle} />
          <TextInput style={st.searchInput} value={q} onChangeText={setQ} placeholder="Search notes" placeholderTextColor={colors.subtle} autoCorrect={false} />
        </View>
      </View>
      {!list.data ? (list.error ? <ErrorBox message={(list.error as Error).message} onRetry={() => list.refetch()} /> : <Loading />) : (
        <KeyboardScroll contentContainerStyle={{ ...page, padding: gutter, paddingTop: 4, gap: 10, paddingBottom: 30 }}>
          {!shown.length ? <Empty icon={pane === "trash" ? "trash" : "note"} title={q ? "Nothing matches" : pane === "trash" ? "Trash is empty" : "No notes yet"} /> : null}
          {pane === "notes" ? shown.map((n) => (
            <Pressable key={n.id} style={({ pressed }) => [st.card, pressed && { opacity: 0.9 }]} onPress={() => { tap(); router.push({ pathname: "/note/[id]", params: { id: String(n.id) } }); }}>
              <Text style={st.title} numberOfLines={1}>{n.title}</Text>
              <Text style={st.preview} numberOfLines={3}>{htmlToText(n.body) || "Empty note"}</Text>
              <Text style={st.meta}>{n.id < 0 ? "Waiting to sync" : when(n.updated_at)}</Text>
            </Pressable>
          )) : shown.map((n) => (
            <View key={n.id} style={st.card}>
              <Text style={st.title} numberOfLines={1}>{n.title}</Text>
              <Text style={st.preview} numberOfLines={2}>{htmlToText(n.body) || "Empty note"}</Text>
              <View style={st.trashRow}>
                <Text style={[st.meta, { flex: 1 }]}>{n.deleted_at ? `Deleted ${when(n.deleted_at)}` : ""}</Text>
                <Button small kind="outline" icon="reset" label="Restore" onPress={() => restore(n)} />
              </View>
            </View>
          ))}
          {pane === "trash" && (trash.data || []).length ? (emptying ? (
            <View style={st.confirm}>
              <Text style={st.confirmText}>Delete {binned} note{binned === 1 ? "" : "s"} for good?</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button small label="Keep them" style={{ flex: 1 }} onPress={() => setEmptying(false)} />
                <Button small kind="danger" icon="trash" label="Empty trash" style={{ flex: 1 }} onPress={emptyTrash} />
              </View>
            </View>
          ) : <Button kind="danger" icon="trash" label="Empty trash" onPress={() => setEmptying(true)} />) : null}
        </KeyboardScroll>
      )}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  actions: { flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 6 },
  mic: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: colors.primarySoft },
  trashRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  confirm: { gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.dangerBd },
  confirmText: { color: colors.dangerFg, fontSize: 15, fontWeight: "600" },
  add: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 14, height: 38 },
  addText: { color: "#fff", fontWeight: "800", fontSize: 15 },
  searchWrap: { paddingHorizontal: gutter, paddingBottom: 10 },
  first: { paddingTop: 12 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, height: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 12 },
  searchInput: { flex: 1, height: 42, color: colors.text, fontSize: 15.5 },
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 4 },
  title: { color: colors.text, fontSize: 16, fontWeight: "800" },
  preview: { color: colors.muted, fontSize: 14.5, lineHeight: 20 },
  meta: { color: colors.subtle, fontSize: 12.5, marginTop: 2 },
});
