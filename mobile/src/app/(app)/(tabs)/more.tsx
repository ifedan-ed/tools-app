// The account on this phone, Notes, approving a computer's sign-in, the web
// for everything else (admin and editing included: the app is the
// clinician's view only), and signing out.
import { useState, useSyncExternalStore } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import Constants from "expo-constants";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/components/Icon";
import { Button, tap, useToast } from "@/components/ui";
import { api, serverUrl } from "@/lib/api";
import { when } from "@/lib/format";
import { dismissRefused, onChange, pending, refused, waiting } from "@/lib/outbox";
import { useRecordings } from "@/lib/recordings";
import { useSession } from "@/lib/session";
import { colors, gutter, page } from "@/lib/theme";
import type { User } from "@/lib/types";

function Row({ icon, title, sub, onPress, inApp }: { icon: IconName; title: string; sub?: string; onPress: () => void; inApp?: boolean }) {
  return (
    <Pressable style={({ pressed }) => [st.row, pressed && { backgroundColor: colors.bg }]} onPress={() => { tap(); onPress(); }}>
      <Icon name={icon} size={22} color={colors.primary} />
      <View style={{ flex: 1 }}>
        <Text style={st.rowTitle}>{title}</Text>
        {sub ? <Text style={st.rowSub}>{sub}</Text> : null}
      </View>
      <Icon name={inApp ? "right" : "external"} size={18} color={colors.subtle} />
    </Pressable>
  );
}

export default function More() {
  const { signOut, server } = useSession();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api.get<{ user: User }>("/auth/me").then((r) => r.user) });
  const count = useSyncExternalStore(onChange, pending, pending);
  // Changes the server refused for good: listed until the person dismisses them.
  const notSaved = useSyncExternalStore(onChange, refused, refused);
  const toast = useToast();
  const recordings = useRecordings();
  const unsent = recordings.filter((r) => r.status !== "ready").length;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<"" | "here" | "everywhere">("");
  const leave = async (everywhere: boolean) => {
    setBusy(everywhere ? "everywhere" : "here");
    try { await signOut(everywhere); }
    catch (e: any) { setBusy(""); toast(`Not signed out everywhere: ${e?.message || "try again"}`, { error: true }); }
  };
  const u = me.data;
  const staff = u && (u.role === "admin" || u.role === "moderator");
  const loses = [count ? `${count} change${count === 1 ? "" : "s"} not yet sent` : "", recordings.length ? `${recordings.length} recording${recordings.length === 1 ? "" : "s"} on this phone${unsent ? ` (${unsent} not transcribed)` : ""}` : ""].filter(Boolean);

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ ...page, paddingBottom: 40 }}>
        <Text style={st.h1}>More</Text>
        <View style={st.card}>
          <View style={st.avatar}><Text style={st.avatarText}>{(u?.name || u?.email || "?").slice(0, 1).toUpperCase()}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={st.name}>{u?.name || u?.email || "Signed in"}</Text>
            {u?.email ? <Text style={st.email}>{u.email}</Text> : null}
            <Text style={st.server}>{server.replace(/^https?:\/\//, "")}</Text>
          </View>
        </View>

        <View style={st.list}>
          <Row icon="note" title="Notes" inApp onPress={() => router.push("/notes")} />
          <Row icon="devices" title="Approve a sign-in" sub="Sign a computer in with this phone" inApp onPress={() => router.push("/approve-signin")} />
          {staff ? <Row icon="gear" title="Admin and editing" onPress={() => Linking.openURL(serverUrl()).catch(() => {})} /> : null}
        </View>

        {count ? (
          <View style={st.waiting}>
            <Text style={st.waitTitle}>Waiting to sync</Text>
            {waiting().slice(0, 6).map((w, i) => <Text key={i} style={st.waitText}>•  {w.label || "Change"} · {when(w.at)}</Text>)}
            {count > 6 ? <Text style={st.waitText}>…and {count - 6} more</Text> : null}
          </View>
        ) : null}

        {notSaved.length ? (
          <View style={st.refused}>
            <Text style={st.refusedTitle}>Not saved</Text>
            {notSaved.map((r) => (
              <View key={r.id} style={st.refusedItem}>
                <Text style={st.refusedText}>{r.what} · {when(r.at)}</Text>
                <Text style={st.refusedReason}>The server refused it: {r.reason}</Text>
                <View style={st.refusedActions}>
                  {r.text ? (
                    <Button small label="Copy its text" icon="copy" onPress={() => {
                      Clipboard.setStringAsync(r.text || "").then(() => toast("Copied"), () => toast("Couldn't copy", { error: true }));
                    }} />
                  ) : null}
                  <Button small label="Dismiss" onPress={() => { dismissRefused(r.id); }} />
                </View>
              </View>
            ))}
          </View>
        ) : null}

        <View style={{ paddingHorizontal: gutter, marginTop: 22, gap: 10 }}>
          {confirm ? (
            <>
              {loses.length ? <Text style={st.warn}>Not synced yet, deleted on sign-out: {loses.join(", ")}</Text> : null}
              <Button kind="danger" label="Sign out of this phone" icon="logout" busy={busy === "here"} onPress={() => leave(false)} />
              <Button label="Sign out everywhere" icon="devices" busy={busy === "everywhere"} onPress={() => leave(true)} />
              <Text style={st.rowSub}>Everywhere: every phone and browser signed in to PedsHub Tools as you, this one too.</Text>
              <Button label="Cancel" onPress={() => setConfirm(false)} />
            </>
          ) : (
            <Button kind="danger" label="Sign out" icon="logout" onPress={() => setConfirm(true)} />
          )}
        </View>
        <Text style={st.version}>PedsHub Tools {Constants.expoConfig?.version || ""}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  h1: { color: colors.navy, fontSize: 28, fontWeight: "800", paddingHorizontal: gutter, paddingTop: 10, paddingBottom: 14 },
  card: { flexDirection: "row", alignItems: "center", gap: 14, marginHorizontal: gutter, padding: 16, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.primary, fontSize: 22, fontWeight: "800" },
  name: { color: colors.text, fontSize: 17, fontWeight: "800" },
  email: { color: colors.muted, fontSize: 14, marginTop: 1 },
  server: { color: colors.subtle, fontSize: 12.5, marginTop: 3 },
  list: { marginHorizontal: gutter, marginTop: 16, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.border },
  rowTitle: { color: colors.text, fontSize: 16, fontWeight: "700" },
  rowSub: { color: colors.muted, fontSize: 13.5, marginTop: 2 },
  waiting: { marginHorizontal: gutter, marginTop: 16, padding: 14, borderRadius: 14, backgroundColor: colors.warnBg, borderWidth: 1, borderColor: colors.warnBd, gap: 4 },
  waitTitle: { color: colors.warnFg, fontWeight: "800", fontSize: 15 },
  waitText: { color: colors.warnFg, fontSize: 14 },
  refused: { marginHorizontal: gutter, marginTop: 16, padding: 14, borderRadius: 14, backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.dangerBd, gap: 10 },
  refusedTitle: { color: colors.dangerFg, fontWeight: "800", fontSize: 15 },
  refusedItem: { gap: 4 },
  refusedText: { color: colors.text, fontSize: 14.5, fontWeight: "700" },
  refusedReason: { color: colors.dangerFg, fontSize: 14 },
  refusedActions: { flexDirection: "row", gap: 8, marginTop: 4 },
  warn: { color: colors.dangerFg, fontSize: 14.5, lineHeight: 20 },
  version: { color: colors.subtle, textAlign: "center", marginTop: 24, fontSize: 12.5 },
});
