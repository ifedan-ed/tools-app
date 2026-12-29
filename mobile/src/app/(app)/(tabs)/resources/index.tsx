// My Resources, the Resources tab's home: the decks and handouts this account
// has made, and the ones shared with it; New makes one. What is being written shows at the top,
// followed every five seconds while anything is in progress, as on the web.
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Icon } from "@/components/Icon";
import { Button, Card, Empty, ErrorBox, tap } from "@/components/ui";
import { NotYet } from "@/components/Skeleton";
import { api } from "@/lib/api";
import { when } from "@/lib/format";
import { dismissJob, kindLabel, resourceJobs, jobNotices, type ResourceJob } from "@/lib/resources";
import { isBusy, listUploads, UPLOADS_KEY } from "@/lib/uploads";
import { colors, gutter, page } from "@/lib/theme";
import type { Resource } from "@/lib/types";

export default function Resources() {
  const q = useQuery({
    queryKey: ["resources"],
    queryFn: () => api.get<{ resources: Resource[] }>("/my-resources").then((r) => r.resources || []),
  });
  const [needle, setNeedle] = useState("");
  // My files' line: how many are ready, and whether any is still being read.
  const files = useQuery({ queryKey: UPLOADS_KEY, queryFn: listUploads });
  const qc = useQueryClient();
  const jobs = useQuery({
    queryKey: ["resource-jobs"],
    queryFn: resourceJobs,
    refetchInterval: (query) => ((query.state.data || []).some(busy) ? 5000 : false),
  });
  // A job seen finishing reloads the list (and a modified resource's pages).
  const seen = useRef<Record<number, string>>({});
  useEffect(() => {
    let landed = false;
    for (const j of jobs.data || []) {
      const before = seen.current[j.id];
      if (before && before !== j.status && (j.status === "done" || j.status === "failed")) {
        landed = true;
        if (j.resource_id) qc.invalidateQueries({ queryKey: ["resource-preview", j.resource_id] });
      }
      seen.current[j.id] = j.status;
    }
    if (landed) qc.invalidateQueries({ queryKey: ["resources"] });
  }, [jobs.data, qc]);
  const rows = useMemo(() => {
    const n = needle.trim().toLowerCase();
    const all = q.data || [];
    return n ? all.filter((r) => `${r.title} ${r.topic || ""}`.toLowerCase().includes(n)) : all;
  }, [q.data, needle]);

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={st.head}>
        <Text style={st.h1}>My Resources</Text>
        <Pressable style={st.add} onPress={() => { tap(); router.push("/resources/new"); }} accessibilityLabel="New resource">
          <Icon name="plus" size={20} color="#fff" />
          <Text style={st.addText}>New</Text>
        </Pressable>
      </View>
      {q.data === undefined && !q.error ? <NotYet paused={q.fetchStatus === "paused"} /> : q.error && !q.data ? (
        <ErrorBox message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => String(r.id)}
          contentContainerStyle={{ ...page, padding: gutter, gap: 10, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); jobs.refetch(); }} tintColor={colors.primary} />}
          ListHeaderComponent={
            <View style={{ gap: 10 }}>
              <MyFilesRow uploads={files.data?.uploads} />
              {(jobs.data || []).map((j) => <JobRow key={j.id} job={j} onDismiss={() => dismissJob(j.id).then(() => jobs.refetch()).catch(() => {})} />)}
              {(q.data || []).length > 6 ? (
                <TextInput value={needle} onChangeText={setNeedle} placeholder="Search" placeholderTextColor={colors.subtle}
                  style={st.search} autoCorrect={false} clearButtonMode="while-editing" accessibilityLabel="Search your resources" />
              ) : null}
            </View>
          }
          ListEmptyComponent={needle ? <Empty title={`Nothing matches “${needle.trim()}”`} icon="search" /> : (
            <View style={{ gap: 14 }}>
              <Empty title="Nothing yet" icon="book" />
              <Button kind="primary" icon="plus" label="New resource" onPress={() => router.push("/resources/new")} />
            </View>
          )}
          renderItem={({ item: r }) => (
            <Card onPress={() => router.push({ pathname: "/resources/[id]", params: { id: String(r.id) } })}>
              <View style={st.row}>
                <View style={st.badge}><Icon name={r.kind === "article" ? "note" : "cards"} size={20} color={colors.primary} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={st.title} numberOfLines={2}>{r.title || r.topic || "Untitled"}</Text>
                  <Text style={st.meta} numberOfLines={1}>
                    {[kindLabel(r.kind), when(r.updated_at || r.created_at), r.owned === false && r.shared_by_name ? `From ${r.shared_by_name}` : ""].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                <Icon name="right" size={18} color={colors.subtle} />
              </View>
            </Card>
          )}
        />
      )}
    </SafeAreaView>
  );
}

