// Scribe: one list of encounters with the launcher docked at the bottom.
// Choose the note (the website's eight types, its names and groups), then its
// capture button — one tap makes the note, starts the recorder and opens the
// note's page — or Paste or type. The list puts what is in progress first, in
// the order the person needs it, then every saved encounter (made here or on
// the website, all eight types) by day (lib/scribe/groups.ts); Search finds
// one by its label, its note or its type; the gear beside it opens Settings
// (the More tab for now). A tap opens a note's page; a long
// press, its menu. Pull to refresh reads the list again and sends anything
// waiting. Under the list, when the server holds any, the Audio Backups row
// (recordings kept 24 hours; scribe/backups.tsx). While the now-recording bar
// has something to show, it is the launcher's second row (Launcher.tsx).
import { useEffect, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Icon } from "@/components/Icon";
import { setLauncherHoldsBar } from "@/components/NowRecordingBar";
import { Launcher } from "@/components/scribe/Launcher";
import { ListRow } from "@/components/scribe/ListRow";
import { RowMenu } from "@/components/scribe/RowMenu";
import { Chip, Empty, ErrorBox, haptic, tap, useToast } from "@/components/ui";
import { NotYet } from "@/components/Skeleton";
import { useOnline } from "@/lib/net";
import { NOTE_TYPES, setNoteChoice, type TypeId } from "@/lib/noteTypes";
import { savedEncounters } from "@/lib/notekit/requests";
import { processRecordings, retryRecording } from "@/lib/recordings";
import { listBackups } from "@/lib/scribe/backups";
import { startCapture } from "@/lib/scribe/capture";
import { getDraft, newDraft } from "@/lib/scribe/drafts";
import { buildList, retentionDays, type Row } from "@/lib/scribe/groups";
import { notePage } from "@/lib/scribe/routes";
import { draftForEncounter, saveNow, saveWaiting } from "@/lib/scribe/save";
import { useScribeItems } from "@/lib/scribe/store";
import { colors, gutter, page } from "@/lib/theme";

