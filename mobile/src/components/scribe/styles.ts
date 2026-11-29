// The Scribe page's shared look: flat grouped cards (white, r14, a 1 px line
// border), the uppercase card captions, 48 pt fields, and the amber helper a
// required field shows until it is filled.
import { StyleSheet } from "react-native";

import { colors } from "@/lib/theme";

export const sc = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, padding: 14, gap: 10 },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  cap: { color: colors.muted, fontSize: 13, fontWeight: "800", letterSpacing: 0.6, textTransform: "uppercase" },
  capRight: { color: colors.subtle, fontSize: 12.5 },
  title: { color: colors.text, fontSize: 16.5, fontWeight: "800" },
  label: { color: colors.text, fontSize: 13.5, fontWeight: "700", marginBottom: -4 },
  field: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingHorizontal: 12, fontSize: 16, color: colors.text },
  fieldNeeded: { borderColor: colors.primary },
  box: { minHeight: 140, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 12, fontSize: 15.5, lineHeight: 22, color: colors.text, textAlignVertical: "top" },
  need: { color: colors.warnFg, fontSize: 12.5, fontWeight: "600", marginTop: -4 },
  meta: { color: colors.subtle, fontSize: 12.5 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 19 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 18 },
  sheetText: { color: colors.text, fontSize: 16, fontWeight: "600", flex: 1 },
  danger: { color: "#dc2626" },
});
