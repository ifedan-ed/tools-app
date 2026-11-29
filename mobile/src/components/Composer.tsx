// The question box: one rounded pill, docked above the tab bar (or the
// keyboard). Short text and no photos: one line — + · the box · mic · the
// trailing button. Once the text wraps, or photos are attached, it stacks
// (as ChatGPT does): the photos, the box (up to 6 lines, then it scrolls),
// then + on the left and the mic and trailing button on the right.
//
// The trailing button: Voice conversation when the box is empty, Send with
// text or photos, Stop while an answer is written, Send greyed when the
// conversation is over its limit. The box stays editable while an answer is
// written (the next question can be typed); + is off until it ends, and
// Return does nothing meanwhile.
//
// While the saved chat on screen is still opening (or couldn't open), the
// screen says so through `waitReason`: Send, the mic and Voice conversation
// are greyed and a tap says why; what is typed stays in the box.
//
// The mic records a spoken question and the server writes it down — no
// words appear while speaking ("Listening…", then "Transcribing…"), and the
// text is added after what is typed — in the chat it was spoken in: if
// another chat is opened meanwhile, the words go into that first chat's
// draft instead of this box. It stops by itself at 3:00. While a
// Scribe recording is live, the mic and Voice conversation are greyed with a
// red dot, and a tap says why (lib/mic.ts's rule: they go while it is paused).
//
// The text being typed is the box's own, so a keystroke redraws the box and
// nothing around it. The screen gets it on Send, and puts text in — an Edit,
// a question handed back — through the handle, which never focuses the box:
// the keyboard comes up only when the box itself is tapped. + and Voice
// conversation put the keyboard away before their sheet opens, so it is not
// left up over the sheet or handed back to the box as the sheet closes.
// What is typed is kept on the phone as the chat's draft (lib/chats.ts's
// saveDraft), half a second after the last keystroke, so it survives the app
// being closed; the screen says which chat's draft the box holds (useDraft).
// The conversation budget is worked out here too, from the screen's count and
// the box's own length, so a keystroke still redraws only the box.
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { ActivityIndicator, Animated, Easing, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image } from "expo-image";

import { canUseCamera, MAX_PICTURES, overLimit, pickPictures, pictureUri } from "@/lib/attachments";
import { setBusy } from "@/lib/busy";
import { loadDraft, saveDraft } from "@/lib/chats";
import { clock } from "@/lib/format";
import { useRecorderSnapshot } from "@/lib/recorder";
import { colors } from "@/lib/theme";
import type { Attachment } from "@/lib/types";
import { useDictation } from "@/lib/useDictation";
import { BudgetWarning } from "./chat/BudgetWarning";
import { budgetLevel, type BudgetLevel } from "./chat/budget";
import { micGuard, pressMic } from "./chat/micGuard";
import { plusMenuItems, type PlusItemKey } from "./chat/menus";
import { PlusMenu } from "./chat/PlusMenu";
import { Icon } from "./Icon";
import { useReduceMotion } from "./RecordingPill";
import { tap, useToast } from "./ui";

export type ComposerHandle = {
  setText: (text: string) => void;
  getText: () => string;
  /** The box now holds this chat's draft (`key`, from lib/chats.ts's
   * draftKey; null keeps nothing). With `text`, that is what it holds; with
   * `keep`, what is typed stays and is kept under the new key (a new chat
   * just saved); otherwise the draft kept for that chat comes back. */
  useDraft: (key: string | null, opts?: { text?: string; keep?: boolean }) => void;
};

/** A draft is written to the phone this long after the last keystroke: 500 ms. */
export const DRAFT_DEBOUNCE_MS = 500;
export const PLACEHOLDER = "Ask a focused clinical question…";
// + and the mic are drawn 36 pt wide (40 tall), reaching 44×44 with this
// slop, so the placeholder fits on one line at phone widths.
const SIDE_SLOP = { left: 4, right: 4, top: 2, bottom: 2 };
// Under this window width the browser build's placeholder is 15, not 16: 390 pt.
const NARROW_PT = 390;
// The box grows to 6 lines, then scrolls.
const LINE = 22;
const MAX_LINES = 6;

