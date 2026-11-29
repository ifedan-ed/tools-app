// A round white button, centred 12 pt above the box, shown while the
// conversation is scrolled more than 200 pt above its end (MessageList's
// JUMP_AFTER_PT). A tap scrolls to the end.
import { Pressable, StyleSheet } from "react-native";

import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { tap } from "../ui";

export function JumpToBottom({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} hitSlop={4} style={st.btn} accessibilityRole="button" accessibilityLabel="Jump to the bottom" testID="jump-to-bottom">
      <Icon name="down" size={20} color={colors.ink} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  btn: {
    position: "absolute", bottom: 12, alignSelf: "center", width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.hairline,
    shadowColor: "#111827", shadowOpacity: 0.12, shadowRadius: 30, shadowOffset: { width: 0, height: 10 }, elevation: 6,
  },
});
