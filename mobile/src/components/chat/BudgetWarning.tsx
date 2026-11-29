// The conversation-limit warning above the box, in the website's words
// (budget.ts): at 90% or more it is clamped to two lines with More (so it
// doesn't fill the screen with the keyboard up); at and over the limit it is
// shown in full. New chat starts one.
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/lib/theme";
import { tap } from "../ui";
import { budgetText, type BudgetLevel } from "./budget";

export function BudgetWarning({ level, onNewChat }: { level: BudgetLevel; onNewChat?: () => void }) {
  const [more, setMore] = useState(false);
  if (level === "none") return null;
  const clamp = level === "near" && !more;
  return (
    <View style={st.strip} accessibilityRole="alert" testID="budget-warning">
      <View style={{ flex: 1 }}>
        <Text style={st.text} numberOfLines={clamp ? 2 : undefined}>{budgetText(level)}</Text>
        {clamp ? (
          <Pressable onPress={() => { tap(); setMore(true); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="More">
            <Text style={st.more}>More</Text>
          </Pressable>
        ) : null}
      </View>
      {onNewChat ? (
        <Pressable onPress={() => { tap(); onNewChat(); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="New chat">
          <Text style={st.action}>New chat</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  strip: { flexDirection: "row", alignItems: "flex-start", gap: 10, marginBottom: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.warnBd, backgroundColor: colors.warnBg },
  text: { color: colors.warnFg, fontSize: 13.5, lineHeight: 19, fontWeight: "500" },
  more: { color: colors.warnFg, fontSize: 13.5, fontWeight: "700", marginTop: 2 },
  action: { color: colors.warnFg, fontSize: 13.5, fontWeight: "700", paddingTop: 1 },
});
