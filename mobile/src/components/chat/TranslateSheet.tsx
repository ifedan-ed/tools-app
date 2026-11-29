// Translate to: "Show original" first when the message is already
// translated, then Recent (the last 3 languages used on this phone), then
// the server's languages in the website's order, by their own names
// (Español, Français, 中文, العربية…). A tap translates in place; the provider
// is the admin's setting.
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text } from "react-native";

import { TRANSLATE_NAMES } from "@/lib/notekit/requests";
import { colors } from "@/lib/theme";
import { recentLanguages } from "@/lib/translate";
import { Icon } from "../Icon";
import { Sheet } from "../Sheet";
import { tap } from "../ui";

export function TranslateSheet({ open, languages, current, onPick, onShowOriginal, onClose }: {
  open: boolean; languages: string[]; current?: string; onPick: (code: string) => void; onShowOriginal: () => void; onClose: () => void;
}) {
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    recentLanguages().then((list) => { if (live) setRecent(list); });
    return () => { live = false; };
  }, [open]);
  const shownRecent = recent.filter((c) => languages.includes(c));
  const row = (code: string, key: string) => (
    <Pressable key={key} onPress={() => { tap(); onPick(code); }} style={({ pressed }) => [st.row, pressed && { backgroundColor: colors.fill }]}
      accessibilityRole="button" accessibilityLabel={TRANSLATE_NAMES[code] || code} accessibilityState={{ selected: current === code }}>
      <Text style={st.rowText}>{TRANSLATE_NAMES[code] || code}</Text>
      {current === code ? <Icon name="check" size={20} color={colors.primary} /> : null}
    </Pressable>
  );
  return (
    <Sheet open={open} title="Translate to" onClose={onClose} tall={languages.length > 6} testID="translate-sheet">
      <ScrollView contentContainerStyle={{ paddingBottom: 20 }}>
        {current ? (
          <Pressable onPress={() => { tap(); onShowOriginal(); }} style={({ pressed }) => [st.row, pressed && { backgroundColor: colors.fill }]} accessibilityRole="button" accessibilityLabel="Show original">
            <Text style={[st.rowText, { color: colors.primary, fontWeight: "600" }]}>Show original</Text>
          </Pressable>
        ) : null}
        {shownRecent.length ? <Text style={st.label}>Recent</Text> : null}
        {shownRecent.map((code) => row(code, `recent-${code}`))}
        {languages.length ? <Text style={st.label}>Languages</Text> : null}
        {languages.map((code) => row(code, code))}
        {!languages.length ? <Text style={st.empty}>No languages available for this provider.</Text> : null}
      </ScrollView>
    </Sheet>
  );
}

const st = StyleSheet.create({
  label: { color: colors.muted, fontSize: 13, fontWeight: "600", paddingHorizontal: 18, paddingTop: 14, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", minHeight: 48, paddingHorizontal: 18 },
  rowText: { flex: 1, color: colors.ink, fontSize: 16 },
  empty: { color: colors.muted, fontSize: 14.5, padding: 18 },
});
