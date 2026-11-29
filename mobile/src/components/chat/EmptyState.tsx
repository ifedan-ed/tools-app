// A new chat: the app's icon and a greeting ("Good afternoon, Maya"), and
// directly above the box, three label-only starter pills — the website's
// count and look, from /clinical-assistant/examples through the shared
// pickExamples(3), with the website's static sets when there are none. They
// stay for as long as the chat is empty, whatever the box holds (text typed,
// a draft kept from before, photos), as on the website and in PedsHub's AI
// Mode. A tap asks its full question at once, on its own: whatever is in the
// box stays there, unsent (ChatScreen's askStarter).
//
// The greeting sits in a vertical scroll view so that, with the keyboard up,
// a tap on it or a drag puts the keyboard away (a plain view would leave it
// up, and the tab bar hidden with it). It scrolls only when the greeting
// doesn't fit (large text on a short screen).
import { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SvgXml } from "react-native-svg";

import { greeting } from "@/lib/greeting";
import { colors } from "@/lib/theme";
import type { Example } from "@/lib/types";
import { tap } from "../ui";
import { APP_ICON_SVG } from "./appIcon";
import { scrollerTouched } from "./edgeSwipe";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Shared = require("../../shared/assistantData.js") as { pickExamples(n: number, examples?: Example[] | null): Example[] };

/** How many starters: 3, as on the website. */
export const STARTERS = 3;

export function EmptyState({ name, examples, chatKey, onAsk }: {
  name?: string | null; examples?: Example[]; chatKey: string; onAsk: (prompt: string) => void;
}) {
  // Picked once per new chat (and when the server's examples arrive).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const starters = useMemo(() => Shared.pickExamples(STARTERS, examples || []), [examples, chatKey]);
  const [offset, setOffset] = useState(0);
  return (
    <View style={st.wrap} testID="empty-state">
      <ScrollView style={st.greetingArea} contentContainerStyle={st.center} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <SvgXml xml={APP_ICON_SVG} width={32} height={32} accessibilityLabel="PedsHub Tools" />
        <Text style={st.greeting} accessibilityRole="header">{greeting(name)}</Text>
      </ScrollView>
      {/* In a view of its own: a horizontal scroll view would otherwise grow
          to share the height with the greeting. */}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.row} keyboardShouldPersistTaps="handled"
          scrollEventThrottle={32} onScroll={(e) => setOffset(e.nativeEvent.contentOffset.x)} onTouchStart={() => scrollerTouched(offset)}>
          {starters.map((ex, i) => {
            const from = ex.sourceTitle ? `Available from: ${ex.sourceTitle}${ex.page ? `, page ${ex.page}` : ""}` : undefined;
            return (
              <Pressable key={`${ex.label}-${i}`} onPress={() => { tap(); onAsk(ex.prompt || ex.label); }} testID="starter"
                style={({ pressed }) => [st.pill, pressed && { backgroundColor: colors.fill }]}
                accessibilityRole="button" accessibilityLabel={ex.label || ex.prompt} accessibilityHint={from}>
                <Text style={st.pillText} numberOfLines={2} maxFontSizeMultiplier={1.3}>{ex.label || ex.prompt}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1 },
  greetingArea: { flex: 1 },
  // The mark and greeting sit a little above the middle of the free space.
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingBottom: 72, gap: 12 },
  greeting: { color: colors.ink, fontSize: 26, lineHeight: 32, fontWeight: "600", textAlign: "center", letterSpacing: -0.2 },
  row: { gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
  pill: { minHeight: 40, maxWidth: 260, justifyContent: "center", paddingVertical: 8, paddingHorizontal: 16, borderRadius: 20, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.card },
  pillText: { color: colors.text, fontSize: 15, fontWeight: "500" },
});
