// The chats drawer: slides in from the left over the chat (and the tab bar)
// from ☰ or a swipe from the screen's left edge. At the top, Search chats
// and ✎ (New chat; Cancel while searching), then Images, then every saved
// chat in the website's groups — Pinned, Today, Yesterday, Previous 3 days,
// Previous 7 days, Previous 30 days, then months (lib/chatGroups.ts) — one
// line each, the open one tinted. A chat whose answer is still being written
// shows a small spinner; one still waiting for its first save is listed at
// the top. An answer that ended out of sight but couldn't be saved, or
// failed, says so on its row ("Not saved", "Answer failed") until its chat is
// opened — a new chat's is listed at the top, as one being written is. A long-press on a row offers Rename, Pin / Unpin, Export PDF and
// Delete (also its VoiceOver actions). The account row at the bottom goes
// to More.
//
// It closes on the scrim, a swipe to the left, picking a chat, or ✎. Built
// with React Native's Animated and PanResponder, no Reanimated: 220 ms in and
// out, off when the phone asks for less motion. On a window at least 768 pt
// wide it is a sidebar that stays (`docked`).
//
// The slide-in drawer is a modal with a safe-area provider of its own: an
// iPhone gives a view inside a modal, slid in from off screen, no safe area,
// so without it Search sat under the clock and the account row on the home
// indicator. The provider measures the whole screen, and the drawer keeps
// clear of the status bar and the home indicator.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo, ActivityIndicator, Animated, Easing, FlatList, findNodeHandle, Keyboard, Modal, PanResponder, Platform, Pressable, StyleSheet, Text, TextInput,
  useWindowDimensions, View,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/lib/api";
import { groupChats, searchChats } from "@/lib/chatGroups";
import { isAnswering, isHeld, useLiveAnswers, type LiveAnswer } from "@/lib/chatStreams";
import { useOnline } from "@/lib/net";
import { useMe } from "@/lib/openChat";
import { colors } from "@/lib/theme";
import type { ChatSummary } from "@/lib/types";
import { Icon } from "../Icon";
import { useReduceMotion } from "../RecordingPill";
import { tap, ToastHost } from "../ui";
import { ChatMenu } from "./ChatMenu";
import { rowMenuItems } from "./menus";
import { useChatActions, type ChatRef } from "./useChatActions";

/** What a row says about an answer held for it (lib/chatStreams.ts's isHeld). */
export function heldNote(a: LiveAnswer | null | undefined): string | null {
  if (!a) return null;
  if (a.phase === "unsaved") return "Not saved";
  if (a.phase === "failed") return "Answer failed";
  return null;
}

/** The drawer slides in and out in 220 ms. */
export const DRAWER_MS = 220;
/** The drawer's width: 86% of the screen, at most 340 pt. */
export const drawerWidth = (screen: number) => Math.min(Math.round(screen * 0.86), 340);
/** The sidebar a window at least 768 pt wide keeps: 300 pt. */
export const SIDEBAR_PT = 300;

type Row =
  | { type: "label"; key: string; label: string; first: boolean }
  | { type: "chat"; key: string; chat: ChatSummary; busy: boolean; held?: LiveAnswer }
  | { type: "pending"; key: string; live: LiveAnswer };

export function useChatList() {
  return useQuery({
    queryKey: ["chats"],
    queryFn: () => api.get<{ chats: ChatSummary[] }>("/clinical-assistant/chats").then((r) => r.chats || []),
  });
}

