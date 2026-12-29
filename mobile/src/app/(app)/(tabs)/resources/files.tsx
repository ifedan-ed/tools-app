// My files: the person's own documents, kept privately on the server and
// offered as a source when a resource is made. Upload picks one or several
// (PDF, Word, PowerPoint, text; under 20 MB each) and sends each in a request
// of its own; the server reads and indexes them in the background, and this
// list follows them every three seconds while any is waiting or being read,
// and only while the screen is open.
import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Confirm } from "@/components/Confirm";
import { Header } from "@/components/Header";
import { Icon } from "@/components/Icon";
import { Button, Empty, ErrorBox, useToast } from "@/components/ui";
import { NotYet } from "@/components/Skeleton";
import { when } from "@/lib/format";
import { colors, gutter, page } from "@/lib/theme";
import {
  deleteUpload, pickFiles, isBusy, listUploads, sendAll, sendFile, sizeLabel, statusLine, usageLine,
  type Picked, type Upload, UPLOADS_KEY,
} from "@/lib/uploads";

export default function MyFiles() {
  const qc = useQueryClient();
  const toast = useToast();
  // Followed only while this screen is the one shown.
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  const q = useQuery({
    queryKey: UPLOADS_KEY,
    queryFn: listUploads,
    refetchInterval: (query) => (focused && (query.state.data?.uploads || []).some(isBusy) ? 3000 : false),
  });
  // Files going up now: name -> fraction sent (null while it waits its turn).
  const [sending, setSending] = useState<Record<string, number | null>>({});
  const [failed, setFailed] = useState<string[]>([]);
  const [doomed, setDoomed] = useState<Upload | null>(null);

  const pick = async () => {
    let files: Picked[];
    try {
      files = await pickFiles();
    } catch (e: any) {
      toast(e?.message || "Could not open your files", { error: true });
      return;
    }
    if (!files.length) return;
    setFailed([]);
    setSending(Object.fromEntries(files.map((f) => [f.name, null])));
    const outcomes = await sendAll(files, (p) =>
      sendFile(p, (fraction) => setSending((s) => ({ ...s, [p.name]: fraction }))).finally(() =>
        setSending((s) => { const n = { ...s }; delete n[p.name]; return n; })));
    setSending({});
    const errors = outcomes.filter((o) => o.error).map((o) => o.error as string);
    setFailed(errors);
    const kept = outcomes.filter((o) => o.upload).length;
    if (kept) toast(kept === 1 ? "Sent — it is being read" : `${kept} files sent — they are being read`);
    qc.invalidateQueries({ queryKey: UPLOADS_KEY });
  };

  const remove = async (u: Upload) => {
    setDoomed(null);
    try {
      await deleteUpload(u.id);
      qc.invalidateQueries({ queryKey: UPLOADS_KEY });
      toast(`Deleted "${u.name}"`);
    } catch (e: any) {
      toast(e?.message || "Could not delete it", { error: true });
    }
  };

  const going = Object.entries(sending);
  const data = q.data;
  return (
    <SafeAreaView edges={["top", "bottom", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="My files" subtitle={usageLine(data?.usage || null) || undefined} />
      {data === undefined && !q.error ? <NotYet paused={q.fetchStatus === "paused"} /> : q.error && !data ? (
        <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : (
        <FlatList
          data={data?.uploads || []}
          keyExtractor={(u) => u.id}
          contentContainerStyle={{ ...page, padding: gutter, gap: 10, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => q.refetch()} tintColor={colors.primary} />}
          ListHeaderComponent={
            <View style={{ gap: 10 }}>
              <Text style={st.lead}>
                Your own PDFs, Word and PowerPoint files and text, kept private to you. Choose them under “My files” when you make a resource: it cites them by file and page, and can put their pictures on slides.
              </Text>
              {going.map(([name, fraction]) => (
                <View key={name} style={st.row} accessibilityLabel={`Sending ${name}`}>
                  <ActivityIndicator color={colors.muted} />
                  <View style={{ flex: 1 }}>
                    <Text style={st.name} numberOfLines={1}>{name}</Text>
                    <Text style={st.meta}>{fraction == null ? "Waiting to send" : `Sending ${Math.round(fraction * 100)}%`}</Text>
                  </View>
                </View>
              ))}
              {failed.map((m, i) => (
                <View key={i} style={st.refused}><Icon name="info" size={18} color={colors.dangerFg} /><Text style={st.refusedText}>{m}</Text></View>
              ))}
            </View>
          }
          ListEmptyComponent={going.length ? null : <Empty title="No files yet" text="PDF, Word (.docx), PowerPoint (.pptx) or text, under 20 MB each." icon="upload" />}
          renderItem={({ item: u }) => <FileRow upload={u} onDelete={() => setDoomed(u)} />}
        />
      )}
      <View style={st.foot}>
        <Button kind="primary" icon="upload" label="Upload files" busy={going.length > 0} onPress={pick} />
      </View>
      <Confirm open={!!doomed} title={`Delete "${doomed?.name || ""}"?`}
        message="The file, what was read from it and its pictures are removed. Resources already made from it stay."
        confirmLabel="Delete" destructive onConfirm={() => doomed && remove(doomed)} onCancel={() => setDoomed(null)} />
    </SafeAreaView>
  );
}

function FileRow({ upload: u, onDelete }: { upload: Upload; onDelete: () => void }) {
  const state = statusLine(u);
  return (
    <View style={st.row} accessibilityLabel={`${u.name}: ${state}`}>
      {isBusy(u) ? <ActivityIndicator color={colors.muted} />
        : <Icon name={u.status === "failed" ? "info" : u.kind === "pdf" ? "filePdf" : u.kind === "pptx" ? "cards" : "note"} size={22}
          color={u.status === "failed" ? colors.danger : colors.primary} />}
      <View style={{ flex: 1 }}>
        <Text style={st.name} numberOfLines={2}>{u.name}</Text>
        <Text style={[st.meta, u.status === "failed" && { color: colors.dangerText }]}>{state}</Text>
        {u.notice ? <Text style={st.meta}>{u.notice}</Text> : null}
        <Text style={st.small}>{[sizeLabel(u.bytes), when(u.created_at)].filter(Boolean).join(" · ")}</Text>
      </View>
      {!isBusy(u) ? (
        <Pressable onPress={onDelete} style={st.del} accessibilityRole="button" accessibilityLabel={`Delete ${u.name}`}>
          <Icon name="trash" size={20} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  lead: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.line, paddingVertical: 10, paddingHorizontal: 12 },
  name: { color: colors.text, fontSize: 15.5, fontWeight: "700" },
  meta: { color: colors.muted, fontSize: 13.5, marginTop: 1 },
  small: { color: colors.subtle, fontSize: 12.5, marginTop: 2 },
  del: { padding: 10 },
  refused: { flexDirection: "row", gap: 8, alignItems: "flex-start", backgroundColor: colors.dangerSoft, borderColor: colors.dangerBd, borderWidth: 1, borderRadius: 10, padding: 10 },
  refusedText: { flex: 1, color: colors.dangerFg, fontSize: 13.5 },
  foot: { padding: 12, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border },
});
