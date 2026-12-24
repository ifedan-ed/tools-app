// The now-recording bar: where a Scribe recording stands, wherever the person
// is in the app. On the five tabs it sits directly above the tab bar (the
// tabs' own tab bar draws it, app/(app)/(tabs)/_layout.tsx) — except on
// Scribe home, where it is the launcher dock's second row instead
// (components/scribe/Launcher.tsx), so the screen keeps one raised element;
// on any other screen it is docked at the bottom edge (app/_layout.tsx). One rule decides
// where it shows: everywhere except on that recording's own page, which shows
// the recording itself — and not while the keyboard is up, when the screen's
// header carries the red recording pill instead (RecordingPill).
//
// It follows the recording from the microphone to the transcript, in the
// same words as the list's chips (lib/scribe/store.ts): Recording · 12:41
// (amber "5 min left" from 45:00), Paused, Recording interrupted, Saving
// recording…, Waiting for signal, Uploading 64%, Transcribing…, and last
// "Transcript ready · Review" — nothing more: the note is written only when
// the clinician asks for it on the page. A note that needs a field first says
// so on the second line ("Sick Visit needs a chief complaint"); a tap opens
// its page with that field focused. A transcription that failed says so,
// with Try again (and, held down, Use server backup).
//
// With several notes in flight it shows the most pressing one — the
// recording, then a failure, a transcript to review, one transcribing, one
// uploading, one waiting for signal — and "+N" for the rest, which opens
// Scribe. "Transcript ready · Review" stays until its page is opened or it is
// closed with ×; "Waiting for signal" leaves by itself after 6 seconds (it
// carries on in Scribe's list). A recording whose note was deleted while it
// ran still shows, with Pause and Stop, so it can always be stopped. The first time a recording runs, a one-time
// tip above the bar says the recording keeps going.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useGlobalSearchParams, usePathname } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { clock } from "@/lib/format";
import { noteType } from "@/lib/noteTypes";
import { pauseResumeRecording, stopRecording, useRecorderBySecond, useRecorderSnapshot } from "@/lib/recorder";
import { retryRecording } from "@/lib/recordings";
import { rescueRecording } from "@/lib/scribe/backups";
import { updateDraft } from "@/lib/scribe/drafts";
import { saveWaiting } from "@/lib/scribe/save";
import { writeWaiting } from "@/lib/scribe/write";
import { itemHref, isItemPage } from "@/lib/scribe/routes";
import { barRank, orphanItem, uploadingWords, useScribeItems, type ScribeItem } from "@/lib/scribe/store";
import { colors } from "@/lib/theme";
import { Icon } from "./Icon";
import { useKeyboardShown, useReduceMotion } from "./RecordingPill";
import { Sheet } from "./Sheet";
import { haptic, tap, useToast } from "./ui";

// --- whether the tabs are what's on screen (so the root dock stays out of their way) ---

let tabsShown = true;
const tabListeners = new Set<() => void>();
/** The tabs' layout says whether it is the screen in front (useIsFocused). */
export function setTabsFocused(shown: boolean) {
  if (shown === tabsShown) return;
  tabsShown = shown;
  tabListeners.forEach((l) => l());
}
function useTabsShown() {
  return useSyncExternalStore((fn) => { tabListeners.add(fn); return () => { tabListeners.delete(fn); }; }, () => tabsShown, () => tabsShown);
}

// --- whether Scribe home's launcher holds the bar (so the tabs' copy stays out of its way) ---

let launcherHolds = false;
const launcherListeners = new Set<() => void>();
/** Scribe home says whether its launcher is on screen (focused, not searching): it then draws the bar. */
export function setLauncherHoldsBar(on: boolean) {
  if (on === launcherHolds) return;
  launcherHolds = on;
  launcherListeners.forEach((l) => l());
}
function useLauncherHolds() {
  return useSyncExternalStore((fn) => { launcherListeners.add(fn); return () => { launcherListeners.delete(fn); }; }, () => launcherHolds, () => launcherHolds);
}

