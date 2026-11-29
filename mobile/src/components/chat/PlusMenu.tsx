// The + menu, a sheet with no title: Camera and Photos as two tiles ("4 of
// 4 photos" when full), then Export PDF ("Ask a question first" until there
// is an answer) and, for admins, Download transcript; then the "Return key sends" switch (this phone only,
// off by default). Size limits show only if a photo breaks one. A choice
// that opens something (the camera, the library, another sheet) waits until
// this sheet has gone: an iPhone won't open it over one still closing.
import { useRef } from "react";
import { Platform, Pressable, StyleSheet, Switch, Text, View } from "react-native";

import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { Sheet } from "../Sheet";
import { tap } from "../ui";
import { MenuRow, menuStyles } from "./MenuRow";
import type { MenuItem, PlusItemKey } from "./menus";

export function PlusMenu({ open, items, returnSends, onReturnSends, onChoose, onClose }: {
  open: boolean; items: (MenuItem & { key: PlusItemKey })[]; returnSends: boolean; onReturnSends: (on: boolean) => void;
  onChoose: (key: PlusItemKey) => void; onClose: () => void;
}) {
  const chosen = useRef<PlusItemKey | null>(null);
  const choose = (key: PlusItemKey) => {
    onClose();
    if (Platform.OS === "ios") chosen.current = key;
    else onChoose(key);
  };
  const tiles = items.filter((i) => i.key === "camera" || i.key === "photos");
  const rows = items.filter((i) => i.key !== "camera" && i.key !== "photos" && i.key !== "returnSends");
  const toggle = items.find((i) => i.key === "returnSends");
  return (
    <Sheet open={open} onClose={onClose} grabber closeLabel="Close the menu" testID="plus-menu"
      onDismiss={() => { const key = chosen.current; chosen.current = null; if (key) onChoose(key); }}>
      <View style={st.tiles}>
        {tiles.map((t) => (
          <Pressable key={t.key} onPress={() => { tap(); choose(t.key); }} disabled={t.disabled}
            style={({ pressed }) => [st.tile, pressed && { backgroundColor: colors.strong }]}
            accessibilityRole="button" accessibilityLabel={t.label} accessibilityHint={t.sub} accessibilityState={{ disabled: !!t.disabled }} testID={`plus-${t.key}`}>
            <Icon name={t.icon} size={24} color={t.disabled ? colors.subtle : colors.ink} />
            <Text style={[st.tileText, t.disabled && { color: colors.muted }]}>{t.sub || t.label}</Text>
          </Pressable>
        ))}
      </View>
      {rows.map((item) => <MenuRow key={item.key} item={item} onPress={() => choose(item.key)} />)}
      {toggle ? (
        <>
          <View style={menuStyles.rule} />
          <Pressable onPress={() => { tap(); onReturnSends(!returnSends); }} style={st.switchRow}
            accessibilityRole="switch" accessibilityLabel={toggle.label} accessibilityHint={toggle.sub} accessibilityState={{ checked: returnSends }} testID="plus-returnSends">
            <View style={{ flex: 1 }}>
              <Text style={st.switchLabel}>{toggle.label}</Text>
              <Text style={st.switchSub}>{toggle.sub}</Text>
            </View>
            <Switch value={returnSends} onValueChange={(v) => { tap(); onReturnSends(v); }} trackColor={{ true: colors.primary, false: colors.strong }}
              accessibilityElementsHidden importantForAccessibility="no" />
          </Pressable>
        </>
      ) : null}
    </Sheet>
  );
}

const st = StyleSheet.create({
  tiles: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 },
  tile: { flex: 1, minHeight: 84, borderRadius: 16, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", gap: 8 },
  tileText: { color: colors.ink, fontSize: 14, fontWeight: "600" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 16 },
  switchLabel: { color: colors.ink, fontSize: 16, fontWeight: "500" },
  switchSub: { color: colors.muted, fontSize: 13, marginTop: 1 },
});
