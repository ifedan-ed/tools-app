// "My files" under Draw on: the person's own files that are ready, ticked to
// be drawn on (sent as `uploads`). A file still being read shows as such and
// cannot be ticked; with none uploaded, the way to My files.
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";

import { colors } from "@/lib/theme";
import { MAX_CHOSEN_UPLOADS } from "@/lib/resources";
import { isBusy, listUploads, statusLine, UPLOADS_KEY } from "@/lib/uploads";
import { Icon } from "./Icon";
import { tap } from "./ui";

export function ChooseFiles({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const q = useQuery({
    queryKey: UPLOADS_KEY,
    queryFn: listUploads,
    refetchInterval: (query) => ((query.state.data?.uploads || []).some(isBusy) ? 3000 : false),
  });
  // The server without the uploads group (it answers 404): nothing to offer.
  if (q.error && !q.data) return null;
  const shown = (q.data?.uploads || []).filter((u) => u.status !== "failed");
  const full = value.length >= MAX_CHOSEN_UPLOADS;
  return (
    <View style={{ gap: 4 }}>
      <Text style={st.label}>My files</Text>
      {shown.map((u) => {
        const ready = u.status === "ready";
        const on = value.includes(u.id);
        const can = ready && (on || !full);
        return (
          <Pressable key={u.id} disabled={!can} onPress={() => { tap(); onChange(on ? value.filter((id) => id !== u.id) : [...value, u.id]); }}
            style={[st.row, !can && { opacity: 0.5 }]} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !can }}
            accessibilityLabel={u.name}>
            <View style={[st.box, on && st.boxOn]}>{on ? <Icon name="check" size={16} color="#ffffff" strokeWidth={3} /> : null}</View>
            <View style={{ flex: 1 }}>
              <Text style={st.text} numberOfLines={1}>{u.name}</Text>
              {!ready ? <Text style={st.meta}>{statusLine(u)}</Text> : null}
            </View>
          </Pressable>
        );
      })}
      {full ? <Text style={st.meta}>At most {MAX_CHOSEN_UPLOADS} files for one resource.</Text> : null}
      <Pressable onPress={() => router.push("/resources/files")} style={st.link} accessibilityRole="link" accessibilityLabel="Upload or manage my files">
        <Icon name="upload" size={18} color={colors.primary} />
        <Text style={st.linkText}>{shown.length ? "Upload or manage my files" : "Upload your own files to draw on"}</Text>
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  label: { color: colors.muted, fontSize: 13.5, fontWeight: "700", marginBottom: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center", backgroundColor: colors.card },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  text: { color: colors.text, fontSize: 16 },
  meta: { color: colors.muted, fontSize: 13 },
  link: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 40 },
  linkText: { color: colors.primary, fontSize: 15, fontWeight: "600" },
});
