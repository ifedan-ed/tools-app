// Voice conversation: a white full screen with one blue circle. Tap it and
// speak; tap again when done. The speech is written down (/transcribe), asked
// in the open chat (each turn is saved there), and the answer is read aloud
// (/text-to-speech, without citation numbers or tables). Tap while it
// speaks to interrupt. The circle swells with the voice while it listens and
// breathes while it speaks — still, when the phone asks for less motion.
// End goes back to the chat. A quick mic, through lib/mic.ts: it never cuts
// a Scribe recording (the box's button is greyed while one is live).
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Animated, Easing, Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { readAloud, stopReading } from "@/lib/notekit/speech";
import { colors } from "@/lib/theme";
import { useDictation } from "@/lib/useDictation";
import { circleTap, readAloudOff, SPOKEN_OFF, spokenAnswer, VOICE_SUB, VOICE_WORDS, type VoiceState } from "@/lib/voiceConversation";
import { useReduceMotion } from "../RecordingPill";
import { tap } from "../ui";

/** The circle breathes once every 1.8 s while it speaks. */
export const BREATH_MS = 1800;

export type VoiceHandle = {
  /** The chat's answer to the question asked from here has come in (null: it failed). */
  answered: (answer: string | null) => void;
};

export const VoiceConversation = forwardRef<VoiceHandle, {
  open: boolean;
  /** The last question in the chat, shown at the bottom. */
  lastQuestion?: string;
  /** Asks the question in the open chat; false if it couldn't be asked (offline, an answer still coming). */
  onAsk: (question: string) => boolean;
  onClose: () => void;
}>(function VoiceConversation({ open, lastQuestion, onAsk, onClose }, ref) {
  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      {open ? <Body ref={ref} lastQuestion={lastQuestion} onAsk={onAsk} onClose={onClose} /> : null}
    </Modal>
  );
});

const Body = forwardRef<VoiceHandle, { lastQuestion?: string; onAsk: (q: string) => boolean; onClose: () => void }>(function Body({ lastQuestion, onAsk, onClose }, ref) {
  const [state, setState] = useState<VoiceState>("idle");
  const stateRef = useRef<VoiceState>("idle");
  const go = (next: VoiceState) => { stateRef.current = next; setState(next); };
  const [note, setNote] = useState("");
  const [asked, setAsked] = useState(lastQuestion || "");
  const reduce = useReduceMotion();

  const dictation = useDictation(
    (text) => {
      // Written down: asked in the chat at once.
      setAsked(text);
      setNote("");
      go("asking");
      if (!onAsk(text)) go("failed");
    },
    (message) => {
      setNote(message);
      go(/microphone|Finish or pause/i.test(message) ? "unavailable" : "idle");
    },
  );

  // The dictation's own states are the listening and writing-down ones.
  const shown: VoiceState = dictation.state === "recording" ? "listening" : dictation.state === "transcribing" ? "transcribing" : state;

  const speak = async (answer: string) => {
    go("speaking");
    try {
      await readAloud(spokenAnswer(answer), () => { if (stateRef.current === "speaking") go("idle"); });
    } catch (e: any) {
      const off = readAloudOff(e?.message);
      setNote(off ? SPOKEN_OFF : e?.message || "");
      go(off ? "idle" : "noVoice");
    }
  };

  useImperativeHandle(ref, () => ({
    answered: (answer) => {
      if (stateRef.current !== "asking") return;
      if (answer === null) { go("failed"); return; }
      speak(answer);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  // Leaving stops listening and reading.
  useEffect(() => () => { stopReading(); }, []);

  const press = () => {
    tap();
    const action = circleTap(shown);
    if (action === "start") { setNote(""); dictation.start(); }
    else if (action === "finish") dictation.finish();
    else if (action === "interrupt") { stopReading(); go("idle"); }
  };

  const end = () => {
    tap();
    if (dictation.state === "recording") dictation.cancel();
    stopReading();
    onClose();
  };

  // The circle: with the voice while listening, a slow breath while speaking.
  const [scale] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduce || shown !== "listening") return;
    Animated.timing(scale, { toValue: 1 + 0.15 * dictation.level, duration: 120, useNativeDriver: Platform.OS !== "web" }).start();
  }, [dictation.level, shown, reduce, scale]);
  useEffect(() => {
    if (reduce) { scale.setValue(1); return; }
    if (shown !== "speaking") {
      if (shown !== "listening") Animated.timing(scale, { toValue: 1, duration: 200, useNativeDriver: Platform.OS !== "web" }).start();
      return;
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(scale, { toValue: 1.06, duration: BREATH_MS / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(scale, { toValue: 1, duration: BREATH_MS / 2, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [shown, reduce, scale]);

  const sub = note || VOICE_SUB[shown] || "";
  return (
    <SafeAreaView edges={["top", "bottom", "left", "right"]} style={st.screen} testID="voice-conversation">
      <View style={st.head}>
        <Text style={st.title} accessibilityRole="header">Voice conversation</Text>
        <Pressable onPress={end} style={st.end} hitSlop={8} accessibilityRole="button" accessibilityLabel="End">
          <Text style={st.endText}>End</Text>
        </Pressable>
      </View>
      <View style={st.body}>
        <Pressable onPress={press} accessibilityRole="button" accessibilityLabel={VOICE_WORDS[shown]} accessibilityHint={sub || undefined} testID="voice-circle">
          <Animated.View style={[st.circle, { transform: [{ scale }] }]} />
        </Pressable>
        <Text style={st.state} accessibilityLiveRegion="polite" testID="voice-state">{VOICE_WORDS[shown]}</Text>
        {sub ? <Text style={st.sub} testID="voice-sub">{sub}</Text> : null}
      </View>
      <View style={st.foot}>
        {asked ? <Text style={st.last} numberOfLines={2}>Last question: “{asked}”</Text> : null}
        <Text style={st.saved}>Each turn is saved in this chat.</Text>
      </View>
    </SafeAreaView>
  );
});

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.card },
  head: { minHeight: 52, alignItems: "center", justifyContent: "center" },
  title: { color: colors.ink, fontSize: 17, fontWeight: "600" },
  end: { position: "absolute", right: 16, minHeight: 44, justifyContent: "center" },
  endText: { color: colors.dangerText, fontSize: 16, fontWeight: "600" },
  body: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 32, paddingBottom: 40 },
  circle: { width: 168, height: 168, borderRadius: 84, backgroundColor: colors.primary, marginBottom: 34 },
  state: { color: colors.ink, fontSize: 22, lineHeight: 28, fontWeight: "600", textAlign: "center" },
  sub: { color: colors.muted, fontSize: 15, lineHeight: 21, textAlign: "center" },
  foot: { paddingHorizontal: 24, paddingBottom: 16, gap: 6, alignItems: "center" },
  last: { color: colors.muted, fontSize: 13.5, lineHeight: 19, textAlign: "center" },
  saved: { color: colors.muted, fontSize: 13.5, textAlign: "center" },
});
