// One resource: its pages to swipe through, its downloads, and for whoever
// made it a share link, Modify (rewritten on the server, as a job), sending
// it to their Hearth, and Delete.
//
// Modify changes the whole resource, or one slide of a deck picked from the
// deck's own list (SlidePicker; it never needs the pages to have been
// drawn), with Fix it on a slide the layout check flagged. The server never
// overwrites the original: the first change is saved as a new "(edited)"
// copy, so this screen follows the job and moves to the copy once it is
// made; later changes to the copy update it.
import { useEffect, useRef, useState } from "react";
import { FlatList, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { DrawOn } from "@/components/DrawOn";
import { Header } from "@/components/Header";
import { Sheet } from "@/components/Sheet";
import { SlidePicker } from "@/components/SlidePicker";
import { Button, ErrorBox, Loading, Segmented, useToast } from "@/components/ui";
import { api, authHeaders } from "@/lib/api";
import {
  deleteResource, downloadAndShare, firstSlide, fixable, fixSlide, FORMAT_LABEL, formatsFor, modifyResource, NO_EXTRAS, previewPageUrl,
  resourceEdits, resourceJobs, resourceOptions, sendToNextcloud, shareLink, slideNumber, type Format, type ResourceJob, type Sources,
} from "@/lib/resources";
import { colors, gutter } from "@/lib/theme";
import { RETIRED_THEME, type Resource } from "@/lib/types";

// Who has it, and how many links to it still work (none said: a server from before links were counted).
type Sharing = { people: { id: number; name: string | null; email: string }[]; links: number };

export default function ResourceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const rid = Number(id);
  const qc = useQueryClient();
  const toast = useToast();
  const listed = (qc.getQueryData<Resource[]>(["resources"]) || []).find((r) => r.id === rid);
  const one = useQuery({
    queryKey: ["resource", rid],
    queryFn: () => api.get<{ resource: Resource }>(`/my-resources/${rid}`).then((r) => r.resource),
    enabled: !listed && rid > 0,
  });
  const resource: Resource | undefined = listed || one.data;
  // Rendering the pages can take a while the first time; the server keeps them.
  // Each page's deck slide comes with them (slides), so the page shown can
  // be the slide Modify starts on.
  const preview = useQuery({
    queryKey: ["resource-preview", rid],
    queryFn: () => api.get<{ pages: number; slides?: number[] }>(`/my-resources/${rid}/preview`)
      .then((r) => ({ pages: r.pages || 0, slides: r.slides || [] })),
    enabled: rid > 0,
    retry: false,
    staleTime: 5 * 60_000,
  });
  const insets = useSafeAreaInsets();
  const width = useWindowDimensions().width - insets.left - insets.right;
  const [stage, setStage] = useState(0);
  const [page, setPage] = useState(1);
  const pagesList = useRef<FlatList<number>>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const options = useQuery({ queryKey: ["resource-options"], queryFn: resourceOptions, staleTime: 10 * 60_000 });
  const [modifying, setModifying] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [sources, setSources] = useState<Sources>(NO_EXTRAS);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const owned = resource?.owned !== false;
  // Made with the retired AI-designed look: its file is kept as it was made, so it is not modified here.
  const retired = resource?.theme === RETIRED_THEME;
  const isDeck = !!resource && resource.kind !== "article" && resource.has_deck !== false;
  // Whole deck or one slide, and which (the server's numbers: -1 the title slide).
  const [scope, setScope] = useState<"deck" | "slide">("deck");
  const [slide, setSlide] = useState<number | null>(null);
  const edits = useQuery({
    queryKey: ["resource-edits", rid],
    queryFn: () => resourceEdits(rid),
    enabled: rid > 0 && owned && isDeck && modifying,
  });
  const onSlide = scope === "slide" && slide !== null && !!edits.data;
  const slideFlags = onSlide ? (edits.data?.flags || []).filter((f) => f.slide === slide) : [];
  // The modification or fix started here, followed until it ends (the job
  // list asked every 4 s while this screen is open): a new copy is opened in
  // this screen's place.
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const follow = async (jobId: number) => {
    for (;;) {
      await new Promise((done) => setTimeout(done, 4000));
      if (!alive.current) return;
      let list: ResourceJob[];
      try { list = await resourceJobs(); } catch { continue; } // a dropped connection: ask again
      const job = list.find((j) => j.id === jobId);
      if (!job) return; // dismissed elsewhere
      if (job.status !== "done" && job.status !== "failed") continue;
      qc.invalidateQueries({ queryKey: ["resources"] });
      qc.invalidateQueries({ queryKey: ["resource-jobs"] });
      if (job.status === "failed") { toast(job.error || "Could not change it", { error: true }); return; }
      const r = job.result || {};
      if (r.unchanged) { toast("Unchanged, nothing saved", { error: true }); return; }
      if (r.copiedFrom && r.resource) {
        toast(`Saved as “${r.resource.title}”`);
        router.replace({ pathname: "/resources/[id]", params: { id: String(r.resource.id) } });
        return;
      }
      qc.invalidateQueries({ queryKey: ["resource-preview", rid] });
      qc.invalidateQueries({ queryKey: ["resource-edits", rid] });
      toast("Updated");
      return;
    }
  };
  // Who has it through a share link, as the website's Share panel lists them.
  const sharing = useQuery({
    queryKey: ["resource-shares", rid],
    queryFn: () => api.get<Partial<Sharing>>(`/my-resources/${rid}/shares`).then((r) => ({ people: r.people || [], links: r.links || 0 })),
    enabled: rid > 0 && owned,
  });
  const unshare = (id: number) => act(`unshare:${id}`, async () => {
    await api.del(`/my-resources/${rid}/shares/${id}`);
    await sharing.refetch();
    toast("Removed. Links made so far no longer work");
  });
  const linksOff = () => act("links", async () => {
    await api.post(`/my-resources/${rid}/share-link/withdraw`);
    await sharing.refetch();
    toast("The links no longer work");
  });

  const chooseScope = (next: "deck" | "slide") => {
    setScope(next);
    if (next === "slide" && slide === null && edits.data) {
      // The page being looked at, when the preview says which slide it is.
      const shown = preview.data?.slides?.[page - 1];
      setSlide(firstSlide(edits.data, shown === undefined ? null : shown));
    }
  };
  const started = (job: ResourceJob) => {
    follow(job.id);
    qc.invalidateQueries({ queryKey: ["resource-jobs"] });
    setModifying(false);
    setInstructions("");
    toast("Rewriting");
  };
  const applyModify = () => act("modify", async () => {
    if (!resource) return;
    const { job } = await modifyResource(resource.id, instructions, sources, "", onSlide ? slide : null);
    started(job);
  });
  const fix = () => act("fix", async () => {
    if (!resource || slide === null) return;
    const { job } = await fixSlide(resource.id, slide);
    started(job);
  });
  const toNextcloud = () => act("cloud", async () => {
    if (!resource) return;
    const { path } = await sendToNextcloud(resource);
    toast(path ? `Sent to Hearth: ${path}` : "Sent to Hearth");
  });
  const remove = () => act("delete", async () => {
    if (!resource) return;
    await deleteResource(resource.id);
    qc.invalidateQueries({ queryKey: ["resources"] });
    toast(`Deleted ${resource.title || "the resource"}`);
    router.back();
  });

  const act = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try { await fn(); } catch (e: any) { toast(e?.message || "Something went wrong", { error: true }); } finally { setBusy(null); }
  };

  const pages = preview.data?.pages || 0;
  const numbers = Array.from({ length: pages }, (_, i) => i + 1);

  return (
    <SafeAreaView edges={["top", "bottom", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={resource?.title || "Resource"} />
      <View style={st.stage} onLayout={(e) => setStage(e.nativeEvent.layout.height)}>
        {preview.isLoading ? <Loading label="Rendering pages…" /> : preview.error ? (
          <ErrorBox message={(preview.error as Error).message} onRetry={() => preview.refetch()} />
        ) : pages && stage ? (
          <FlatList
            ref={pagesList}
            data={numbers}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(n) => String(n)}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            // A window that changes width (a folding iPhone opened or closed) lays the pages out anew: stay on the one shown.
            onContentSizeChange={() => pagesList.current?.scrollToOffset({ offset: width * (page - 1), animated: false })}
            onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width) + 1)}
            renderItem={({ item: n }) => (
              <View style={{ width, height: stage, padding: 10 }}>
                <Image source={{ uri: previewPageUrl(rid, n), headers: authHeaders() }} contentFit="contain"
                  style={{ flex: 1 }} accessibilityLabel={`Page ${n} of ${pages}`} transition={120} />
              </View>
            )}
          />
        ) : null}
      </View>
      {pages > 1 ? <Text style={st.count} accessibilityRole="text">Page {page} of {pages}</Text> : null}
      {resource ? (
        <View style={st.actions}>
          <View style={st.formats}>
            {formatsFor(resource.kind).map((f: Format) => (
              <Button key={f} small icon="download" label={FORMAT_LABEL[f]} busy={busy === f} style={{ flex: 1 }}
                onPress={() => act(f, () => downloadAndShare(resource, f))} />
            ))}
          </View>
          {owned ? (
            <View style={st.formats}>
              <Button icon="share" kind="outline" label="Share link" busy={busy === "link"} style={{ flex: 1 }}
                onPress={() => act("link", async () => { await shareLink(resource); await sharing.refetch(); })} />
              {options.data?.nextcloudConnected ? (
                <Button icon="upload" kind="outline" label="Hearth" busy={busy === "cloud"} style={{ flex: 1 }} onPress={toNextcloud} />
              ) : null}
            </View>
          ) : null}
          {owned && sharing.data?.links ? (
            <Button small label="Turn off the links" icon="x" busy={busy === "links"} onPress={linksOff} />
          ) : null}
          {owned && (sharing.data?.people || []).length ? (
            <View style={st.people}>
              <Text style={st.label}>Shared with</Text>
              {(sharing.data?.people || []).map((p) => (
                <View key={p.id} style={st.person}>
                  <View style={{ flex: 1 }}>
                    <Text style={st.personName} numberOfLines={1}>{p.name || p.email}</Text>
                    {p.name ? <Text style={st.personEmail} numberOfLines={1}>{p.email}</Text> : null}
                  </View>
                  <Button small label="Remove" busy={busy === `unshare:${p.id}`} onPress={() => unshare(p.id)} />
                </View>
              ))}
            </View>
          ) : null}
          {owned && retired ? (
            <Text style={st.note} accessibilityRole="text">
              Made with the retired AI-designed look and kept as it was made. To change it, choose one of the themes for it on the website first.
            </Text>
          ) : null}
          {owned ? (
            <View style={st.formats}>
              {retired ? null : <Button small icon="edit" label="Modify" style={{ flex: 1 }} onPress={() => setModifying(true)} />}
              <Button small kind="danger" icon="trash" label="Delete" style={{ flex: 1 }} onPress={() => setConfirmDelete(true)} />
            </View>
          ) : null}
          {confirmDelete ? (
            <View style={st.confirm}>
              <Text style={st.confirmText}>Delete “{resource.title || "this resource"}” for good?</Text>
              <View style={st.formats}>
                <Button small label="Keep it" style={{ flex: 1 }} onPress={() => setConfirmDelete(false)} />
                <Button small kind="danger" icon="trash" label="Delete" busy={busy === "delete"} style={{ flex: 1 }} onPress={remove} />
              </View>
            </View>
          ) : null}
        </View>
      ) : one.error ? <ErrorBox message={(one.error as Error).message} onRetry={() => one.refetch()} /> : null}
      <Sheet open={modifying} title="Modify" onClose={() => setModifying(false)} tall>
        <ScrollView contentContainerStyle={{ padding: gutter, gap: 16, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
          {isDeck && edits.data?.slides.length ? (
            <View style={{ gap: 8 }}>
              <Segmented value={onSlide ? "slide" : "deck"} onChange={chooseScope}
                options={[["deck", "Whole deck"], ["slide", "Slide"]]} />
              {onSlide ? <SlidePicker edits={edits.data} value={slide} onChange={setSlide} /> : null}
              {slideFlags.length ? (
                <View style={st.flagLine} accessibilityRole="text">
                  <Text style={st.flagText}>{`Slide ${slideNumber(edits.data, slide as number)}: ${slideFlags.map((f) => f.says).join(" · ")}`}</Text>
                  {fixable(slideFlags) ? <Button small icon="sparkles" label="Fix it" busy={busy === "fix"} onPress={fix} /> : null}
                </View>
              ) : null}
            </View>
          ) : null}
          <View style={{ gap: 6 }}>
            <Text style={st.label}>What to change</Text>
            <TextInput style={st.area} value={instructions} onChangeText={setInstructions} multiline textAlignVertical="top" autoFocus
              placeholder="e.g. split slide 4 into two, drop the pharmacology, add a summary slide at the end" placeholderTextColor={colors.subtle}
              accessibilityLabel="What to change" />
          </View>
          <DrawOn value={sources} onChange={setSources} options={options.data} />
          <Button kind="primary" icon="edit" label="Apply changes" busy={busy === "modify"} disabled={!instructions.trim()} onPress={applyModify} />
        </ScrollView>
      </Sheet>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  label: { color: colors.muted, fontSize: 13.5, fontWeight: "700" },
  note: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  area: { minHeight: 110, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 12, fontSize: 16, color: colors.text },
  people: { gap: 6, padding: 12, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  person: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  personName: { color: colors.text, fontSize: 15, fontWeight: "700" },
  personEmail: { color: colors.muted, fontSize: 13 },
  confirm: { gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.dangerBd },
  confirmText: { color: colors.dangerFg, fontSize: 15, fontWeight: "600" },
  stage: { flex: 1, backgroundColor: "#0f172a" },
  count: { textAlign: "center", color: colors.muted, fontSize: 13.5, fontWeight: "700", paddingTop: 8 },
  actions: { padding: gutter, gap: 10 },
  formats: { flexDirection: "row", gap: 8 },
  flagLine: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap", padding: 10, borderRadius: 10, backgroundColor: colors.warnBg },
  flagText: { flex: 1, minWidth: 160, color: colors.warnFg, fontSize: 14 },
});
