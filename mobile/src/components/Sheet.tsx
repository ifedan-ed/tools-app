// A panel that slides up over the screen, with its title and a close button,
// and a picker that opens one: a choice from a list too long for a row of
// pills (themes, session types), each option with what it is for.
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useState } from "react";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { colors } from "@/lib/theme";
import { Icon } from "./Icon";
import { KeyboardRoom } from "./KeyboardRoom";
import { tap } from "./ui";

export function Sheet({ open, title, onClose, children, tall, grabber, closeLabel, onDismiss, testID }: {
  open: boolean;
  /** The sheet's title, with a close button beside it; without one the
   * sheet has no title row (a menu), and the backdrop or a swipe closes it. */
  title?: string;
  onClose: () => void; children: ReactNode; tall?: boolean;
  /** A grabber bar at the top, as an iPhone draws on a sheet that can be swiped away. */
  grabber?: boolean;
  /** What the close button and the backdrop are called (default "Close <title>"). */
  closeLabel?: string;
  /** Called once the sheet has gone (iOS): a picker opened from it must wait for this. */
  onDismiss?: () => void;
  testID?: string;
}) {
  const { left, right } = useSafeAreaInsets();
  const close = closeLabel || (title ? `Close ${title}` : "Close menu");
  // The panel keeps clear of the phone's bottom edge (the home indicator)
  // through a safe-area provider of its own, measuring the whole screen: the
  // app's own safe area stops above the recording bar, and this opens over
  // everything; and an iPhone gives a view in a modal that slides up from
  // off screen no safe area, which left the last row on the home indicator.
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} onDismiss={onDismiss} statusBarTranslucent>
      <SafeAreaProvider>
        <Room>
          <Pressable style={st.backdrop} onPress={onClose} accessibilityLabel={close} />
          <SafeAreaView edges={{ bottom: "maximum" }} style={[st.panel, tall && { height: "88%" }, { paddingBottom: PANEL_BOTTOM, paddingLeft: left, paddingRight: right }]} testID={testID}>
            {grabber ? <View style={st.grabber} /> : null}
            {title ? (
              <View style={st.head}>
                <Text style={st.title} numberOfLines={1}>{title}</Text>
                <Pressable onPress={onClose} style={st.close} accessibilityRole="button" accessibilityLabel={close}>
                  <Icon name="x" size={22} />
                </Pressable>
              </View>
            ) : null}
            {children}
          </SafeAreaView>
        </Room>
      </SafeAreaProvider>
    </Modal>
  );
}

/** Space under a sheet's last row, the bottom edge's own when it is larger: 14 pt. */
const PANEL_BOTTOM = 14;

/** The sheet's room for the keyboard. With the keyboard up the bottom edge is
 * under it: the panel's padding for the edge, beyond its own 14 pt, goes down
 * behind the keyboard (a negative offset), so a field still sits 14 pt above
 * it, as before the panel kept clear of the edge. */
function Room({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return <KeyboardRoom offset={-Math.max(0, insets.bottom - PANEL_BOTTOM)}>{children}</KeyboardRoom>;
}

export type PickerOption = { value: string; name: string; about?: string };

/** A labelled row showing the current choice; tapping it lists the options. */
export function Picker({ label, value, options, onChange }: { label: string; value: string; options: PickerOption[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View style={{ gap: 6 }}>
      <Text style={st.label}>{label}</Text>
      <Pressable onPress={() => { tap(); setOpen(true); }} style={st.row} accessibilityRole="button" accessibilityLabel={`${label}: ${current?.name || "choose"}`}>
        <Text style={st.rowText} numberOfLines={1}>{current?.name || "Choose"}</Text>
        <Icon name="down" size={18} color={colors.muted} />
      </Pressable>
      <Sheet open={open} title={label} onClose={() => setOpen(false)} tall={options.length > 6}>
        <ScrollView contentContainerStyle={{ paddingVertical: 6, paddingBottom: 20 }}>
          {options.map((o) => {
            const on = o.value === value;
            return (
              <Pressable key={o.value || "-"} onPress={() => { tap(); onChange(o.value); setOpen(false); }}
                style={({ pressed }) => [st.option, on && st.optionOn, pressed && { backgroundColor: colors.bg }]}
                accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={o.name}>
                <View style={{ flex: 1 }}>
                  <Text style={[st.optionName, on && { color: colors.primary }]}>{o.name}</Text>
                  {o.about ? <Text style={st.optionAbout}>{o.about}</Text> : null}
                </View>
                {on ? <Icon name="check" size={20} color={colors.primary} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const st = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(17,24,39,0.45)" },
  grabber: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: "#d1d5db", marginTop: 6, marginBottom: 4 },
  panel: { backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "92%" },
  head: { flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 8, paddingTop: 10, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { flex: 1, color: colors.text, fontSize: 18, fontWeight: "800" },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  label: { color: colors.muted, fontSize: 13.5, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 12 },
  rowText: { flex: 1, color: colors.text, fontSize: 16 },
  option: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 12, paddingHorizontal: 18 },
  optionOn: { backgroundColor: colors.primarySoft },
  optionName: { color: colors.text, fontSize: 16, fontWeight: "700" },
  optionAbout: { color: colors.muted, fontSize: 13.5, lineHeight: 19, marginTop: 2 },
});
