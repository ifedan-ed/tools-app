// "Choose a note": the website's eight types in its sidebar's groups and
// order (Encounters, Notes), each with what it makes. Dictation HPI and SOAP
// Note show their sub-choices on the row, so "SOAP Note · PICU" is two taps
// from the launcher: a row picks the type with its remembered sub-choice, a
// sub-choice picks both; either closes the sheet.
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { GROUPS, NOTE_TYPES, variantOf, type TypeId } from "@/lib/noteTypes";
import { colors } from "@/lib/theme";
import { Icon } from "../Icon";
import { Sheet } from "../Sheet";
import { Segmented, tap } from "../ui";
import { TypeTile } from "./TypeTile";

export function NoteTypeSheet({ open, onClose, current, variants, onChoose, only, title = "Choose a note" }: {
  open: boolean; onClose: () => void; current?: TypeId | null; variants?: Partial<Record<TypeId, string>>;
  onChoose: (type: TypeId, variant?: string) => void; only?: (type: TypeId) => boolean; title?: string;
}) {
  const choose = (type: TypeId, variant?: string) => { onChoose(type, variant); onClose(); };
  return (
    <Sheet open={open} title={title} tall onClose={onClose}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
        {GROUPS.map((g) => {
          const types = NOTE_TYPES.filter((t) => t.group === g && (!only || only(t.id)));
          if (!types.length) return null;
          return (
            <View key={g}>
              <Text style={st.group}>{g}</Text>
              {types.map((t) => {
                const on = t.id === current;
                const v = variantOf(t.id, variants?.[t.id]);
                return (
                  <View key={t.id} style={st.row}>
                    <Pressable onPress={() => { tap(); choose(t.id, v); }} style={st.main} accessibilityRole="button" accessibilityState={{ selected: on }}
                      accessibilityLabel={t.name} testID={`note-type-${t.id}`}>
                      <TypeTile type={t.id} />
                      <View style={{ flex: 1 }}>
                        <Text style={st.name}>{t.name}</Text>
                        <Text style={st.about} numberOfLines={2}>{t.about}</Text>
                      </View>
                      {on ? <Icon name="check" size={22} color={colors.primary} /> : null}
                    </Pressable>
                    {t.variants ? (
                      <Segmented value={on ? v || "" : ""} onChange={(id) => choose(t.id, id)} options={t.variants.map((x) => [x.id, x.label, `${t.name}, ${x.full}`])} style={st.seg} compact />
                    ) : null}
                  </View>
                );
              })}
            </View>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}

const st = StyleSheet.create({
  group: { color: colors.muted, fontSize: 13, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase", paddingHorizontal: 18, paddingTop: 16, paddingBottom: 6 },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingBottom: 10 },
  main: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingHorizontal: 18, paddingTop: 10 },
  name: { color: colors.text, fontSize: 16, fontWeight: "700" },
  about: { color: colors.muted, fontSize: 13.5, lineHeight: 18, marginTop: 2 },
  seg: { marginLeft: 70, marginRight: 18, marginTop: 8 },
});
