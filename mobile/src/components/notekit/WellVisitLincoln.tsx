// Lincoln Well-Child Quick Reference, as the website's Well Visit tab has
// it (public/components/wellvisit.html #wv-lincoln-reference): a fixed
// quick reference, not generated or fetched — the same four cards.
import { StyleSheet, Text, View } from "react-native";

import { CARDS } from "@/lib/notekit/lincoln";
import { colors } from "@/lib/theme";

export function WellVisitLincoln() {
  return (
    <View style={{ gap: 12 }}>
      {CARDS.map((card) => (
        <View key={card.title} style={st.card}>
          <Text style={st.title}>{card.title}</Text>
          {card.items.map(([label, text], i) => (
            <Text key={i} style={st.item}>•  <Text style={st.label}>{label}:</Text> {text}</Text>
          ))}
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 },
  title: { color: colors.text, fontSize: 16, fontWeight: "800" },
  item: { color: colors.text, fontSize: 14, lineHeight: 20 },
  label: { fontWeight: "700" },
});
