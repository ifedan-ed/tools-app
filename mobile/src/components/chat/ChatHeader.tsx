// The chat's header: ☰ for the chats, the title — "Assistant", the model
// when it isn't the default, ▾ when there is a choice — with the chat's name
// under it, the visit's recording pill while the keyboard is up, ⋯ for the
// chat (greyed until there is an answer), and ✎ for a new chat. No back
// arrow: the chat is the Assistant tab itself. A hairline appears under it
// only once the conversation scrolls beneath.
import type { Ref } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { RecordingPill } from "../RecordingPill";
import { tap } from "../ui";

export function ChatHeader({ drawerButtonRef, title, saveFailed, model, canChooseModel, hasAnswer, scrolled, showDrawerButton = true, onDrawer, onModel, onMore, onNew }: {
  /** ☰, for focus to come back to when the drawer closes. */
  drawerButtonRef?: Ref<View>;
  /** The chat's name (line 2); none for a new chat. */
  title?: string;
  saveFailed?: boolean;
  /** The model chosen, when it isn't the admin's default. */
  model?: string;
  canChooseModel: boolean;
  hasAnswer: boolean;
  scrolled: boolean;
  /** False beside a sidebar that is always shown (a wide window). */
  showDrawerButton?: boolean;
  onDrawer: () => void;
  onModel: () => void;
  onMore: () => void;
  onNew: () => void;
}) {
  const line2 = title || (saveFailed ? "New chat" : "");
  const label = `Assistant${model ? ` ${model}` : ""}`;
  return (
    <View style={[st.head, scrolled && st.line]}>
      {showDrawerButton ? (
        <Pressable ref={drawerButtonRef} onPress={() => { tap(); onDrawer(); }} style={st.btn} accessibilityRole="button" accessibilityLabel="Open chats" testID="open-chats">
          <Icon name="drawer" color={colors.ink} />
        </Pressable>
      ) : <View style={{ width: 8 }} />}
      <Pressable
        onPress={canChooseModel ? () => { tap(); onModel(); } : undefined}
        disabled={!canChooseModel}
        style={({ pressed }) => [st.titleBtn, pressed && canChooseModel && { backgroundColor: colors.fill }]}
        accessibilityRole={canChooseModel ? "button" : "header"}
        accessibilityLabel={canChooseModel ? `${label}, choose a model` : label}
        testID="chat-title"
      >
        <View style={st.line1}>
          <Text style={st.title} numberOfLines={1} maxFontSizeMultiplier={1.3}>Assistant</Text>
          {model ? <Text style={st.model} numberOfLines={1} maxFontSizeMultiplier={1.3}>{model}</Text> : null}
          {canChooseModel ? <Icon name="down" size={14} color={colors.muted} strokeWidth={2.6} /> : null}
        </View>
        {line2 ? (
          <Text style={st.sub} numberOfLines={1} maxFontSizeMultiplier={1.3} testID="chat-subtitle">
            {line2}
            {saveFailed ? <Text style={{ color: colors.dangerText }}> · Save failed</Text> : null}
          </Text>
        ) : null}
      </Pressable>
      <RecordingPill />
      <Pressable onPress={() => { tap(); onMore(); }} disabled={!hasAnswer} style={st.btn}
        accessibilityRole="button" accessibilityLabel="Chat options" accessibilityState={{ disabled: !hasAnswer }} testID="chat-more">
        <Icon name="more" color={hasAnswer ? colors.ink : colors.subtle} />
      </Pressable>
      <Pressable onPress={() => { tap(); onNew(); }} style={st.btn} accessibilityRole="button" accessibilityLabel="New chat" testID="new-chat">
        <Icon name="compose" color={colors.ink} />
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  head: { minHeight: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: 4, backgroundColor: colors.card },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
  btn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  titleBtn: { flex: 1, minWidth: 0, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 10, justifyContent: "center" },
  line1: { flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 },
  title: { flexShrink: 0, color: colors.ink, fontSize: 17, lineHeight: 21, fontWeight: "600" },
  model: { flexShrink: 1, color: colors.muted, fontSize: 15 },
  sub: { color: colors.muted, fontSize: 12.5, lineHeight: 16 },
});
