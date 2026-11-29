// One row of a chat menu sheet: a 22 pt icon, the label (16/500), and an
// optional second line; red for Delete, greyed when it can't be used yet.
import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { tap } from "../ui";
import type { MenuItem } from "./menus";

export function MenuRow({ item, onPress }: { item: MenuItem; onPress: () => void }) {
  const tint = item.disabled ? colors.subtle : item.danger ? colors.dangerText : colors.ink;
  return (
    <Pressable
      onPress={() => { tap(); onPress(); }}
      disabled={item.disabled}
      style={({ pressed }) => [st.row, pressed && { backgroundColor: colors.fill }]}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      accessibilityHint={item.sub}
      accessibilityState={{ disabled: !!item.disabled }}
      testID={`menu-${item.key}`}
    >
      <Icon name={item.icon} size={22} color={tint} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[st.label, { color: item.disabled ? colors.muted : item.danger ? colors.dangerText : colors.ink }]} numberOfLines={1}>{item.label}</Text>
        {item.sub ? <Text style={st.sub} numberOfLines={1}>{item.sub}</Text> : null}
      </View>
    </Pressable>
  );
}

/** A sheet's one-line heading (the chat's name). */
export function MenuTitle({ text }: { text: string }) {
  return <Text style={st.title} numberOfLines={1} accessibilityRole="header">{text}</Text>;
}

export const menuStyles = StyleSheet.create({
  rule: { height: 1, backgroundColor: colors.hairline, marginVertical: 6, marginHorizontal: 16 },
});

const st = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 16 },
  label: { fontSize: 16, fontWeight: "500" },
  sub: { color: colors.muted, fontSize: 13, marginTop: 1 },
  title: { minHeight: 48, paddingHorizontal: 16, paddingTop: 14, color: colors.muted, fontSize: 15, fontWeight: "600" },
});
