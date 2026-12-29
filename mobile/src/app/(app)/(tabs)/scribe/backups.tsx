// Audio Backups, the website's Settings › Audio Backups on the phone: every
// recording the server kept in the last 24 hours (GET /api/audio-backups,
// from here or the website). Each can be transcribed again into the note it
// was recorded for — "Transcribe into Encounter HPI", the type its module
// says — or into another (⋯ › Transcribe into another note…): the server's
// copy is fetched and sent back to /transcribe with retry_of (no second copy
// kept), and a new note opens with the transcript to review. Download saves
// it to the phone and opens the share sheet; Delete asks first.
import { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Confirm } from "@/components/Confirm";
import { Header } from "@/components/Header";
import { Icon } from "@/components/Icon";
import { NoteTypeSheet } from "@/components/scribe/NoteTypeSheet";
import { Sheet } from "@/components/Sheet";
import { Button, Empty, ErrorBox, Loading, tap, useToast } from "@/components/ui";
import { noteType, type TypeId } from "@/lib/noteTypes";
import { deleteBackup, destinationOf, downloadAndShareBackup, listBackups, transcribeInto, type Backup } from "@/lib/scribe/backups";
import { notePage } from "@/lib/scribe/routes";
import { colors, gutter, page } from "@/lib/theme";

const hhmm = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
/** "Today 10:42", "Yesterday 22:10" — or mid-sentence ("kept until today 22:42", "tomorrow 10:42"). */
function when(iso: string, mid = false): string {
  const d = new Date(iso);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const diff = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  const name = diff === 0 ? "Today" : diff === -1 ? "Yesterday" : diff === 1 ? "Tomorrow" : d.toLocaleDateString();
  return `${mid && Math.abs(diff) <= 1 ? name.toLowerCase() : name} ${hhmm(d)}`;
}
const size = (bytes?: number) => (bytes ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : "");