// "Waiting for signal" shows for 6 seconds, then leaves the bar (it carries on in Scribe's list).
const WAITING_SHOWN_MS = 6000;
// From 45 minutes the bar turns amber: recordings stop at 50 (RecorderProvider's WARN_AT and STOP_AT).
const LAST_MINUTES_AT = 45 * 60_000;
const STOP_AT = 50 * 60_000;
// The waiting items' timers, and those whose 6 seconds are up (or closed with ×).
const waitingTimers = new Map<string, ReturnType<typeof setTimeout>>();
const waitingDone = new Set<string>();
let waitingVersion = 0;
const waitingListeners = new Set<() => void>();
function waitingChanged() {
  waitingVersion += 1;
  waitingListeners.forEach((l) => l());
}
function useWaitingVersion() {
  return useSyncExternalStore((fn) => { waitingListeners.add(fn); return () => { waitingListeners.delete(fn); }; }, () => waitingVersion, () => waitingVersion);
}

/** What the bar has to show, most pressing first (the launcher asks too, to know whether it holds it). */
export function useBarItems(): ScribeItem[] {
  const items = useScribeItems();
  const snap = useRecorderBySecond();
  useWaitingVersion();
  // A recording whose note was deleted while it ran still shows (first), so it can always be stopped.
  const orphan = orphanItem(snap, items.map((i) => i.draft));
  return [...(orphan ? [orphan] : []), ...items]
    .map((i) => ({ i, r: barRank(i.state, i.draft) }))
    .filter((x): x is { i: ScribeItem; r: number } => x.r != null)
    .filter(({ i }) => i.state.k !== "waiting" || !waitingDone.has(i.id))
    .sort((a, b) => a.r - b.r || b.i.draft.updatedAt - a.i.draft.updatedAt)
    .map((x) => x.i);
}

const TIP_KEY = "pa:recordingBarTip";
let tipSeen: boolean | null = null;

const LIVE = new Set(["recording", "paused", "saving", "unsaved"]);

function lineTwo(item: ScribeItem): string {
  const s = item.state;
  switch (s.k) {
    case "recording": return s.ms >= LAST_MINUTES_AT ? `${Math.max(0, Math.ceil((STOP_AT - s.ms) / 60_000))} min left · ${clock(s.ms)}` : `Recording · ${clock(s.ms)}`;
    case "paused": return s.interrupted ? "Recording interrupted" : `Paused · ${clock(s.ms)}`;
    case "unsaved": return `Recording not saved · ${clock(s.ms)}`;
    case "saving": return "Saving recording…";
    case "waiting": return "Transcribes when you're back online";
    case "uploading": return uploadingWords(s.pct);
    case "transcribing": return "Transcribing…";
    case "ready": return item.title;
    case "needs": return `${noteType(item.type).name} needs ${s.field === "cc" ? "a chief complaint" : "the age"}`;
    case "failed": return s.error;
    default: return "";
  }
}

function lineOne(item: ScribeItem): string {
  const name = noteType(item.type).name;
  const label = item.draft.label.trim();
  switch (item.state.k) {
    case "waiting": return "Saved on this phone";
    case "ready": case "needs": return "Transcript ready · Review";
    case "failed": return `Couldn't transcribe ${name}`;
    default: return label ? `${name} · ${label}` : name;
  }
}