export function ChatDrawer({ open, docked, current, onClose, onClosed, onPick, onPickPending, onNew, onAccount, onRenamed, onPinned, onDeleted }: {
  open: boolean;
  /** Always shown, beside the chat (a wide window). */
  docked?: boolean;
  /** The chat on screen. */
  current: { key: string; id?: number };
  onClose: () => void;
  /** It has slid away and is gone from the screen. */
  onClosed?: () => void;
  onPick: (chat: ChatSummary) => void;
  onPickPending: (live: LiveAnswer) => void;
  onNew: () => void;
  onAccount: () => void;
  onRenamed?: (chat: ChatRef, title: string) => void;
  onPinned?: (chat: ChatRef, pinned: boolean) => void;
  onDeleted?: (chat: ChatRef) => void;
}) {
  const { width: screen } = useWindowDimensions();
  // A folding iPhone's clock strip can be on the left (beside another app); docked, the screen keeps clear of it.
  const { left } = useSafeAreaInsets();
  const width = docked ? SIDEBAR_PT : drawerWidth(screen) + left;
  const reduce = useReduceMotion();
  const [shown, setShown] = useState(open);
  const [x] = useState(() => new Animated.Value(open ? 0 : -width));
  const useNative = Platform.OS !== "web";
  const onClosedRef = useRef(onClosed);
  useEffect(() => { onClosedRef.current = onClosed; });

  // In: shown at once, then slid in. Out: slid out, then gone.
  if (open && !shown) setShown(true);
  useEffect(() => {
    if (docked) return;
    const anim = Animated.timing(x, { toValue: open ? 0 : -width, duration: reduce ? 0 : DRAWER_MS, easing: Easing.out(Easing.cubic), useNativeDriver: useNative });
    anim.start(({ finished }) => { if (finished && !open) { setShown(false); onClosedRef.current?.(); } });
    return () => anim.stop();
  }, [open, width, reduce, x, docked, useNative]);

  // A swipe to the left closes it, following the finger.
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => g.dx < -10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderMove: (_e, g) => x.setValue(Math.min(0, g.dx)),
    onPanResponderRelease: (_e, g) => {
      if (g.dx < -width / 3 || g.vx < -0.5) onClose();
      else Animated.timing(x, { toValue: 0, duration: reduce ? 0 : 160, useNativeDriver: useNative }).start();
    },
    onPanResponderTerminate: () => Animated.timing(x, { toValue: 0, duration: 0, useNativeDriver: useNative }).start(),
  }), [x, width, onClose, reduce, useNative]);

  const body = <DrawerBody docked={docked} current={current} onPick={onPick} onPickPending={onPickPending}
    onNew={onNew} onAccount={onAccount} onRenamed={onRenamed} onPinned={onPinned} onDeleted={onDeleted} />;

  if (docked) {
    return <View style={[st.panel, st.docked, { width }]} testID="chats-sidebar">{body}</View>;
  }
  const scrim = x.interpolate({ inputRange: [-width, 0], outputRange: [0, 1], extrapolate: "clamp" });
  return (
    <Modal visible={shown} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <SafeAreaProvider>
        <ToastHost>
          <View style={{ flex: 1 }}>
            <Animated.View style={[StyleSheet.absoluteFill, st.scrim, { opacity: scrim }]}>
              <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close chats" testID="drawer-scrim" />
            </Animated.View>
            <Animated.View {...pan.panHandlers} style={[st.panel, { width, paddingLeft: left, transform: [{ translateX: x }] }]}
              accessibilityViewIsModal onAccessibilityEscape={onClose} testID="chats-drawer">
              {body}
            </Animated.View>
          </View>
        </ToastHost>
      </SafeAreaProvider>
    </Modal>
  );
}

