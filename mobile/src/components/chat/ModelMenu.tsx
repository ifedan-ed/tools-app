// The model menu, from the header's title: Default (the model the admin
// chose), then the other models the server allows. A tick marks the one in
// use; a tap chooses and closes; a tap outside closes. The choice is kept per
// account on this phone (lib/models.ts).
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { tap } from "../ui";

export function ModelMenu({ open, configured, choices, model, onChoose, onClose }: {
  open: boolean; configured: string; choices: string[]; model: string; onChoose: (model: string) => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close the model menu" />
      <View style={[st.card, { top: insets.top + 50, left: insets.left + 48 }]} accessibilityViewIsModal onAccessibilityEscape={onClose} testID="model-menu">
        <Text style={st.label}>Model</Text>
        <Row title="Default" sub={configured ? `${configured} · chosen by your admin` : "Chosen by your admin"} on={!model} onPress={() => onChoose("")} />
        {choices.length ? <Text style={[st.label, { marginTop: 4 }]}>Other models</Text> : null}
        {choices.map((m) => <Row key={m} title={m} on={model === m} onPress={() => onChoose(m)} />)}
      </View>
    </Modal>
  );
}

function Row({ title, sub, on, onPress }: { title: string; sub?: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [st.row, pressed && { backgroundColor: colors.fill }]}
      accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={sub ? `${title}, ${sub}` : title}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={st.rowTitle} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={st.rowSub} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {on ? <Icon name="check" size={20} color={colors.primary} strokeWidth={2.4} /> : null}
    </Pressable>
  );
}

const st = StyleSheet.create({
  card: {
    position: "absolute", left: 48, width: 280, maxWidth: "86%", backgroundColor: colors.card, borderRadius: 14, padding: 6,
    borderWidth: 1, borderColor: colors.hairline,
    shadowColor: "#111827", shadowOpacity: 0.12, shadowRadius: 30, shadowOffset: { width: 0, height: 10 }, elevation: 10,
  },
  label: { color: colors.muted, fontSize: 12.5, fontWeight: "600", paddingHorizontal: 10, paddingTop: 8, paddingBottom: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, paddingHorizontal: 10, borderRadius: 10 },
  rowTitle: { color: colors.ink, fontSize: 16 },
  rowSub: { color: colors.muted, fontSize: 13, marginTop: 1 },
});
