// SOAP Note: Full SOAP, Subjective or PICU (PATIENT INFO's "Generate"), and
// the website's Instructions (optional), sent as additionalInstructions.
import { Text, TextInput, View } from "react-native";

import { colors } from "@/lib/theme";
import { sc } from "../styles";
import type { TypeSection } from "./index";

export const soapSection: TypeSection = {
  body: ({ draft, edit }) => (
    <View style={sc.card}>
      <Text style={sc.title}>Instructions (optional)</Text>
      <TextInput style={[sc.box, { minHeight: 96 }]} value={draft.details?.soap?.instructions || ""} multiline
        onChangeText={(t) => edit((cur) => ({ details: { ...cur.details, soap: { ...(cur.details?.soap || {}), instructions: t } } }))}
        placeholder="e.g., 'Include assessment for otitis media', 'Add anticipatory guidance', 'Always include return precautions'"
        placeholderTextColor={colors.subtle} accessibilityLabel="Instructions (optional)" />
    </View>
  ),
  tools: (d) => ({ billing: { noteType: "soap", patientAge: d.patient.age }, nextcloudType: "soap-note" }),
};