function DrawerBody({ docked, current, onPick, onPickPending, onNew, onAccount, onRenamed, onPinned, onDeleted }: {
  docked?: boolean; current: { key: string; id?: number };
  onPick: (chat: ChatSummary) => void; onPickPending: (live: LiveAnswer) => void; onNew: () => void; onAccount: () => void;
  onRenamed?: (chat: ChatRef, title: string) => void; onPinned?: (chat: ChatRef, pinned: boolean) => void; onDeleted?: (chat: ChatRef) => void;
}) {
  const chats = useChatList();
  const live = useLiveAnswers();
  const online = useOnline();
  const me = useMe();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [menuFor, setMenuFor] = useState<ChatSummary | null>(null);
  // The row a menu was opened for, kept past the menu closing (its choice runs once it has gone).
  const menuChat = useRef<ChatSummary | null>(null);
  const search = useRef<TextInput>(null);
  const actions = useChatActions({ onRenamed, onPinned, onDeleted });

  // VoiceOver starts on the search field.
  useEffect(() => {
    if (Platform.OS === "web" || docked) return;
    const t = setTimeout(() => {
      const tag = search.current ? findNodeHandle(search.current) : null;
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    }, DRAWER_MS + 30);
    return () => clearTimeout(t);
  }, [docked]);

  const list = useMemo(() => chats.data || [], [chats.data]);
  const rows = useMemo<Row[]>(() => {
    const busyIds = new Set(live.filter(isAnswering).map((a) => a.chatId).filter(Boolean) as number[]);
    const held = new Map(live.filter((a) => isHeld(a) && a.chatId).map((a) => [a.chatId as number, a]));
    // A new chat's first answer, still being written (or held: not saved,
    // or failed), has no saved row yet: it is listed first under Today.
    const q = query.trim().toLowerCase();
    const pending = live.filter((a) => (isAnswering(a) || isHeld(a)) && !a.chatId && (!q || a.question.content.toLowerCase().includes(q)));
    const groups = groupChats(searchChats(list, query)).map((g) => ({ ...g, pending: [] as LiveAnswer[] }));
    if (pending.length) {
      let today = groups.find((g) => g.key === "today");
      if (!today) {
        today = { key: "today", label: "Today", order: 0, chats: [], pending: [] };
        const at = groups.findIndex((g) => g.key !== "pinned");
        groups.splice(at === -1 ? groups.length : at, 0, today);
      }
      today.pending = pending;
    }
    const out: Row[] = [];
    groups.forEach((g, i) => {
      out.push({ type: "label", key: `l-${g.key}`, label: g.label, first: i === 0 });
      g.pending.forEach((a) => out.push({ type: "pending", key: `p-${a.key}`, live: a }));
      g.chats.forEach((c) => out.push({ type: "chat", key: `c-${c.id}`, chat: c, busy: busyIds.has(c.id), held: held.get(c.id) }));
    });
    return out;
  }, [list, live, query]);

  const pick = (chat: ChatSummary) => { tap(); onPick(chat); };
  const ref = (c: ChatSummary): ChatRef => ({ id: c.id, key: c.id === current.id ? current.key : undefined, title: c.title, pinned: c.pinned });
  // A row's menu, and what it asks: the keyboard goes down first (the search
  // field's, or on an iPad the question box's beside the sidebar).
  const openMenu = (c: ChatSummary) => {
    Keyboard.dismiss();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    menuChat.current = c;
    setMenuFor(c);
  };
  const runRowAction = (key: string, c: ChatSummary) => {
    Keyboard.dismiss();
    if (key === "rename") actions.ask.rename(ref(c));
    else if (key === "pin") actions.ask.pin(ref(c));
    else if (key === "exportPdf") actions.ask.exportPdf(ref(c));
    else if (key === "delete") actions.ask.delete(ref(c));
  };

  const cancelSearch = () => { setQuery(""); setSearching(false); search.current?.blur(); };
  const user = me.data;
  const name = user?.name || user?.email || "";

  return (
    <SafeAreaView edges={docked ? ["bottom"] : ["top", "bottom"]} style={{ flex: 1 }}>
      <View style={st.top}>
        <View style={st.searchBox}>
          <Icon name="search" size={18} color={colors.muted} />
          <TextInput
            ref={search}
            style={st.searchInput}
            value={query}
            onChangeText={setQuery}
            onFocus={() => setSearching(true)}
            onBlur={() => { if (!query) setSearching(false); }}
            placeholder="Search chats"
            placeholderTextColor={colors.muted}
            returnKeyType="search"
            accessibilityLabel="Search chats"
            autoCorrect={false}
          />
          {!online ? <Text style={st.offline} testID="drawer-offline">Offline</Text> : null}
        </View>
        {searching ? (
          <Pressable onPress={() => { tap(); cancelSearch(); }} style={st.cancel} accessibilityRole="button" accessibilityLabel="Cancel search">
            <Text style={st.cancelText}>Cancel</Text>
          </Pressable>
        ) : (
          <Pressable onPress={() => { tap(); onNew(); }} style={st.iconBtn} accessibilityRole="button" accessibilityLabel="New chat" testID="drawer-new-chat">
            <Icon name="compose" color={colors.ink} />
          </Pressable>
        )}
      </View>

      {chats.isPending && !chats.data ? (
        <View style={st.skeleton} accessibilityLabel="Loading chats">
          {[0.82, 0.64, 0.74, 0.58, 0.7, 0.5].map((w, i) => <View key={i} style={[st.bar, { width: `${w * 100}%` }]} />)}
        </View>
      ) : chats.isError && !chats.data ? (
        <View style={st.state}>
          <Text style={st.stateText}>Couldn&apos;t load chats</Text>
          <Pressable onPress={() => { tap(); chats.refetch(); }} style={st.retry} accessibilityRole="button" accessibilityLabel="Try again">
            <Text style={st.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : !rows.length ? (
        <View style={st.state}>
          <Text style={st.stateText}>{query.trim() ? `No chats match “${query.trim()}”` : "Chats save automatically as you go."}</Text>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.key}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: 12 }}
          renderItem={({ item }) => {
            if (item.type === "label") return <Text style={[st.group, item.first && { paddingTop: 10 }]} accessibilityRole="header">{item.label}</Text>;
            if (item.type === "pending") {
              const on = item.live.key === current.key;
              const note = heldNote(item.live);
              return (
                <Pressable onPress={() => { tap(); onPickPending(item.live); }} style={({ pressed }) => [st.row, on && st.rowOn, pressed && !on && { backgroundColor: colors.strong }]}
                  accessibilityRole="button" accessibilityLabel={`${item.live.question.content}, ${note ? note.toLowerCase() : "still being written"}`}
                  testID={`chat-row-${item.live.key}`}>
                  <Text style={[st.rowText, on && st.rowTextOn]} numberOfLines={1}>{item.live.question.content}</Text>
                  {note ? <Text style={st.note}>{note}</Text> : <ActivityIndicator size="small" color={colors.muted} style={st.spin} />}
                </Pressable>
              );
            }
            const c = item.chat;
            const on = c.id === current.id;
            const menu = rowMenuItems({ pinned: !!c.pinned });
            return (
              <Pressable
                onPress={() => pick(c)}
                onLongPress={() => openMenu(c)}
                delayLongPress={350}
                style={({ pressed }) => [st.row, on && st.rowOn, pressed && !on && { backgroundColor: colors.strong }]}
                accessibilityRole="button"
                accessibilityLabel={`${c.title}${c.pinned ? ", pinned" : ""}${item.busy ? ", still being written" : ""}${heldNote(item.held) ? `, ${heldNote(item.held)!.toLowerCase()}` : ""}`}
                accessibilityState={{ selected: on }}
                accessibilityActions={menu.map((m) => ({ name: m.key, label: m.label }))}
                onAccessibilityAction={(e) => runRowAction(e.nativeEvent.actionName, c)}
                testID={`chat-row-${c.id}`}
              >
                <Text style={[st.rowText, on && st.rowTextOn]} numberOfLines={1}>{c.title}</Text>
                {item.busy ? <ActivityIndicator size="small" color={colors.muted} style={st.spin} testID={`chat-row-busy-${c.id}`} /> : null}
                {!item.busy && heldNote(item.held) ? <Text style={st.note}>{heldNote(item.held)}</Text> : null}
              </Pressable>
            );
          }}
        />
      )}

      <Pressable onPress={() => { tap(); onAccount(); }} style={({ pressed }) => [st.account, pressed && { backgroundColor: colors.strong }]}
        accessibilityRole="button" accessibilityLabel={name ? `${name}, account and settings` : "Account and settings"} testID="drawer-account">
        <View style={st.avatar}><Text style={st.avatarText}>{(name || "?").trim().charAt(0).toUpperCase()}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.name} numberOfLines={1}>{user?.name || "Account"}</Text>
          {user?.email ? <Text style={st.email} numberOfLines={1}>{user.email}</Text> : null}
        </View>
        <Icon name="right" size={18} color={colors.muted} />
      </Pressable>

      <ChatMenu open={!!menuFor} title={menuFor?.title || ""} items={rowMenuItems({ pinned: !!menuFor?.pinned })}
        onClose={() => setMenuFor(null)}
        onChoose={(key) => { const c = menuChat.current; if (c) runRowAction(key, c); }} />
      {actions.dialogs}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  scrim: { backgroundColor: "rgba(17,24,39,0.35)" },
  panel: { position: "absolute", top: 0, bottom: 0, left: 0, backgroundColor: colors.sidebar, borderRightWidth: 1, borderRightColor: colors.hairline },
  docked: { position: "relative" },
  top: { flexDirection: "row", alignItems: "center", gap: 2, paddingLeft: 12, paddingRight: 4, paddingTop: 4, paddingBottom: 6 },
  searchBox: { flex: 1, minWidth: 0, minHeight: 40, borderRadius: 12, backgroundColor: colors.fill, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12 },
  // The field sits in its own grey box: no second focus ring around it in the browser build.
  searchInput: { flex: 1, minWidth: 0, fontSize: 16, color: colors.ink, paddingVertical: 8, ...((Platform.OS === "web" ? { outlineStyle: "none", outlineWidth: 0 } : {}) as object) },
  offline: { color: colors.muted, fontSize: 12.5, fontWeight: "600" },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  cancel: { minHeight: 44, paddingHorizontal: 10, justifyContent: "center" },
  cancelText: { color: colors.primary, fontSize: 15, fontWeight: "500" },
  group: { paddingTop: 20, paddingBottom: 6, paddingHorizontal: 16, color: colors.muted, fontSize: 13, fontWeight: "600" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 16 },
  rowOn: { marginHorizontal: 8, paddingHorizontal: 8, borderRadius: 10, backgroundColor: colors.brandSoft },
  rowText: { flex: 1, minWidth: 0, color: colors.ink, fontSize: 16 },
  rowTextOn: { fontWeight: "600" },
  spin: { transform: [{ scale: 0.75 }] },
  note: { color: colors.dangerText, fontSize: 13, fontWeight: "600" },
  skeleton: { paddingHorizontal: 16, paddingTop: 18, gap: 18 },
  bar: { height: 14, borderRadius: 7, backgroundColor: colors.strong },
  state: { paddingHorizontal: 16, paddingTop: 22, gap: 12, alignItems: "flex-start" },
  stateText: { color: colors.muted, fontSize: 15, lineHeight: 21 },
  retry: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.card, justifyContent: "center" },
  retryText: { color: colors.ink, fontSize: 14.5, fontWeight: "600" },
  account: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 60, paddingLeft: 16, paddingRight: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.hairline },
  avatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.strong, alignItems: "center", justifyContent: "center" },
  avatarText: { color: colors.secondary, fontSize: 14, fontWeight: "700" },
  name: { color: colors.ink, fontSize: 15, fontWeight: "600" },
  email: { color: colors.muted, fontSize: 12.5 },
});