export function NowRecordingBar({ placement, locked = false }: { placement: "tabs" | "root" | "launcher"; locked?: boolean }) {
  const items = useScribeItems();
  const ranked = useBarItems();
  const holds = useLauncherHolds();
  const snap = useRecorderSnapshot();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ rec?: string }>();
  // A phone's keyboard covers the bar's place; the browser build has none (a focused field
  // only stands for one there), and moving the bar as a field loses focus would move a button
  // out from under the tap that blurred it.
  const keyboard = useKeyboardShown() && Platform.OS !== "web";
  const tabs = useTabsShown();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const reduce = useReduceMotion();
  const [menu, setMenu] = useState<ScribeItem | null>(null);
  const [tip, setTip] = useState(tipSeen === false);
  const [glow] = useState(() => new Animated.Value(1));

  const top = ranked[0];
  const live = !!top && LIVE.has(top.state.k);

  // A waiting item leaves the bar when its 6 seconds are up; one that is sent and comes back to waiting shows again.
  const waiting = items.filter((i) => i.state.k === "waiting").map((i) => i.id).join(",");
  useEffect(() => {
    const now = new Set(waiting ? waiting.split(",") : []);
    for (const id of now) {
      if (waitingTimers.has(id) || waitingDone.has(id)) continue;
      waitingTimers.set(id, setTimeout(() => { waitingDone.add(id); waitingChanged(); }, WAITING_SHOWN_MS));
    }
    let changed = false;
    for (const [id, t] of waitingTimers) if (!now.has(id)) { clearTimeout(t); waitingTimers.delete(id); changed = waitingDone.delete(id) || changed; }
    if (changed) waitingChanged();
  }, [waiting]);

  // The one-time tip, read once.
  useEffect(() => {
    if (tipSeen !== null) return;
    AsyncStorage.getItem(TIP_KEY).then((v) => { tipSeen = !!v; setTip(!v); }).catch(() => { tipSeen = true; });
  }, []);
  const closeTip = () => { tipSeen = true; setTip(false); AsyncStorage.setItem(TIP_KEY, "1").catch(() => {}); };

  // The dot pulses while recording.
  const pulsing = top?.state.k === "recording" && !reduce;
  useEffect(() => {
    if (!pulsing) { glow.setValue(1); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 0.3, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" }),
      Animated.timing(glow, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: Platform.OS !== "web" }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulsing, glow]);

  // As the app starts: notes waiting to be saved, or written (asked for offline), go now.
  useEffect(() => {
    if (placement !== "root") return;
    saveWaiting();
    writeWaiting();
  }, [placement]);

  // Felt and heard once, by the bar mounted above every screen: a pause the phone made (a call), the
  // last five minutes, a transcript ready, a transcription that failed.
  const was = useRef<{ interrupted: boolean; late: boolean; ready: Set<string>; failed: Set<string> }>({ interrupted: false, late: false, ready: new Set(), failed: new Set() });
  useEffect(() => {
    if (placement !== "root") return;
    const w = was.current;
    const interrupted = !!snap.interrupted && snap.phase === "paused";
    if (interrupted && !w.interrupted) { haptic("warning"); AccessibilityInfo.announceForAccessibility("Recording interrupted"); }
    w.interrupted = interrupted;
    const late = snap.phase !== "idle" && snap.durationMs >= LAST_MINUTES_AT;
    if (late && !w.late) haptic("warning");
    w.late = late;
    for (const i of items) {
      const ready = (i.state.k === "ready" && !i.state.opened) || (i.state.k === "needs" && !i.draft.opened);
      if (ready && !w.ready.has(i.id)) {
        w.ready.add(i.id); haptic("success"); AccessibilityInfo.announceForAccessibility("Transcript ready");
      }
      if (i.state.k !== "ready" && i.state.k !== "needs") w.ready.delete(i.id);
      if (i.state.k === "failed" && !w.failed.has(i.id)) { w.failed.add(i.id); AccessibilityInfo.announceForAccessibility("Couldn't transcribe"); }
      if (i.state.k !== "failed") w.failed.delete(i.id);
    }
  }, [placement, snap.interrupted, snap.phase, snap.durationMs, items]);

  if (placement === "root" && tabs && !locked) return null;
  // On Scribe home the launcher draws it, as its second row.
  if (placement === "tabs" && holds) return null;
  if (!top || keyboard) return null;
  // Nobody is signed in: a recording going on can be stopped, and nothing says whose it is.
  if (locked && !live) return null;
  if (!locked && isItemPage(top, pathname, params.rec)) return null;

  const s = top.state;
  const navy = s.k === "recording" || s.k === "paused" || s.k === "unsaved";
  const amber = s.k === "paused" || s.k === "unsaved" || (s.k === "recording" && s.ms >= LAST_MINUTES_AT);
  const more = ranked.length - 1;
  const open = () => {
    if (locked) return;
    tap();
    if (s.k === "ready" || s.k === "needs") updateDraft(top.id, { opened: true });
    if (s.k === "waiting" || top.orphan) router.navigate("/scribe");
    // Needs a field: the page opens with that field focused.
    else if (s.k === "needs") router.push({ pathname: itemHref(top) as any, params: { focus: "need" } });
    else router.push(itemHref(top) as any);
  };
  const close = () => {
    tap();
    if (s.k === "ready" || s.k === "needs") updateDraft(top.id, { barDismissed: true });
    else { waitingDone.add(top.id); waitingChanged(); }
  };
  const tryAgain = (recId: string) => { tap(); retryRecording(recId); };
  const rescue = async (recId: string) => {
    setMenu(null);
    try { await rescueRecording(recId); } catch (e: any) { toast(e?.message || "The server backup couldn't be transcribed", { error: true }); }
  };
  const stop = async () => {
    tap();
    const id = await stopRecording();
    if (id) haptic("success");
  };

  const textColor = navy ? "#fff" : colors.text;
  const subColor = navy ? (amber ? colors.amberOnNavy : "rgba(255,255,255,0.75)") : s.k === "failed" ? colors.dangerFg : colors.muted;

  const card = (
    <View style={[st.card, navy ? st.navy : st.light, (s.k === "ready" || s.k === "needs") && st.ready, s.k === "failed" && st.failed]}>
      <Pressable style={st.body} onPress={open} onLongPress={s.k === "failed" ? () => { tap(); setMenu(top); } : undefined}
        accessibilityRole="button" accessibilityLabel={live ? "Open the recording" : `${lineOne(top)}, ${lineTwo(top)}`} testID="now-recording-bar">
        <View style={st.lead}>
          {s.k === "recording" ? (
            <>
              <Animated.View style={[st.dot, { opacity: glow }, amber && { backgroundColor: colors.amberOnNavy }]} />
              <View style={st.meter}>
                {[0.55, 1, 0.75, 0.4].map((h, i) => (
                  <View key={i} style={[st.meterBar, { height: Math.max(3, Math.round(16 * Math.min(1, snap.level * 1.4) * h)) }]} />
                ))}
              </View>
            </>
          ) : s.k === "paused" || s.k === "unsaved" ? <View style={[st.dot, { backgroundColor: colors.amberOnNavy }]} />
            : s.k === "ready" || s.k === "needs" ? <Icon name="tickFill" size={24} color={colors.ok} />
            : s.k === "failed" ? <Icon name="info" size={22} color={colors.danger} />
            : s.k === "waiting" ? <Icon name="download" size={22} color={colors.warnFg} />
            : <ActivityIndicator size="small" color={colors.primary} />}
        </View>
        <View style={st.lines}>
          <Text style={[st.one, { color: textColor }]} numberOfLines={1}>{locked ? "Recording on this phone" : lineOne(top)}</Text>
          <Text style={[st.two, { color: subColor }]} numberOfLines={1}>{lineTwo(top)}</Text>
        </View>
      </Pressable>
      {more > 0 && !locked ? (
        <Pressable onPress={() => { tap(); router.navigate("/scribe"); }} style={[st.more, navy && st.moreNavy]} hitSlop={8}
          accessibilityRole="button" accessibilityLabel={`${more} more in Scribe`}>
          <Text style={[st.moreText, navy && { color: "#fff" }]}>+{more}</Text>
        </Pressable>
      ) : null}
      {s.k === "recording" || s.k === "paused" ? (
        <>
          <Pressable onPress={() => { tap(); pauseResumeRecording(); }} style={[st.round, st.roundNavy]} hitSlop={2}
            accessibilityRole="button" accessibilityLabel={s.k === "paused" ? "Resume" : "Pause"}>
            <Icon name={s.k === "paused" ? "mic" : "pause"} size={18} color="#fff" />
          </Pressable>
          <Pressable onPress={stop} style={[st.round, st.stop]} hitSlop={2} accessibilityRole="button" accessibilityLabel="Stop and transcribe">
            <Icon name="stop" size={15} color="#fff" />
          </Pressable>
        </>
      ) : s.k === "unsaved" ? (
        <Pressable onPress={stop} style={st.pill} accessibilityRole="button" accessibilityLabel="Retry save">
          <Text style={st.pillText}>Retry save</Text>
        </Pressable>
      ) : s.k === "failed" ? (
        <Pressable onPress={() => tryAgain(s.recId)} style={st.pill} accessibilityRole="button" accessibilityLabel="Try again">
          <Text style={st.pillText}>Try again</Text>
        </Pressable>
      ) : s.k === "ready" || s.k === "needs" || s.k === "waiting" ? (
        <Pressable onPress={close} style={st.round} hitSlop={2} accessibilityRole="button" accessibilityLabel="Close">
          <Icon name="x" size={18} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View style={placement === "root" ? [st.dock, { paddingBottom: insets.bottom + 8 }] : placement === "launcher" ? null : st.above}>
      {tip && live && !locked && s.k === "recording" ? (
        <View style={st.tip}>
          <Text style={st.tipText}>You can leave this screen — recording keeps going. Tap this bar to come back.</Text>
          <Pressable onPress={closeTip} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close the tip"><Icon name="x" size={16} color="#fff" /></Pressable>
        </View>
      ) : null}
      {card}
      {menu && menu.state.k === "failed" ? (
        <Sheet open title={`Couldn't transcribe ${noteType(menu.type).name}`} onClose={() => setMenu(null)}>
          <View style={{ paddingVertical: 6 }}>
            <MenuRow icon="refresh" label="Try again" onPress={() => { const id = (menu.state as any).recId; setMenu(null); tryAgain(id); }} />
            {menu.state.backupId ? <MenuRow icon="download" label="Use server backup" onPress={() => rescue((menu.state as any).recId)} /> : null}
            <MenuRow icon="right" label="Open" onPress={() => { setMenu(null); router.push(itemHref(menu) as any); }} />
          </View>
        </Sheet>
      ) : null}
    </View>
  );
}

function MenuRow({ icon, label, onPress }: { icon: "refresh" | "download" | "right"; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tap(); onPress(); }} style={({ pressed }) => [st.menuRow, pressed && { backgroundColor: colors.bg }]} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name={icon} size={22} color={colors.text} />
      <Text style={st.menuText}>{label}</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  // Docked under a pushed screen (app/_layout.tsx), so nothing on it is ever behind the bar.
  dock: { backgroundColor: colors.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 8, paddingHorizontal: 8 },
  // Above the tab bar, on the screen's own background.
  above: { backgroundColor: colors.bg, paddingHorizontal: 8, paddingTop: 6, paddingBottom: 6 },
  card: {
    flexDirection: "row", alignItems: "center", gap: 8, minHeight: 60, borderRadius: 16, paddingLeft: 12, paddingRight: 8,
    shadowColor: "#111827", shadowOpacity: 0.12, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 4,
  },
  navy: { backgroundColor: colors.navy },
  light: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  ready: { backgroundColor: colors.okSoft },
  failed: { backgroundColor: colors.dangerSoft },
  body: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, minWidth: 0 },
  lead: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 24, justifyContent: "center" },
  dot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: colors.liveDot },
  meter: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: 16 },
  meterBar: { width: 3, borderRadius: 1.5, backgroundColor: colors.levelOn },
  lines: { flex: 1, minWidth: 0 },
  one: { fontSize: 14.5, fontWeight: "800" },
  two: { fontSize: 12.5, fontWeight: "600", fontVariant: ["tabular-nums"], marginTop: 1 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  roundNavy: { backgroundColor: "rgba(255,255,255,0.14)" },
  stop: { backgroundColor: colors.danger },
  pill: { height: 40, borderRadius: 20, paddingHorizontal: 14, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  pillText: { color: "#fff", fontSize: 14.5, fontWeight: "700" },
  more: { height: 28, minWidth: 34, borderRadius: 14, paddingHorizontal: 8, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  moreNavy: { backgroundColor: "rgba(255,255,255,0.14)", borderColor: "transparent" },
  moreText: { color: colors.text, fontSize: 13, fontWeight: "800" },
  tip: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 6 },
  tipText: { flex: 1, color: "#fff", fontSize: 13.5, fontWeight: "600", lineHeight: 18 },
  menuRow: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52, paddingHorizontal: 18 },
  menuText: { color: colors.text, fontSize: 16, fontWeight: "600" },
});