// "Return key sends": this phone's choice, off by default (Return adds a new line).
const RETURN_KEY = "pa:returnSends";
let returnSendsNow: boolean | null = null;
const returnListeners = new Set<(on: boolean) => void>();
function useReturnSends(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(returnSendsNow ?? false);
  useEffect(() => {
    let live = true;
    if (returnSendsNow === null) {
      AsyncStorage.getItem(RETURN_KEY).then((v) => { returnSendsNow = v === "1"; if (live) setOn(returnSendsNow); }).catch(() => {});
    }
    returnListeners.add(setOn);
    return () => { live = false; returnListeners.delete(setOn); };
  }, []);
  const set = (next: boolean) => {
    returnSendsNow = next;
    returnListeners.forEach((fn) => fn(next));
    AsyncStorage.setItem(RETURN_KEY, next ? "1" : "0").catch(() => {});
  };
  return [on, set];
}

export function Composer({
  ref, onSend, onHasText, busy, waitReason = null, onStop, pictures, onPictures, placeholder = PLACEHOLDER,
  hasAnswer = false, isAdmin = false, onExportPdf, onTranscript, onVoice,
  conversationChars = 0, limit = null, onNewChat,
}: {
  ref?: Ref<ComposerHandle>; onSend: (text: string) => void; onHasText?: (has: boolean) => void;
  /** An answer is being written. */
  busy?: boolean;
  /** Why nothing can be asked yet (the saved chat is still opening); null when it can. */
  waitReason?: string | null;
  onStop?: () => void; placeholder?: string;
  pictures?: Attachment[]; onPictures?: (list: Attachment[]) => void;
  hasAnswer?: boolean; isAdmin?: boolean;
  onExportPdf?: () => void; onTranscript?: () => void;
  /** Voice conversation; without it the empty box's button is a greyed Send. */
  onVoice?: () => void;
  /** The characters of the conversation so far, and the server's limit (null: none). */
  conversationChars?: number; limit?: number | null; onNewChat?: () => void;
}) {
  const toast = useToast();
  const { width: windowWidth } = useWindowDimensions();
  const [value, setValue] = useState("");
  const [lines, setLinesState] = useState(1);
  // Kept beside the state so a measurement that changes nothing draws nothing.
  const linesRef = useRef(1);
  const setLines = (next: number) => { if (next === linesRef.current) return; linesRef.current = next; setLinesState(next); };
  // Once the text wraps, the pill stacks and stays stacked until the box is
  // emptied: deciding it afresh at each size would flip between the two
  // layouts for text that wraps in one and fits in the other.
  const [wrapped, setWrappedState] = useState(false);
  const wrappedRef = useRef(false);
  const setWrapped = (next: boolean) => { if (next === wrappedRef.current) return; wrappedRef.current = next; setWrappedState(next); };
  const input = useRef<TextInput>(null);
  // The text as last set, for the handle and the draft (read outside render).
  const valueRef = useRef("");
  // The chat whose draft this is, and a draft write waiting for the typing to stop.
  const draft = useRef<{ key: string | null; timer: ReturnType<typeof setTimeout> | null; dirty: boolean }>({ key: null, timer: null, dirty: false });
  const flushDraft = () => {
    const d = draft.current;
    if (d.timer) { clearTimeout(d.timer); d.timer = null; }
    if (d.dirty && d.key) saveDraft(d.key, valueRef.current.trim() ? valueRef.current : "");
    d.dirty = false;
  };
  // How many lines the text wraps to. A phone says so (onContentSizeChange);
  // react-native-web doesn't, for text typed or pasted, so the browser build
  // measures the textarea itself once a change is drawn, and again when the
  // box's width changes (it stacks).
  const stackedRef = useRef(false);
  const fit = (next: number) => {
    setLines(next);
    if (next > 1) setWrapped(true);
  };
  const measureWeb = () => {
    const el = input.current as unknown as { scrollHeight?: number; style?: { height: string } } | null;
    if (!el || typeof el.scrollHeight !== "number" || !el.style) return;
    if (!valueRef.current) { setLines(1); return; }
    const was = el.style.height;
    el.style.height = "0px"; // scrollHeight is then the text's own height, padding included
    const height = el.scrollHeight;
    el.style.height = was;
    fit(webLines(height, stackedRef.current));
  };
  const change = (text: string) => {
    setValue(text);
    valueRef.current = text;
    // An empty box goes back to one line.
    if (!text) setWrapped(false);
    if (Platform.OS === "web") requestAnimationFrame(measureWeb);
    const d = draft.current;
    if (!d.key) return;
    d.dirty = true;
    if (d.timer) clearTimeout(d.timer);
    d.timer = setTimeout(flushDraft, DRAFT_DEBOUNCE_MS);
  };
  useImperativeHandle(ref, () => ({
    setText: change,
    getText: () => valueRef.current,
    useDraft: (key, opts = {}) => {
      const d = draft.current;
      if (opts.keep) {
        if (d.key === key) return;
        const old = d.key;
        d.key = key;
        // The same chat under its saved name: a spoken question still being written down follows it.
        if (dictatedFor.current === old) dictatedFor.current = key;
        if (old && old !== key) saveDraft(old, "");
        d.dirty = true;
        flushDraft();
        return;
      }
      flushDraft();
      d.key = key;
      if (opts.text !== undefined) { change(opts.text); return; }
      // Emptied for the chat put on screen: one line again, as when the
      // text is deleted (it once stayed stacked after a chat with a long draft).
      setValue("");
      valueRef.current = "";
      setWrapped(false);
      setLines(1);
      if (!key) return;
      loadDraft(key).then((text) => {
        // Only into an empty box, and only if it is still this chat's.
        if (text && draft.current.key === key && !valueRef.current) {
          setValue(text);
          valueRef.current = text;
          if (Platform.OS === "web") requestAnimationFrame(measureWeb);
        }
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  // Leaving: what was typed is kept at once, not half a second later.
  useEffect(() => () => flushDraft(), []);
  // Told only when the box goes from empty to holding text and back, not per keystroke.
  const hasText = !!value.trim();
  useEffect(() => { onHasText?.(hasText); }, [hasText, onHasText]);

  const list = pictures || [];
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState(false);
  const [returnSends, setReturnSends] = useReturnSends();
  const recorder = useRecorderSnapshot();
  const guard = micGuard(recorder.phase);
  const reduce = useReduceMotion();

  // The chat whose box a spoken question was started in (undefined: none yet).
  const dictatedFor = useRef<string | null | undefined>(undefined);
  const dictation = useDictation(
    (text) => {
      // Set by each tap on the mic (the only way a spoken question starts).
      const key = dictatedFor.current;
      if (key !== undefined && key !== draft.current.key) {
        // Another chat was opened while it was being written down: the words
        // go into the draft of the chat they were spoken in, not this box.
        if (key) loadDraft(key).then((was) => saveDraft(key, was.trim() ? `${was.trim()} ${text}` : text)).catch(() => {});
        return;
      }
      const before = valueRef.current.trim();
      change(before ? `${before} ${text}` : text);
    },
    (msg) => toast(msg === "Nothing was heard — try again" ? "No speech detected — try again" : msg, { error: true }),
  );
  // A spoken question being recorded or written down is lost by a restart:
  // lib/busy.ts holds an update back meanwhile.
  useEffect(() => {
    setBusy("dictation", dictation.state !== "idle");
    return () => setBusy("dictation", false);
  }, [dictation.state]);

  // The budget: the conversation so far plus the box, against the limit.
  const level: BudgetLevel = budgetLevel(conversationChars + value.length, limit);
  const over = level === "over";
  // A question needs words; photos alone wait for them.
  const canSend = hasText && !busy && !over && !waitReason;

  const send = () => {
    if (waitReason && hasText && !busy) { toast(waitReason, { error: true }); return; }
    if (!hasText || busy || over) return;
    flushDraft();
    onSend(value);
  };

  const add = async (from: "library" | "camera") => {
    if (!onPictures) return;
    setPicking(true);
    try {
      const got = await pickPictures(from, MAX_PICTURES - list.length);
      if (!got.length) return;
      const next = [...list, ...got];
      const problem = overLimit(next);
      if (problem) toast(problem, { error: true });
      else onPictures(next);
    } catch (e: any) {
      toast(e?.message || "The photo couldn't be added", { error: true });
    } finally {
      setPicking(false);
    }
  };

  const choose = (key: PlusItemKey) => {
    if (key === "camera") add("camera");
    else if (key === "photos") add("library");
    else if (key === "exportPdf") onExportPdf?.();
    else if (key === "transcript") onTranscript?.();
  };

  // Refused before anything starts while a recording is live (micGuard.ts).
  const mic = () => {
    const why = pressMic(recorder.phase, () => { dictatedFor.current = draft.current.key; dictation.start(); }, waitReason);
    if (why) toast(why, { error: true });
  };
  const voice = () => {
    const why = pressMic(recorder.phase, () => { Keyboard.dismiss(); onVoice?.(); }, waitReason);
    if (why) toast(why, { error: true });
  };

  const recording = dictation.state === "recording";
  const transcribing = dictation.state === "transcribing";
  const stacked = !recording && (list.length > 0 || wrapped);

  useEffect(() => { stackedRef.current = stacked; });

  // ── The pieces ───────────────────────────────────────────────────────
  const plus = (
    <Pressable onPress={() => { tap(); Keyboard.dismiss(); setMenu(true); }} disabled={busy || picking || recording} style={st.side} hitSlop={SIDE_SLOP}
      accessibilityRole="button" accessibilityLabel="Add photos and more" accessibilityState={{ disabled: !!(busy || picking || recording) }} testID="composer-plus">
      {picking ? <ActivityIndicator color={colors.muted} /> : <Icon name="plus" size={24} color={busy || recording ? colors.subtle : colors.ink} />}
    </Pressable>
  );
  const micButton = transcribing ? (
    <View style={st.side}><ActivityIndicator size="small" color={colors.muted} /></View>
  ) : recording ? null : (
    <Pressable onPress={() => { tap(); mic(); }} style={st.side} hitSlop={SIDE_SLOP} accessibilityRole="button" accessibilityLabel="Speak a question"
      accessibilityHint={guard.refusal || waitReason || undefined} testID="composer-mic">
      <Icon name="mic" size={22} color={guard.greyed || waitReason ? colors.subtle : colors.secondary} />
      {guard.greyed ? <View style={st.redDot} /> : null}
    </Pressable>
  );
  let trailing;
  if (recording) {
    trailing = (
      <Pressable onPress={() => { tap(); dictation.finish(); }} style={[st.trail, { backgroundColor: colors.ink }]} hitSlop={4} accessibilityRole="button" accessibilityLabel="Done speaking">
        <Icon name="check" size={20} color="#fff" strokeWidth={2.6} />
      </Pressable>
    );
  } else if (busy && onStop) {
    trailing = (
      <Pressable onPress={() => { tap(); onStop(); }} style={[st.trail, { backgroundColor: colors.ink }]} hitSlop={4} accessibilityRole="button" accessibilityLabel="Stop">
        <Icon name="stop" size={16} color="#fff" />
      </Pressable>
    );
  } else if (!hasText && !list.length && onVoice && !transcribing) {
    trailing = (
      <Pressable onPress={() => { tap(); voice(); }} style={[st.trail, { backgroundColor: colors.fill }]} hitSlop={4} accessibilityRole="button" accessibilityLabel="Voice conversation"
        accessibilityHint={guard.refusal || waitReason || undefined} testID="composer-voice">
        <Icon name="voice" size={20} color={guard.greyed || waitReason ? colors.subtle : colors.ink} />
        {guard.greyed ? <View style={[st.redDot, { top: 3, right: 3 }]} /> : null}
      </Pressable>
    );
  } else {
    // Greyed while the chat is still opening, but a tap says why.
    const pressable = canSend || !!(waitReason && hasText && !busy);
    trailing = (
      <Pressable onPress={() => { tap(); send(); }} disabled={!pressable} style={[st.trail, { backgroundColor: canSend ? colors.primary : colors.strong }]} hitSlop={4}
        accessibilityRole="button" accessibilityLabel="Send" accessibilityHint={waitReason || undefined} accessibilityState={{ disabled: !pressable }}>
        <Icon name="arrowUp" size={20} color={canSend ? "#fff" : colors.subtle} strokeWidth={2.4} />
      </Pressable>
    );
  }

  // The placeholder is drawn here, on one line, cut short if it must be: a
  // multiline field wraps (and sizes itself to) its own placeholder.
  const hint = transcribing ? "Transcribing…" : placeholder;
  // The placeholder is the website's words, in full: a phone shrinks it a
  // little if it must (adjustsFontSizeToFit); the browser build, which
  // can't, sets it at 15 under NARROW_PT.
  const narrow = Platform.OS === "web" && windowWidth < NARROW_PT;
  const box = recording ? (
    <Listening ms={dictation.ms} reduce={reduce} onCancel={() => dictation.cancel()} />
  ) : (
    <View style={st.field}>
      <TextInput
        ref={input}
        // Empty, a phone's box is one line tall at once: emptied by Send or a
        // chat switch, iOS left a multiline field at its old height.
        style={[st.input, stacked && st.inputStacked, webHeight(lines, stacked), !value && Platform.OS !== "web" && st.inputEmpty]}
        value={value}
        onChangeText={change}
        multiline
        editable={!transcribing}
        scrollEnabled={lines >= MAX_LINES}
        onLayout={Platform.OS === "web" ? () => requestAnimationFrame(measureWeb) : undefined}
        onContentSizeChange={Platform.OS === "web" ? undefined : (e) => {
          // An empty box measures as one line.
          if (!valueRef.current) { setLines(1); return; }
          // The text's height without the box's own padding (18 in all): how many lines it wraps to.
          fit(Math.min(MAX_LINES, Math.max(1, Math.round((e.nativeEvent.contentSize.height - 18) / LINE))));
        }}
        submitBehavior={returnSends ? "submit" : "newline"}
        returnKeyType={returnSends ? "send" : "default"}
        onSubmitEditing={returnSends ? send : undefined}
        onKeyPress={Platform.OS === "web" ? (e) => {
          // The browser build: Return sends only when chosen, never while an answer is written; Shift+Return is a new line.
          const ev = e.nativeEvent as unknown as { key: string; shiftKey?: boolean; isComposing?: boolean };
          if (ev.key === "Enter" && returnSends && !ev.shiftKey && !ev.isComposing) { (e as unknown as { preventDefault(): void }).preventDefault(); send(); }
        } : undefined}
        accessibilityLabel="Question"
        accessibilityHint={hint}
        maxFontSizeMultiplier={1.6}
        testID="question-box"
        // The browser build: a textarea is two rows tall unless told otherwise.
        {...(Platform.OS === "web" ? { rows: 1 } : null)}
      />
      {!value ? (
        <Text style={[st.hint, stacked && st.hintStacked, narrow && st.hintNarrow]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no" testID="question-placeholder">
          {hint}
        </Text>
      ) : null}
    </View>
  );

  return (
    <View style={st.wrap}>
      <BudgetWarning level={level} onNewChat={onNewChat} />
      <View style={[st.pill, stacked && st.pillStacked]} testID="composer">
        {stacked && list.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.thumbs} keyboardShouldPersistTaps="handled">
            {list.map((a, i) => (
              <View key={i} style={st.thumb}>
                <Image source={{ uri: pictureUri(a) }} style={st.thumbImg} contentFit="cover" accessibilityLabel={a.name || `Photo ${i + 1}`} />
                <Pressable style={st.remove} onPress={() => { tap(); onPictures?.(list.filter((_, j) => j !== i)); }} accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} hitSlop={12}>
                  <Icon name="x" size={12} color="#fff" strokeWidth={3} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        ) : null}
        <View style={stacked ? st.boxStacked : st.row}>
          {!stacked ? plus : null}
          {box}
          {!stacked ? micButton : null}
          {!stacked ? trailing : null}
        </View>
        {stacked ? (
          <View style={st.toolbar}>
            {plus}
            <View style={{ flex: 1 }} />
            {micButton}
            {trailing}
          </View>
        ) : null}
      </View>
      <PlusMenu
        open={menu}
        items={plusMenuItems({ photos: list.length, maxPhotos: MAX_PICTURES, hasAnswer, isAdmin, canCamera: canUseCamera })}
        returnSends={returnSends}
        onReturnSends={setReturnSends}
        onChoose={choose}
        onClose={() => setMenu(false)}
      />
    </View>
  );
}

/** Speaking a question: a pulsing red dot, the time, "Listening…", and Cancel. No words appear. */
function Listening({ ms, reduce, onCancel }: { ms: number; reduce: boolean; onCancel: () => void }) {
  const [glow] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 0.3, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(glow, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduce, glow]);
  return (
    <View style={st.listening} accessibilityLiveRegion="polite">
      <Animated.View style={[st.recDot, { opacity: glow }]} />
      <Text style={st.recTime}>{clock(ms)}</Text>
      <Text style={st.recLabel}>Listening…</Text>
      <Pressable onPress={() => { tap(); onCancel(); }} hitSlop={10} style={st.recCancel} accessibilityRole="button" accessibilityLabel="Cancel">
        <Text style={st.recCancelText}>Cancel</Text>
      </Pressable>
    </View>
  );
}

// A phone's field grows with its text by itself; a browser's textarea is
// given the height of the lines it holds (it grows as they wrap, and goes
// back to one line when emptied).
const webPad = (stacked: boolean) => (stacked ? 10 : 18);
function webHeight(lines: number, stacked: boolean) {
  if (Platform.OS !== "web") return null;
  return { height: Math.max(40, Math.min(MAX_LINES, lines) * LINE + webPad(stacked)) };
}
/** The lines a browser's textarea holds, from its scroll height (its padding included). */
export function webLines(scrollHeight: number, stacked: boolean): number {
  return Math.min(MAX_LINES, Math.max(1, Math.round((scrollHeight - webPad(stacked)) / LINE)));
}

// The pill is the field: no second focus ring inside it in the browser build.
const noFocusRing = (Platform.OS === "web" ? { outlineStyle: "none", outlineWidth: 0 } : {}) as object;

const st = StyleSheet.create({
  wrap: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 8, backgroundColor: colors.card },
  pill: {
    flexDirection: "column", minHeight: 52, padding: 6, borderRadius: 26, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.card,
    shadowColor: "#111827", shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 2 }, elevation: 2,
  },
  pillStacked: { paddingTop: 10 },
  row: { flexDirection: "row", alignItems: "flex-end" },
  boxStacked: { flexDirection: "row" },
  toolbar: { flexDirection: "row", alignItems: "center" },
  side: { width: 36, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  field: { flex: 1, minWidth: 0, justifyContent: "center" },
  hint: { position: "absolute", left: 4, right: 0, top: 9, color: colors.muted, fontSize: 16, lineHeight: LINE },
  hintNarrow: { fontSize: 15 },
  hintStacked: { left: 10, right: 4, top: 2 },
  input: { minHeight: 40, maxHeight: LINE * MAX_LINES + 18, paddingHorizontal: 4, paddingTop: 9, paddingBottom: 9, fontSize: 16, lineHeight: LINE, color: colors.ink, ...noFocusRing },
  inputStacked: { paddingHorizontal: 10, paddingTop: 2, paddingBottom: 8 },
  // An empty box: its least height (input's minHeight), set outright.
  inputEmpty: { height: 40 },
  trail: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", marginLeft: 2, marginRight: 0, marginBottom: 2 },
  redDot: { position: "absolute", top: 7, right: 7, width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.danger },
  thumbs: { gap: 10, paddingHorizontal: 8, paddingTop: 2, paddingBottom: 10 },
  thumb: { width: 64, height: 64 },
  thumbImg: { width: 64, height: 64, borderRadius: 12, backgroundColor: colors.fill },
  remove: { position: "absolute", top: -6, right: -6, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: colors.card },
  listening: { flex: 1, minHeight: 40, flexDirection: "row", alignItems: "center", gap: 9, paddingLeft: 8, paddingRight: 4 },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  recTime: { color: colors.dangerText, fontSize: 16, fontWeight: "600", fontVariant: ["tabular-nums"] },
  recLabel: { flex: 1, color: colors.muted, fontSize: 14 },
  recCancel: { minHeight: 32, justifyContent: "center", paddingHorizontal: 4 },
  recCancelText: { color: colors.secondary, fontSize: 14, fontWeight: "600" },
});
