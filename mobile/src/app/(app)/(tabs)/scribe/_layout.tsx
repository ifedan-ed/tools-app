// The Scribe tab's own stack: the list (index) and each note's page
// (/scribe/<id>), with the tab bar staying under both — the Assistant is one
// tap away mid-visit, and the page is as it was left on coming back.
import { Stack } from "expo-router";

import { colors } from "@/lib/theme";

export default function ScribeLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: "slide_from_right" }} />;
}
