// A question that needs a yes before something happens ("Delete chat?"),
// asked in a small card in the middle of the screen with Cancel and the
// action. The app's own, rather than Alert.alert: that does nothing in the
// browser build (react-native-web has no alert dialog), so a Delete behind it
// could neither be used there nor tested. The action's label is red when it
// destroys something.
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "@/lib/theme";
import { tap } from "./ui";

// The chat design's dangerText (#dc2626, 4.83:1 on white): red that is read
// as text. colors.danger (#ef4444) is for fills and dots.
const DANGER_TEXT = "#dc2626";

export function Confirm({ open, title, message, confirmLabel, destructive, onConfirm, onCancel }: {
  open: boolean; title: string; message?: string; confirmLabel: string; destructive?: boolean;
  onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={st.center}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Cancel" importantForAccessibility="no" />
        <View style={st.card} accessibilityViewIsModal accessibilityRole="alert" onAccessibilityEscape={onCancel}>
          <Text style={st.title} accessibilityRole="header">{title}</Text>
          {message ? <Text style={st.message}>{message}</Text> : null}
          <View style={st.buttons}>
            <Pressable onPress={() => { tap(); onCancel(); }} style={({ pressed }) => [st.btn, pressed && st.pressed]}
              accessibilityRole="button" accessibilityLabel="Cancel" testID="confirm-cancel">
              <Text style={st.cancel}>Cancel</Text>
            </Pressable>
            <Pressable onPress={() => { tap(); onConfirm(); }} style={({ pressed }) => [st.btn, pressed && st.pressed]}
              accessibilityRole="button" accessibilityLabel={confirmLabel} testID="confirm-ok">
              <Text style={[st.ok, destructive && { color: DANGER_TEXT }]}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, backgroundColor: "rgba(17,24,39,0.35)" },
  card: {
    width: "100%", maxWidth: 320, backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, paddingTop: 20, overflow: "hidden",
    shadowColor: "#111827", shadowOpacity: 0.12, shadowRadius: 30, shadowOffset: { width: 0, height: 10 }, elevation: 8,
  },
  title: { color: colors.navy, fontSize: 17, fontWeight: "600", textAlign: "center", paddingHorizontal: 20 },
  message: { color: colors.muted, fontSize: 14.5, lineHeight: 20, textAlign: "center", paddingHorizontal: 20, marginTop: 6 },
  buttons: { flexDirection: "row", marginTop: 18, borderTopWidth: 1, borderTopColor: colors.border },
  btn: { flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center" },
  pressed: { backgroundColor: colors.bg },
  cancel: { color: colors.text, fontSize: 16, fontWeight: "500" },
  ok: { color: colors.primary, fontSize: 16, fontWeight: "600" },
});