export default function Scribe() {
  const toast = useToast();
  const qc = useQueryClient();
  const online = useOnline();
  const items = useScribeItems();
  const encounters = useQuery({ queryKey: ["encounters"], queryFn: () => savedEncounters().then((r) => r.encounters || []) });
  const backups = useQuery({ queryKey: ["audio-backups"], queryFn: listBackups, enabled: online });
  const backupCount = backups.data?.length || 0;
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [type, setType] = useState<TypeId | null>(null);
  const [all, setAll] = useState(false);
  const [menu, setMenu] = useState<Row | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // On screen and not searching: the launcher draws the now-recording bar as its second row, and the
  // tabs' copy above the tab bar stays away (one raised element on this screen).
  const focused = useIsFocused();
  const holdsBar = focused && !searching;
  useEffect(() => { setLauncherHoldsBar(holdsBar); return () => setLauncherHoldsBar(false); }, [holdsBar]);

  const list = useMemo(() => buildList({
    items, encounters: encounters.data || [], query: searching ? query : "", type: searching ? type : null, all: all || searching,
  }), [items, encounters.data, searching, query, type, all]);
  const empty = !list.inProgress.length && !list.groups.length;

  const open = (r: Row) => router.push(notePage(r.draftId || `enc-${r.encounterId}`) as any);
  const capture = async (t: TypeId, variant?: string) => {
    setNoteChoice(t, variant);
    const { draft, started } = await startCapture(t, variant);
    if (started) haptic("start");
    router.push(notePage(draft.id) as any);
  };
  const typeIt = (t: TypeId, variant?: string) => {
    const d = newDraft(t, variant);
    router.push({ pathname: notePage(d.id) as any, params: { focus: "transcript" } });
  };
  // Hospital Course and Chart Review are written from earlier notes: a new note's page, its documents to fill in.
  const fresh = (t: TypeId) => {
    setNoteChoice(t);
    router.push(notePage(newDraft(t).id) as any);
  };
  const another = async (r: Row, t: TypeId, variant?: string) => {
    const from = r.draftId ? getDraft(r.draftId) : r.encounterId ? await draftForEncounter(r.encounterId).catch(() => undefined) : undefined;
    if (!from) { toast("That encounter couldn't be opened", { error: true }); return; }
    const d = newDraft(t, variant, { transcript: from.transcript, patient: { ...from.patient }, opened: true, dirty: true });
    router.push(notePage(d.id) as any);
    saveNow(d.id);
  };
  const refresh = async () => {
    setRefreshing(true);
    processRecordings();
    saveWaiting();
    await Promise.all([encounters.refetch(), online ? backups.refetch() : null].map((p) => Promise.resolve(p).catch(() => {})));
    setRefreshing(false);
  };
  const cancelSearch = () => { setSearching(false); setQuery(""); setType(null); };

  const section = (title: string, rows: Row[]) => (
    <View key={title}>
      <Text style={st.group}>{title}</Text>
      <View style={st.card}>
        {rows.map((r, i) => (
          <ListRow key={r.key} row={r} first={i === 0} onOpen={() => open(r)} onMenu={() => setMenu(r)}
            onRetry={r.item?.state.k === "failed" ? () => retryRecording((r.item!.state as any).recId) : undefined} />
        ))}
      </View>
    </View>
  );

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={st.screen}>
      {searching ? (
        <View>
          <View style={st.searchRow}>
            <View style={st.searchField}>
              <Icon name="search" size={20} color={colors.muted} />
              <TextInput style={st.searchInput} value={query} onChangeText={setQuery} autoFocus placeholder="Search saved encounters..."
                placeholderTextColor={colors.subtle} accessibilityLabel="Search saved encounters" returnKeyType="search" />
            </View>
            <Pressable onPress={() => { tap(); cancelSearch(); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancel">
              <Text style={st.cancel}>Cancel</Text>
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.chips} style={{ flexGrow: 0 }}>
            <Chip label="All" on={!type} onPress={() => setType(null)} />
            {NOTE_TYPES.map((t) => <Chip key={t.id} label={t.name} on={type === t.id} onPress={() => setType(type === t.id ? null : t.id)} />)}
          </ScrollView>
        </View>
      ) : (
        <View style={st.titleRow}>
          <Text style={st.h1} accessibilityRole="header">Scribe</Text>
          <Pressable onPress={() => { tap(); setSearching(true); }} style={st.round} accessibilityRole="button" accessibilityLabel="Search saved encounters">
            <Icon name="search" size={22} color={colors.text} />
          </Pressable>
          {/* Settings: the More tab, where the app's settings are until their own screens land. */}
          <Pressable onPress={() => { tap(); router.navigate("/more"); }} style={st.round} accessibilityRole="button" accessibilityLabel="Settings">
            <Icon name="gear" size={22} color={colors.text} />
          </Pressable>
        </View>
      )}
      <ScrollView contentContainerStyle={st.body} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
        {!online ? (
          <View style={st.offline}>
            <Text style={st.offlineText}>Offline — recordings stay on this phone and transcribe when you&apos;re back.</Text>
          </View>
        ) : null}
        {list.inProgress.length ? section("In progress", list.inProgress) : null}
        {list.groups.map((g) => section(g.title, g.rows))}
        {list.hidden > 0 ? (
          <Pressable onPress={() => { tap(); setAll(true); }} style={st.showAll} accessibilityRole="button" accessibilityLabel={`Show all (${list.total})`}>
            <Text style={st.showAllText}>Show all ({list.total})</Text>
          </Pressable>
        ) : null}
        {backupCount && !searching ? (
          <Pressable onPress={() => { tap(); router.push("/scribe/backups" as any); }} style={[st.card, st.backups]} testID="audio-backups-row"
            accessibilityRole="button" accessibilityLabel={`Audio Backups, ${backupCount} from the last 24 hours`}>
            <Icon name="download" size={22} color={colors.muted} />
            <Text style={st.backupsText}>Audio Backups · {backupCount} from the last 24 hours</Text>
            <Icon name="right" size={18} color={colors.subtle} />
          </Pressable>
        ) : null}
        {empty ? (
          searching ? (
            <Empty icon="search" title={query.trim() ? `No encounters match ‘${query.trim()}’` : "No encounters of this type"} />
          ) : encounters.data === undefined ? (
            // Not known yet (nothing saved on the phone, the server not
            // answered, or offline): "No encounters yet" would be untrue.
            encounters.error ? <ErrorBox message={(encounters.error as Error).message} onRetry={() => encounters.refetch()} /> : <NotYet paused={encounters.fetchStatus === "paused"} inset={false} rows={4} />
          ) : (
            <Empty icon="mic" title="No encounters yet" text="Choose a note below and start. Encounters you save on the website show up here too." />
          )
        ) : null}
        {!empty ? (
          <Text style={st.foot}>Same list as Saved Encounters on the website. Each is deleted automatically after {retentionDays(encounters.data || [])} days.</Text>
        ) : null}
      </ScrollView>
      {searching ? null : <Launcher onCapture={capture} onType={typeIt} onNew={fresh} holdsBar={holdsBar} />}
      <RowMenu row={menu} onClose={() => setMenu(null)} onOpen={open} onAnother={another}
        onChanged={() => qc.invalidateQueries({ queryKey: ["encounters"] })} />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  titleRow: { ...page, height: 52, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: gutter },
  h1: { flex: 1, color: colors.navy, fontSize: 28, fontWeight: "800", letterSpacing: -0.4 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  searchRow: { ...page, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: gutter, paddingTop: 6, paddingBottom: 8 },
  searchField: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, height: 44, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 12 },
  searchInput: { flex: 1, height: 42, fontSize: 16, color: colors.text },
  cancel: { color: colors.primary, fontSize: 16, fontWeight: "700" },
  chips: { gap: 8, paddingHorizontal: gutter, paddingBottom: 6 },
  body: { ...page, paddingBottom: 24 },
  group: { color: colors.muted, fontSize: 13, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase", paddingHorizontal: gutter, paddingTop: 18, paddingBottom: 8 },
  card: { marginHorizontal: gutter, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: "hidden" },
  offline: { margin: gutter, marginBottom: 0, padding: 12, borderRadius: 12, backgroundColor: colors.warnBg },
  offlineText: { color: colors.warnFg, fontSize: 14, fontWeight: "600", lineHeight: 19 },
  showAll: { marginHorizontal: gutter, marginTop: 12, minHeight: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card },
  showAllText: { color: colors.primary, fontSize: 15, fontWeight: "700" },
  backups: { marginTop: 18, minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14 },
  backupsText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: "600" },
  foot: { color: colors.subtle, fontSize: 12.5, lineHeight: 18, paddingHorizontal: gutter, paddingTop: 12 },
});
