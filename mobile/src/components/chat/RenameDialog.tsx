// Rename chat: a centred dialog with the name in a field, selected, and
// Cancel / Save. The name is kept whole, however long: the server keeps a
// renamed chat's title whole (cleanSavedChatTitle), and nothing here cuts it.
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { colors } from "@/lib/theme";
import { KeyboardRoom } from "../KeyboardRoom";
import { tap } from "../ui";

export function RenameDialog({ open, initial, onSave, onCancel }: {
  open: boolean; initial: string; onSave: (title: string) => void; onCancel: () => void;
}) {
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      {/* Mounted afresh each time it opens, so the field starts from the chat's name. */}
      {open ? <Body initial={initial} onSave={onSave} onCancel={onCancel} /> : null}
    </Modal>
  );
}

function Body({ initial, onSave, onCancel }: { initial: string; onSave: (title: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  const clean = name.trim();
  const save = () => { if (clean) onSave(clean); };
  return (
    <KeyboardRoom>
      <View style={st.center}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Cancel" importantForAccessibility="no" />
        <View style={st.card} accessibilityViewIsModal onAccessibilityEscape={onCancel}>
          <Text style={st.title} accessibilityRole="header">Rename chat</Text>
          <TextInput
            style={st.input}
            value={name}
            onChangeText={setName}
            autoFocus
            selectTextOnFocus
            returnKeyType="done"
            onSubmitEditing={save}
            accessibilityLabel="Chat name"
            placeholder="Chat name"
            placeholderTextColor={colors.muted}
          />
          <View style={st.buttons}>
            <Pressable onPress={() => { tap(); onCancel(); }} style={({ pressed }) => [st.btn, pressed && st.pressed]} accessibilityRole="button" accessibilityLabel="Cancel">
              <Text style={st.cancel}>Cancel</Text>
            </Pressable>
            <Pressable onPress={() => { tap(); save(); }} disabled={!clean} style={({ pressed }) => [st.btn, pressed && st.pressed]}
              accessibilityRole="button" accessibilityLabel="Save" accessibilityState={{ disabled: !clean }}>
              <Text style={[st.save, !clean && { color: colors.subtle }]}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </KeyboardRoom>
  );
}

const st = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, backgroundColor: "rgba(17,24,39,0.35)" },
  card: {
    width: "100%", maxWidth: 340, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.hairline, paddingTop: 20, overflow: "hidden",
    shadowColor: "#111827", shadowOpacity: 0.12, shadowRadius: 30, shadowOffset: { width: 0, height: 10 }, elevation: 8,
  },
  title: { color: colors.ink, fontSize: 17, fontWeight: "600", textAlign: "center" },
  input: { marginHorizontal: 16, marginTop: 14, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.hairline, paddingHorizontal: 12, fontSize: 16, color: colors.ink },
  buttons: { flexDirection: "row", marginTop: 18, borderTopWidth: 1, borderTopColor: colors.hairline },
  btn: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center" },
  pressed: { backgroundColor: colors.fill },
  cancel: { color: colors.text, fontSize: 16, fontWeight: "500" },
  save: { color: colors.primary, fontSize: 16, fontWeight: "600" },
});
