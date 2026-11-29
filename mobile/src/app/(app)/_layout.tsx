// Everything behind sign-in: the tabs, and the pages opened from them.
import { Stack } from "expo-router";

import { useTranscriptNotices } from "@/lib/notifications";
import { colors } from "@/lib/theme";

export const unstable_settings = { anchor: "(tabs)" };

export default function AppLayout() {
  // A recording transcribed while the app was away says so, and its
  // notification opens it (lib/notifications.ts).
  useTranscriptNotices();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: "slide_from_right" }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="record" options={{ gestureEnabled: false }} />
    </Stack>
  );
}
