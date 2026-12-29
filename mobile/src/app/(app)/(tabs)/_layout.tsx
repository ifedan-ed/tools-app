// The five tabs. The tab bar is drawn here with the now-recording bar directly
// above it (like a music player's mini bar), so a Scribe recording follows
// the person from tab to tab with nothing on the screen behind it. Both give
// way to the keyboard (tabBarHideOnKeyboard; the screen's header shows the
// recording pill meanwhile). Scribe's tab carries a number for transcripts
// ready to review and recordings that failed, or a small red dot while a
// recording runs and nothing else needs the person.
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { useIsFocused } from "expo-router";
import { BottomTabBar, Tabs } from "expo-router/js-tabs";

import { Icon, type IconName } from "@/components/Icon";
import { NowRecordingBar, setTabsFocused } from "@/components/NowRecordingBar";
import { useIsRecording } from "@/lib/recorder";
import { useBadgeCount } from "@/lib/scribe/store";
import { screenDrawn } from "@/lib/firstScreen";
import { colors } from "@/lib/theme";

const TABS: [string, string, IconName][] = [
  ["index", "Assistant", "brain"],
  ["scribe", "Scribe", "mic"],
  ["tools", "Tools", "steth"],
  ["resources", "Resources", "book"],
  ["more", "More", "menu"],
];

function ScribeIcon({ color }: { color: string }) {
  const recording = useIsRecording();
  const count = useBadgeCount();
  return (
    <View>
      <Icon name="mic" size={24} color={color} />
      {recording && !count ? <View style={st.dot} accessibilityLabel="Recording" /> : null}
    </View>
  );
}

export default function TabsLayout() {
  // The root dock (app/_layout.tsx) shows the bar on screens without a tab bar only.
  const focused = useIsFocused();
  useEffect(() => { setTabsFocused(focused); }, [focused]);
  // Only the number: the tabs re-render when it changes, not with every keystroke or recorder tick.
  const count = useBadgeCount();
  return (
    <Tabs
      tabBar={(props) => (
        // Laid out: the tabs are on screen, and the splash may go (lib/firstScreen).
        <View onLayout={screenDrawn}>
          <NowRecordingBar placement="tabs" />
          <BottomTabBar {...props} />
        </View>
      )}
      screenOptions={{
        headerShown: false,
        // The tab bar goes while the keyboard is up (chat spec 3.1): the box docks
        // above the keyboard with the room the bar took. The now-recording bar
        // drawn with it (tabBar above) goes too; the header's recording pill
        // stands in for it.
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        // The whole width: a folding iPhone's clock strip is empty down here, and keeping off it cut the tabs' names short.
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border, paddingHorizontal: 0 },
        tabBarLabelStyle: { fontSize: 11.5, fontWeight: "700" },
      }}
    >
      {TABS.map(([name, title, icon]) => (
        <Tabs.Screen key={name} name={name} options={{
          title,
          tabBarIcon: ({ color }) => (name === "scribe" ? <ScribeIcon color={String(color)} /> : <Icon name={icon} size={24} color={String(color)} />),
          ...(name === "scribe" && count ? { tabBarBadge: count, tabBarBadgeStyle: { backgroundColor: colors.danger } } : {}),
        }} />
      ))}
    </Tabs>
  );
}

const st = StyleSheet.create({
  dot: { position: "absolute", top: -1, right: -3, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger, borderWidth: 1.5, borderColor: colors.card },
});