export default function AudioBackups() {
  const toast = useToast();
  const qc = useQueryClient();
  const backups = useQuery({ queryKey: ["audio-backups"], queryFn: listBackups });
  const [busy, setBusy] = useState<Record<number, string>>({});
  const [menu, setMenu] = useState<Backup | null>(null);
  const [choose, setChoose] = useState<Backup | null>(null);
  const [deleting, setDeleting] = useState<Backup | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const mark = (id: number, what: string | null) => setBusy((cur) => { const next = { ...cur }; if (what) next[id] = what; else delete next[id]; return next; });
  const into = async (b: Backup, type?: TypeId) => {
    mark(b.id, "Transcribing…");
    try {
      const id = await transcribeInto(b, type, (f: number) => mark(b.id, f < 1 ? `Uploading ${Math.round(f * 100)}%` : "Transcribing…"));
      qc.invalidateQueries({ queryKey: ["encounters"] });
      router.push(notePage(id) as any);
    } catch (e: any) {
      toast(e?.message || "It couldn't be transcribed", { error: true });
    } finally {
      mark(b.id, null);
    }
  };
  const download = async (b: Backup) => {
    mark(b.id, "Downloading…");
    try { await downloadAndShareBackup(b); } catch (e: any) { toast(e?.message || "It couldn't be downloaded", { error: true }); }
    mark(b.id, null);
  };
  const remove = async (b: Backup) => {
    try {
      await deleteBackup(b.id);
      qc.setQueryData<Backup[]>(["audio-backups"], (list) => (list || []).filter((x) => x.id !== b.id));
      toast("Deleted");
    } catch (e: any) { toast(e?.message || "It couldn't be deleted", { error: true }); }
  };
  const list = backups.data || [];

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={st.screen}>
      <Header title="Audio Backups" />
      <ScrollView contentContainerStyle={st.body}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await backups.refetch().catch(() => {}); setRefreshing(false); }} />}>
        <View style={st.info}>
          <Text style={st.infoText}>Recordings are backed up on the server for 24 hours. Retry transcription if it failed.</Text>
        </View>
        {backups.isLoading ? <Loading /> : backups.error ? <ErrorBox message={(backups.error as Error).message} onRetry={() => backups.refetch()} /> : !list.length ? (
          <Empty icon="download" title="No audio backups" text="Recordings are saved automatically to the server and kept for 24 hours." />
        ) : (
          <View style={st.card}>
            {list.map((b, i) => {
              const dest = destinationOf(b.module);
              const name = dest?.label || (b.module && b.module !== "recording" ? b.module : "Recording");
              return (
                <View key={b.id} style={[st.row, i > 0 && st.line]} testID={`backup-${b.id}`}>
                  <View style={st.rowHead}>
                    <View style={st.tile}><Icon name="mic" size={20} color={colors.muted} /></View>
                    <View style={{ flex: 1 }}>
                      {/* The note it was for; when it was made is the line below (the server keeps no length for a backup). */}
                      <Text style={st.title}>{name}</Text>
                      <Text style={st.meta}>{[when(b.created_at), `kept until ${when(b.expires_at, true)}`, size(b.size_bytes)].filter(Boolean).join(" · ")}</Text>
                    </View>
                    <Pressable onPress={() => { tap(); setMenu(b); }} style={st.more} accessibilityRole="button" accessibilityLabel={`More for ${name} ${hhmm(new Date(b.created_at))}`}>
                      <Icon name="more" size={22} color={colors.muted} />
                    </Pressable>
                  </View>
                  {busy[b.id] ? <Text style={st.busy}>{busy[b.id]}</Text> : null}
                  <View style={st.buttons}>
                    {dest ? <Button small kind="primary" icon="refresh" label={`Transcribe into ${noteType(dest.type).name}`} disabled={!!busy[b.id]} onPress={() => into(b)} />
                      : <Button small kind="primary" icon="refresh" label="Transcribe into…" disabled={!!busy[b.id]} onPress={() => setChoose(b)} />}
                    <Button small icon="download" label="Download" disabled={!!busy[b.id]} onPress={() => download(b)} />
                    <Button small kind="danger" icon="trash" label="Delete" disabled={!!busy[b.id]} onPress={() => setDeleting(b)} />
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
      <Sheet open={!!menu} title="Audio backup" onClose={() => setMenu(null)}>
        <Pressable onPress={() => { tap(); const b = menu; setMenu(null); setChoose(b); }} style={st.menuRow} accessibilityRole="button" accessibilityLabel="Transcribe into another note…">
          <Icon name="note" size={22} color={colors.text} />
          <Text style={st.menuText}>Transcribe into another note…</Text>
        </Pressable>
      </Sheet>
      {/* Every note that takes a recording: not Chart Review, written from pasted notes. */}
      <NoteTypeSheet open={!!choose} onClose={() => setChoose(null)} title="Transcribe into another note" only={(t) => t !== "chart"}
        onChoose={(t) => { const b = choose; if (b) into(b, t); }} />
      <Confirm open={!!deleting} title="Delete this audio backup?" message="It is deleted from the server and can't be transcribed again." confirmLabel="Delete" destructive
        onCancel={() => setDeleting(null)} onConfirm={() => { const b = deleting; setDeleting(null); if (b) remove(b); }} />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { ...page, padding: gutter, gap: 12, paddingBottom: 30 },
  info: { backgroundColor: colors.primarySoft, borderRadius: 12, padding: 12 },
  infoText: { color: colors.text, fontSize: 14, lineHeight: 20 },
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: "hidden" },
  row: { padding: 14, gap: 10 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  rowHead: { flexDirection: "row", alignItems: "center", gap: 12 },
  tile: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" },
  title: { color: colors.text, fontSize: 16, fontWeight: "700" },
  meta: { color: colors.muted, fontSize: 13.5, marginTop: 2 },
  more: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  busy: { color: colors.primary, fontSize: 13.5, fontWeight: "700" },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 18 },
  menuText: { color: colors.text, fontSize: 16, fontWeight: "600" },
});
