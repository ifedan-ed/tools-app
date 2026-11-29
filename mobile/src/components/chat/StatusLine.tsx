// While an answer is written: one grey line at the top of it, with a soft
// shimmer — the line never fades: a darker grey breathes in over the muted
// one and out again, so it is always at least muted's contrast (4.8:1) — the client's words ("Searching the clinical library…", "Found 4
// sources", "Connection dropped — finishing the answer…") and the server's
// statuses exactly as it sends them. A tap opens the steps behind it (the
// website's progress list): done ones ticked, the running one spinning.
// VoiceOver hears it change (a polite live region). The "N sources" pill
// sits under it as soon as the sources arrive.
import { useEffect, useState } from "react";
import { ActivityIndicator, Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from "react-native";

import type { Step } from "@/lib/chatStreams";
import { colors } from "@/lib/theme";
import type { Source } from "@/lib/types";
import { Icon } from "../Icon";
import { useReduceMotion } from "../RecordingPill";
import { tap } from "../ui";
import { SourcesPill } from "./ActionRow";

/** One breath of the shimmer: 1.8 s. */
export const SHIMMER_MS = 1800;

export function StatusLine({ status, steps, sources, showSources, onSources }: {
  status: string; steps?: Step[]; sources?: Source[]; showSources?: boolean; onSources?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const reduce = useReduceMotion();
  // The darker grey's opacity over the muted text: 0 (muted alone) to 1.
  const [glow] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduce) { glow.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: SHIMMER_MS / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(glow, { toValue: 0, duration: SHIMMER_MS / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduce, glow]);
  const canOpen = !!steps?.length;
  return (
    <View style={st.wrap}>
      <Pressable onPress={canOpen ? () => { tap(); setOpen((o) => !o); } : undefined} disabled={!canOpen} style={st.line}
        accessibilityRole={canOpen ? "button" : "text"} accessibilityLabel={status} accessibilityHint={canOpen ? (open ? "Hides the steps" : "Shows the steps") : undefined}
        accessibilityState={canOpen ? { expanded: open } : undefined} accessibilityLiveRegion="polite" testID="status-line">
        <View>
          <Text style={st.status} maxFontSizeMultiplier={1.3} testID="status-text">{status}</Text>
          <Animated.Text style={[st.status, st.glow, { opacity: glow }]} maxFontSizeMultiplier={1.3} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{status}</Animated.Text>
        </View>
        {canOpen ? <View style={open && { transform: [{ rotate: "180deg" }] }}><Icon name="down" size={16} color={colors.muted} /></View> : null}
      </Pressable>
      {open && steps ? (
        <View style={st.steps} testID="status-steps">
          {steps.map((s) => (
            <View key={s.key} style={st.step}>
              {s.state === "done" ? <Icon name="check" size={16} color={colors.muted} /> : <ActivityIndicator size="small" color={colors.muted} style={st.spin} />}
              <Text style={st.stepText}>{s.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {showSources && sources?.length && onSources ? (
        <View style={st.pill}><SourcesPill count={sources.length} onPress={onSources} /></View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { marginBottom: 6 },
  line: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28, alignSelf: "flex-start" },
  status: { color: colors.muted, fontSize: 14.5, lineHeight: 20, fontWeight: "500" },
  glow: { position: "absolute", top: 0, left: 0, right: 0, color: colors.secondary },
  steps: { gap: 6, marginTop: 6, marginBottom: 6, marginLeft: 2 },
  step: { flexDirection: "row", alignItems: "center", gap: 8 },
  stepText: { color: colors.muted, fontSize: 14, lineHeight: 20, flexShrink: 1 },
  spin: { transform: [{ scale: 0.7 }], width: 16, height: 16 },
  pill: { flexDirection: "row", marginTop: 6, marginBottom: 6 },
});
