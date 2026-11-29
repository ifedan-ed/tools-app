// A note type's tile: its icon in blue on a pale blue square. Every type gets
// the same colours — colour in Scribe says state, never type.
import { StyleSheet, View } from "react-native";

import { noteType } from "@/lib/noteTypes";
import { colors } from "@/lib/theme";
import { Icon } from "../Icon";

export function TypeTile({ type, size = 40 }: { type: string; size?: number }) {
  const icon = noteType(type).icon;
  return (
    <View style={[st.tile, { width: size, height: size, borderRadius: size >= 40 ? 12 : 10 }]}>
      <Icon name={icon} size={size >= 40 ? 22 : 18} color={colors.primary} />
    </View>
  );
}

const st = StyleSheet.create({
  tile: { backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" },
});
