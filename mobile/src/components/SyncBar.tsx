// A thin bar under the status bar: "Offline · 3 changes waiting" or
// "Syncing 3 changes…"; nothing while no change is waiting. And a change the
// server refuses for good is said at once, in a toast; More lists it.
import { useEffect, useState, useSyncExternalStore } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useOnline } from "@/lib/net";
import { onChange, onRefused, pending } from "@/lib/outbox";
import { useToast } from "@/components/ui";
import { colors } from "@/lib/theme";

export function SyncBar() {
  const online = useOnline();
  const waiting = useSyncExternalStore(onChange, pending, pending);
  const insets = useSafeAreaInsets();
  const [late, setLate] = useState(false);
  const toast = useToast();
  useEffect(() => onRefused((r) => toast(`Not saved: ${r.what}. The server said: ${r.reason}. It's listed in More.`, { error: true })), [toast]);
  // Only mention syncing when it takes a moment, so a quick send doesn't flash.
  useEffect(() => {
    const t = setTimeout(() => setLate(waiting > 0), waiting > 0 ? 1500 : 0);
    return () => clearTimeout(t);
  }, [waiting]);
  if (!(waiting && late)) return null;
  const changes = `${waiting} change${waiting === 1 ? "" : "s"}`;
  const text = online ? `Syncing ${changes}…` : `Offline · ${changes} waiting to sync`;
  return (
    <View pointerEvents="none" style={[st.bar, { top: insets.top + 4 }, online ? st.syncing : st.offline]}>
      <Text style={[st.text, online ? { color: colors.primary } : { color: colors.warnFg }]}>{text}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  bar: { position: "absolute", alignSelf: "center", paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, borderWidth: 1, zIndex: 100 },
  offline: { backgroundColor: colors.warnBg, borderColor: colors.warnBd },
  syncing: { backgroundColor: colors.primarySoft, borderColor: "#bfdbfe" },
  text: { fontSize: 12.5, fontWeight: "700" },
});