/** The way into My files, with what is there. */
function MyFilesRow({ uploads }: { uploads?: { status: string }[] }) {
  const all = uploads || [];
  const ready = all.filter((u) => u.status === "ready").length;
  const reading = all.filter(isBusy).length;
  const line = !all.length ? "Your own PDFs, Word, PowerPoint and text, to draw on"
    : [`${ready} ready`, reading ? `${reading} being read` : ""].filter(Boolean).join(" · ");
  return (
    <Card onPress={() => router.push("/resources/files")}>
      <View style={st.row} accessibilityLabel={`My files: ${line}`}>
        <View style={st.badge}><Icon name="upload" size={20} color={colors.primary} /></View>
        <View style={{ flex: 1 }}>
          <Text style={st.title}>My files</Text>
          <Text style={st.meta} numberOfLines={1}>{line}</Text>
        </View>
        <Icon name="right" size={18} color={colors.subtle} />
      </View>
    </Card>
  );
}

const busy = (j: ResourceJob) => j.status === "queued" || j.status === "running";

function elapsed(j: ResourceJob): string {
  const t = Date.parse(j.started_at || j.created_at);
  if (!t) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/** One job, as the website's list shows it: what, and how it is going. */
function JobRow({ job, onDismiss }: { job: ResourceJob; onDismiss: () => void }) {
  const what = job.kind === "refine" ? "modification" : job.kind === "article" ? "article" : "presentation";
  const state = job.status === "queued" ? "Queued"
    : job.status === "running" ? `${job.kind === "refine" ? "Rewriting" : "Writing"}… ${elapsed(job)}`
    : job.status === "done" ? "Done" : `Failed — ${job.error || "Generation failed"}`;
  // A search asked for that found nothing, or that its provider refused (a used-up plan, a rate limit),
  // and a slide whose words did not all fit on it.
  const notices = job.status === "done" ? jobNotices(job) : [];
  return (
    <View style={st.job} accessibilityLabel={`${job.topic}, ${what}: ${state}`}>
      {busy(job) ? <ActivityIndicator color={colors.muted} /> : <Icon name={job.status === "done" ? "check" : "info"} size={20} color={job.status === "done" ? colors.ok : colors.danger} />}
      <View style={{ flex: 1 }}>
        <Text style={st.jobTopic} numberOfLines={1}>{job.topic} · {what}</Text>
        <Text style={[st.jobState, job.status === "failed" && { color: colors.danger }]} numberOfLines={2}>{state}</Text>
        {notices.map((n, i) => <Text key={i} style={st.jobState}>{n}</Text>)}
      </View>
      {!busy(job) ? (
        <Pressable onPress={onDismiss} style={st.dismiss} accessibilityRole="button" accessibilityLabel={`Dismiss ${job.topic}`}>
          <Text style={st.dismissText}>Dismiss</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: gutter, paddingTop: 10, paddingBottom: 6 },
  h1: { color: colors.navy, fontSize: 28, fontWeight: "800" },
  add: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.primary, borderRadius: 999, paddingHorizontal: 14, height: 38 },
  addText: { color: "#fff", fontWeight: "800", fontSize: 15 },
  job: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.line, paddingVertical: 10, paddingHorizontal: 12 },
  jobTopic: { color: colors.text, fontSize: 15, fontWeight: "700" },
  jobState: { color: colors.muted, fontSize: 13.5, marginTop: 1 },
  dismiss: { paddingHorizontal: 10, paddingVertical: 8 },
  dismissText: { color: colors.primary, fontWeight: "700", fontSize: 14 },
  search: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, color: colors.text, marginBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  badge: { width: 40, height: 40, borderRadius: 10, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  title: { color: colors.text, fontSize: 16, fontWeight: "700" },
  meta: { color: colors.muted, fontSize: 13.5, marginTop: 2 },
});
