// The Resources tab's own stack: My Resources (index), and a resource's pages
// (/resources/<id>), New (/resources/new) and My files (/resources/files)
// pushed over it with a back arrow, the tab bar staying under them as in
// Scribe. A link straight to a resource still has the list behind it.
import { Stack } from "expo-router";

import { colors } from "@/lib/theme";

export const unstable_settings = { initialRouteName: "index" };

export default function ResourcesLayout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: "slide_from_right" }} />;
}
