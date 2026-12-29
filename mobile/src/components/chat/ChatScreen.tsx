// The Assistant tab is the chat. One screen, as in ChatGPT: the header (☰
// for the chats, the model menu on the title, ⋯ for this chat, ✎ for a new
// one), the conversation or the empty state, and the question box. The tab
// bar stays below, so Scribe is one tap away mid-visit; there is no back
// arrow and nothing is pushed.
//
// The open chat is this screen's state, not a route: picking a chat in the
// drawer swaps it in place with a short fade (SWAP_MS), in a message list of
// its own that opens at its latest turn (MessageList). /chat/<id> and
// /chat/new?q= still work — they redirect here (?chat=&q=), and a question
// from a link waits in the box. On a cold start the chat used last is
// reopened if that was within 12 hours (lib/openChat.ts).
//
// Answers live in lib/chatStreams.ts, not here: opening another chat, or a
// new one, leaves an answer running, and it is saved into its own chat.
// While something here would be lost by a restart, lib/busy.ts holds an
// over-the-air update back: "chat-draft" (text or photos in the box) and
// "chat-overlay" (a sheet or dialog open); "chat-stream" and "dictation"
// are set by the stream store and the box themselves.
//
// The keyboard comes up only when the box is tapped: nothing here focuses
// it. It goes down when another chat or a new one is put on screen, and
// before anything opens over the chat (the drawer, a menu, a sheet, the
// viewer, a diagram full screen; on an iPad, Images and a row's menu from the
// sidebar), so it is not left up over it or handed back to the box as it
// closes. Dragging the conversation, or a new chat's greeting, puts it away
// too (MessageList, EmptyState). The box sits directly on the keyboard
// (KeyboardRoom, offset by the status bar this screen starts under); the tab
// bar hides while the keyboard is up and comes back once it is down.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, findNodeHandle, Keyboard, PanResponder, Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { api, ApiError } from "@/lib/api";
import { setBusy } from "@/lib/busy";
import { answerPlainText } from "@/lib/answerPlain";
import { editText, regenerateTarget } from "@/lib/chatActions";
import { downloadTranscript, singleAnswerMessages } from "@/lib/chatExport";
import { draftKey, fetchChat, messagePresentation, newKey, postChat, saveDraft, savedMessages } from "@/lib/chats";
import {
  answersEpoch, dismissAnswer, isAnswering, isHeld, liveAnswers, liveFor, onAnswersChange, questionBack, setViewed, startAnswer, stopAnswer, useLiveAnswer, type LiveAnswer, type Save,
} from "@/lib/chatStreams";
import { orderSourcesByCitation } from "@/lib/citations";
import { historyTurn } from "@/lib/figures";
import { pollImageJob, validJobId, type ImageJobDetail } from "@/lib/imageJobs";
import { setChatModel, useAssistantStatus, useChatModels } from "@/lib/models";
import { isOnline } from "@/lib/net";
import { translateLanguages } from "@/lib/notekit/requests";
import { chatToReopen, forgetOpenChat, rememberOpenChat, useAccount, useMe } from "@/lib/openChat";
import { ask, type AskPayload } from "@/lib/stream";
import { colors } from "@/lib/theme";
import { rememberLanguage, translateText } from "@/lib/translate";
import type { Attachment, ChatMessage, ChatSummary, Example, ImageJob, SavedChat, Source } from "@/lib/types";
import { Composer, type ComposerHandle } from "../Composer";
import { ImageViewer, type ViewedImage } from "../ImageViewer";
import { KeyboardRoom } from "../KeyboardRoom";
import { useReduceMotion } from "../RecordingPill";
import { Sheet } from "../Sheet";
import { SourcesSheet } from "../SourcesSheet";
import { TakeHomeSheet } from "../TakeHomeSheet";
import { ErrorBox, Loading, useToast } from "../ui";
import { sourcesLabel } from "./ActionRow";
import { conversationSize, validLimit } from "./budget";
import { ChatDrawer, useChatList } from "./ChatDrawer";
import { ChatHeader } from "./ChatHeader";
import { ChatMenu } from "./ChatMenu";
import { touchStarted, isEdgeSwipe, OPEN_AFTER_PT } from "./edgeSwipe";
import { EmptyState } from "./EmptyState";
import { chatMenuItems } from "./menus";
import { MenuRow } from "./MenuRow";
import { MessageList, type MessageListHandle, type RowActions, type Translations } from "./MessageList";
import { ModelMenu } from "./ModelMenu";
import { TranslateSheet } from "./TranslateSheet";
import { useChatActions, type ChatRef } from "./useChatActions";
import { VoiceConversation, type VoiceHandle } from "./VoiceConversation";

/** Picking another chat fades the new one in over 120 ms. */
export const SWAP_MS = 120;
/** From this window width (an iPad, or a wide window) the chats are a sidebar that stays: 768 pt. */
export const SIDEBAR_FROM_PT = 768;
/** What the box says when a question is sent before the saved chat is at hand. */
export const WAIT_TO_OPEN = "Wait for the chat to open";
export const OPEN_FIRST = "This chat didn't open — tap Try again first";
/** The long-press tip shows once on this phone, the first time an answer finishes. */
const TIP_KEY = "pa:tip:questionLongPress";

// The first chat screen of this run of the app: the one moment a chat is reopened.
let coldStart = true;

type Open = { key: string; id?: number; title?: string; pinned?: boolean };

const freshKey = () => `new:${newKey()}`;

/** A value components can listen to without the screen that owns it redrawing. */
export type Observable<T> = { get: () => T; set: (v: T) => void; subscribe: (fn: () => void) => () => void };
export function observable<T>(initial: T): Observable<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (v) => { if (v === value) return; value = v; listeners.forEach((l) => l()); },
    subscribe: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}

/** What a failed save says: the server's reason when it gave one (with what
 * to do about the 100-chat cap); otherwise that the next question saves it. */
export function saveFailedMessage(error?: string): string {
  if (!error) return "Not saved yet — it will save with your next question";
  if (/^Maximum \d+ saved chats/i.test(error)) return `${error.replace(/[.\s]+$/, "")}. Delete an old chat to keep saving.`;
  return error;
}

export function ChatScreen() {
  const params = useLocalSearchParams<{ chat?: string; q?: string }>();
  const qc = useQueryClient();
  const toast = useToast();
  const account = useAccount();
  const me = useMe();
  const status = useAssistantStatus();
  const models = useChatModels(account);
  const chats = useChatList();
  const reduce = useReduceMotion();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // A wide window keeps the chats beside the conversation; ☰ hides and shows them.
  const wide = width >= SIDEBAR_FROM_PT;
  const [sidebar, setSidebar] = useState(true);
  const isAdmin = me.data?.role === "admin";
  // The admin can hide sources: no pills, no "N sources".
  const showSources = status.data?.showSources !== false;
  const limit = validLimit(status.data?.conversationChars);

  const composer = useRef<ComposerHandle>(null);
  const list = useRef<MessageListHandle>(null);
  const [open, setOpenState] = useState<Open>(() => ({ key: freshKey() }));
  const openRef = useRef(open);
  const setOpen = useCallback((next: Open | ((o: Open) => Open)) => {
    openRef.current = typeof next === "function" ? next(openRef.current) : next;
    setOpenState(openRef.current);
  }, []);
  const [messages, setMessagesState] = useState<ChatMessage[]>([]);
  const messagesRef = useRef(messages);
  const setMessages = (next: ChatMessage[]) => { messagesRef.current = next; setMessagesState(next); };
  // The pictures a saved chat carries from before Create image was retired
  // (saved with it again, so they stay in the chat).
  const [chatImages, setChatImagesState] = useState<ImageJob[]>([]);
  const chatImagesRef = useRef(chatImages);
  const setChatImages = (next: ImageJob[]) => { chatImagesRef.current = next; setChatImagesState(next); };
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Whether the chat on screen is at hand: a new chat, or a saved one whose
  // messages have come (from the phone's cache, the server, or its answer
  // just in). Until then nothing can be asked in it: the question would be
  // saved over the chat without its earlier turns (the server replaces a
  // chat's payload on save). The box keeps the text and says why.
  const [ready, setReadyState] = useState(true);
  const readyRef = useRef(ready);
  const setReady = (next: boolean) => { readyRef.current = next; setReadyState(next); };
  const waitReasonRef = useRef<string | null>(null);
  // Bumped whenever the screen takes a newer conversation than the server
  // may have sent (an answer taken in): a load already on its way then
  // leaves the messages alone.
  const localTurns = useRef(0);
  const [saveFailed, setSaveFailedState] = useState(false);
  const saveFailedRef = useRef(false);
  const setSaveFailed = (next: boolean) => { saveFailedRef.current = next; setSaveFailedState(next); };
  // Whether the box holds text: heard without redrawing this screen (a
  // keystroke must redraw only the box); the busy flag reads it.
  const [typed] = useState(() => observable(false));
  const [pictures, setPicturesState] = useState<Attachment[]>([]);
  const picturesRef = useRef(pictures);
  const setPictures = (next: Attachment[]) => { picturesRef.current = next; setPicturesState(next); };
  const [scrolled, setScrolled] = useState(false);
  // The question just sent: it scrolls to the top while its answer grows below.
  const [pinned, setPinned] = useState<number | null>(null);
  const [tipAt, setTipAt] = useState<number | null>(null);

  const [drawer, setDrawer] = useState(false);
  // The drawer closed by the scrim, a swipe or the back gesture (not by
  // picking something): VoiceOver's focus goes back to ☰ once it has slid
  // away and is gone (onClosed).
  const drawerButton = useRef<View>(null);
  const focusBack = useRef(false);
  const closeDrawer = () => { focusBack.current = true; setDrawer(false); };
  const drawerClosed = () => {
    if (!focusBack.current) return;
    focusBack.current = false;
    setTimeout(() => {
      const button = drawerButton.current as unknown as { focus?: () => void } | null;
      if (!button) return;
      if (Platform.OS === "web") { button.focus?.(); return; }
      const tag = findNodeHandle(drawerButton.current);
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    }, 50);
  };
  const [modelMenu, setModelMenu] = useState(false);
  const [chatMenu, setChatMenu] = useState(false);
  const [questionMenu, setQuestionMenu] = useState<number | null>(null);
  const [sheet, setSheet] = useState<{ sources: Source[]; focus?: string; question?: string } | null>(null);
  const [viewing, setViewing] = useState<ViewedImage | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const voice = useRef<VoiceHandle>(null);
  const [takehome, setTakehome] = useState<string | null>(null);
  const [translateFor, setTranslateFor] = useState<number | null>(null);
  const [translated, setTranslated] = useState<Translations>({});
  const [translating, setTranslating] = useState<{ index: number; lang: string } | null>(null);
  const languages = useQuery({ queryKey: ["translate-languages"], queryFn: translateLanguages, staleTime: 3_600_000 });
  const examples = useQuery({
    queryKey: ["examples"],
    queryFn: () => api.get<{ examples: Example[] }>("/clinical-assistant/examples").then((r) => r.examples || []),
    staleTime: 10 * 60_000,
  });

  const live = useLiveAnswer(open.key, open.id);
  const answering = isAnswering(live);
  // While an answer is written: the conversation before it, and its question.
  // Once it is in (and being saved): the whole conversation with it.
  const shown = useMemo(
    () => (live?.phase === "streaming" ? [...live.before, live.question] : live?.messages && live.phase !== "failed" ? live.messages : messages),
    [live, messages],
  );
  const hasAnswer = shown.some((m) => m.role === "assistant");
  const waitReason = ready ? null : loadError ? OPEN_FIRST : WAIT_TO_OPEN;
  useEffect(() => { waitReasonRef.current = waitReason; });
  const summary = open.id ? (chats.data || []).find((c) => c.id === open.id) : undefined;
  const title = summary?.title || open.title || "";
  const pinnedChat = summary ? !!summary.pinned : !!open.pinned;

  // Stop, or a failed answer: the question and its photos go back in the box,
  // ahead of anything typed since (a blank line between).
  const putBack = (question: ChatMessage) => {
    const back = questionBack(question, composer.current?.getText() || "", picturesRef.current);
    composer.current?.setText(back.text);
    setPictures(back.pictures);
  };

  // The tip about long-pressing a question: once on this phone, under the
  // question whose answer has just finished.
  const offerTip = (questionIndex: number) => {
    AsyncStorage.getItem(TIP_KEY).then((seen) => { if (!seen && questionIndex >= 0) setTipAt(questionIndex); }).catch(() => {});
  };
  const dismissTip = () => {
    setTipAt(null);
    AsyncStorage.setItem(TIP_KEY, "1").catch(() => {});
  };

  // Saving the chat with its pictures (those it was saved with before Create image was retired).
  // A save that lands after a sign-out leaves the next person's caches alone.
  const persist = async (all: ChatMessage[], id: number | undefined, images: ImageJob[]) => {
    const at = answersEpoch();
    const saved = await postChat({ id, messages: all, generatedImageJobs: images });
    if (answersEpoch() !== at) return saved;
    qc.setQueryData<SavedChat>(["chat", String(saved.id)], (was) => ({
      id: saved.id, title: saved.title || was?.title || "", payload: { version: 2, messages: all, ...(images.length ? { generatedImageJobs: images } : {}) },
    }));
    qc.invalidateQueries({ queryKey: ["chats"] });
    return saved;
  };

  // ── An answer that has finished, failed, or couldn't be saved ─────────
  // Taken into the chat on screen as soon as the store says so (and when a
  // chat is opened whose answer ended while it was away).
  const adopt = (rec: LiveAnswer | null) => {
    if (!rec || isAnswering(rec)) return;
    const o = openRef.current;
    if (rec.key !== o.key && !(rec.chatId && rec.chatId === o.id)) return;
    localTurns.current++;
    setReady(true);
    if (rec.phase === "saved" || rec.phase === "unsaved") {
      const all = rec.messages || [];
      setMessages(all);
      const reply = all[all.length - 1];
      const count = reply ? orderSourcesByCitation(reply.content, reply.sources || []).sources.length : 0;
      AccessibilityInfo.announceForAccessibility(showSources && count ? `Answer ready, ${sourcesLabel(count)}` : "Answer ready");
      if (!rec.detached) offerTip(all.length - 2);
    }
    // Voice conversation, if this was its question: read the answer aloud.
    if (rec.phase === "failed") voice.current?.answered(null);
    else voice.current?.answered((rec.messages || [])[(rec.messages || []).length - 1]?.content || "");
    if (rec.phase === "saved") {
      setSaveFailed(false);
      const wasNew = !o.id;
      setOpen((was) => ({ ...was, id: rec.chatId, title: was.title || rec.title }));
      if (wasNew) composer.current?.useDraft(draftKey(account, rec.chatId), { keep: true });
      rememberOpenChat(account, rec.chatId);
    } else if (rec.phase === "unsaved") {
      setSaveFailed(true);
      toast(saveFailedMessage(rec.error), { error: true });
    } else if (rec.phase === "failed") {
      setMessages(rec.before);
      setPinned(null);
      putBack(rec.question);
      toast(rec.error || "The assistant couldn't answer", { error: true });
    }
    dismissAnswer(rec.key);
  };
  // An answer that ends out of sight but couldn't be saved, or failed, is
  // held for its chat (the drawer marks it); a toast says so once.
  const toldHeld = useRef(new Set<string>());
  const tellHeld = () => {
    const o = openRef.current;
    for (const a of liveAnswers()) {
      if (!isHeld(a) || toldHeld.current.has(a.key) || a.key === o.key || (a.chatId && a.chatId === o.id)) continue;
      toldHeld.current.add(a.key);
      const q = a.question.content.length > 40 ? `${a.question.content.slice(0, 40).trimEnd()}…` : a.question.content;
      toast(a.phase === "unsaved" ? `“${q}” wasn't saved — open it from your chats` : `“${q}” wasn't answered — open it from your chats to try again`, { error: true });
    }
  };
  const adoptRef = useRef(adopt);
  const tellHeldRef = useRef(tellHeld);
  useEffect(() => { adoptRef.current = adopt; tellHeldRef.current = tellHeld; });
  useEffect(() => onAnswersChange(() => {
    adoptRef.current(liveFor(openRef.current.key, openRef.current.id));
    tellHeldRef.current();
  }), []);

  // ── Which chat is on screen ──────────────────────────────────────────
  useEffect(() => { setViewed({ key: open.key, chatId: open.id }); }, [open.key, open.id]);
  useEffect(() => () => setViewed(null), []);

  const [fade] = useState(() => new Animated.Value(1));
  const swap = (change: () => void) => {
    change();
    setScrolled(false);
    if (reduce) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: SWAP_MS, useNativeDriver: Platform.OS !== "web" }).start();
  };

  /** Puts another chat on screen, in place: its messages (if at hand), and the box holding its draft. */
  const showChat = (next: Open, msgs: ChatMessage[], opts: { images?: ImageJob[]; loading?: boolean; text?: string } = {}) => {
    // The keyboard goes down; a tap on the box brings it back.
    Keyboard.dismiss();
    swap(() => {
      setOpen(next);
      setMessages(msgs);
      setChatImages(opts.images || []);
      setLoading(!!opts.loading);
      setReady(!opts.loading);
      setLoadError(null);
      setSaveFailed(false);
      setTranslated({});
      setTranslating(null);
      setTranslateFor(null);
      setSheet(null);
      setPictures([]);
      setPinned(null);
      setTipAt(null);
      composer.current?.useDraft(draftKey(account, next.id), opts.text !== undefined ? { text: opts.text } : undefined);
    });
    // An answer for it that ended while it was away (couldn't be saved, or failed).
    adopt(liveFor(next.key, next.id));
  };

  // `turns` is localTurns as it was before the chat was put on screen: an
  // answer taken in as it opened (one that ended while it was away) counts
  // as newer than what the server sends.
  const load = (id: number, quiet = false, turns = localTurns.current) => {
    qc.fetchQuery({ queryKey: ["chat", String(id)], queryFn: () => fetchChat(id), staleTime: 15_000 })
      .then((saved) => {
        if (openRef.current.id !== id) return;
        if (localTurns.current !== turns) {
          // An answer was taken in meanwhile: what is on screen is newer,
          // and so is what the phone keeps for next time. The chat's
          // pictures are the server's and the screen's together.
          const own = chatImagesRef.current;
          const images = [...(saved?.payload?.generatedImageJobs || []).filter((j) => !own.some((o) => o.jobId === j.jobId)), ...own];
          setChatImages(images);
          qc.setQueryData<SavedChat>(["chat", String(id)], {
            id, title: saved?.title || openRef.current.title || "",
            payload: { version: 2, messages: messagesRef.current, ...(images.length ? { generatedImageJobs: images } : {}) },
          });
          // An answer that couldn't be saved while the chat was away: one
          // more try now that the chat is open (once; otherwise it saves
          // with the next question, as the toast said).
          if (saveFailedRef.current) {
            const all = messagesRef.current;
            persist(all, id, images).then(() => { if (openRef.current.id === id && messagesRef.current === all) setSaveFailed(false); }).catch(() => {});
          }
        } else {
          if (!liveFor(openRef.current.key, id)) setMessages(savedMessages(saved?.payload));
          setChatImages(saved?.payload?.generatedImageJobs || []);
        }
        if (saved?.title) setOpen((o) => ({ ...o, title: saved.title }));
        setLoading(false);
        setReady(true);
        setLoadError(null);
      })
      .catch(() => {
        if (openRef.current.id !== id) return;
        setLoading(false);
        if (quiet) {
          // Deleted elsewhere since: a new chat, without a word.
          forgetOpenChat(account);
          showChat({ key: freshKey() }, []);
          return;
        }
        setLoadError("Couldn't open this chat");
      });
  };

  /** Opens a saved chat in place. `text` waits in the box (a link's question). */
  const openSaved = (id: number, opts: { text?: string; quiet?: boolean } = {}) => {
    setDrawer(false);
    const o = openRef.current;
    if (o.id === id) {
      if (opts.text !== undefined) composer.current?.setText(opts.text);
      return;
    }
    const rec = liveFor(null, id);
    const known = (qc.getQueryData<ChatSummary[]>(["chats"]) || []).find((c) => c.id === id);
    const cached = qc.getQueryData<SavedChat>(["chat", String(id)]);
    // Counted before showChat takes in an answer that ended while the chat was away.
    const turns = localTurns.current;
    showChat({ key: rec?.key ?? `chat:${id}`, id, title: cached?.title || known?.title, pinned: known?.pinned },
      cached ? savedMessages(cached.payload) : [], { images: cached?.payload?.generatedImageJobs, loading: !cached, text: opts.text });
    load(id, opts.quiet, turns);
    // A cold start's reopening isn't the person using the chat.
    if (!opts.quiet) rememberOpenChat(account, id);
  };

  /** ✎ New chat: a fresh, empty chat with its greeting and starters, the
   * keyboard down (the box is not focused: a tap on it brings the keyboard
   * up). On a chat that is already new and empty, only the box's text. */
  const startNew = (opts: { text?: string } = {}) => {
    setDrawer(false);
    forgetOpenChat(account);
    const o = openRef.current;
    const empty = !o.id && !messagesRef.current.length && !liveFor(o.key);
    if (!empty) showChat({ key: freshKey() }, [], { text: opts.text });
    else {
      Keyboard.dismiss();
      if (opts.text !== undefined) composer.current?.setText(opts.text);
    }
  };

  const openPending = (rec: LiveAnswer) => {
    setDrawer(false);
    if (openRef.current.key === rec.key) return;
    showChat({ key: rec.key, id: rec.chatId }, rec.before);
    // A new chat whose first answer couldn't be saved: one more try now it
    // is open. Meanwhile nothing is asked in it (a question's save would
    // make a second chat of the same conversation).
    if (rec.phase === "unsaved" && !rec.chatId && rec.messages) {
      const all = rec.messages;
      setReady(false);
      persist(all, undefined, chatImagesRef.current).then((saved) => {
        if (openRef.current.key !== rec.key || openRef.current.id) return;
        setSaveFailed(false);
        setOpen((was) => ({ ...was, id: saved.id, title: was.title || saved.title }));
        composer.current?.useDraft(draftKey(account, saved.id), { keep: true });
        rememberOpenChat(account, saved.id);
      }).catch(() => {}).finally(() => { if (openRef.current.key === rec.key) setReady(true); });
    }
  };

  // ── A link: /chat/<id> and /chat/new?q= arrive here as ?chat=&q= ─────
  useEffect(() => {
    const chat = params.chat;
    const q = params.q;
    if (!chat && q === undefined) return;
    coldStart = false;
    // Once this render is done: opening a chat redraws this screen.
    const t = setTimeout(() => {
      router.setParams({ chat: undefined, q: undefined });
      const id = Number(chat);
      if (chat && chat !== "new" && Number.isInteger(id) && id > 0) openSaved(id, { text: q });
      else startNew({ text: q });
    }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.chat, params.q]);

  // ── The account is known: its draft, and on a cold start its last chat ──
  useEffect(() => {
    if (!account) return;
    const o = openRef.current;
    const hasTyped = !!composer.current?.getText();
    composer.current?.useDraft(draftKey(account, o.id), hasTyped ? { keep: true } : undefined);
    if (!coldStart) return;
    coldStart = false;
    chatToReopen(account).then((id) => {
      const now = openRef.current;
      // Something has happened meanwhile (a question, a chat picked, a link): leave it.
      if (!id || now.id || messagesRef.current.length || liveFor(now.key)) return;
      openSaved(id, { quiet: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account]);

  // ── Busy flags: an update waits while these would be lost ─────────────
  const onHasText = useCallback((has: boolean) => {
    typed.set(has);
    setBusy("chat-draft", has || picturesRef.current.length > 0);
  }, [typed]);
  useEffect(() => {
    setBusy("chat-draft", typed.get() || pictures.length > 0);
    return () => setBusy("chat-draft", false);
  }, [typed, pictures]);
  const overlay = (drawer && !wide) || takehome !== null || translateFor !== null || !!sheet || chatMenu || modelMenu || questionMenu !== null;
  const headerActions = useChatActions({
    onRenamed: (c, t) => { if (c.id && c.id === openRef.current.id) setOpen((o) => ({ ...o, title: t })); },
    onPinned: (c, p) => { if (c.id && c.id === openRef.current.id) setOpen((o) => ({ ...o, pinned: p })); },
    onDeleted: (c) => removedChat(c),
  });
  const overlayOpen = overlay || headerActions.open;
  useEffect(() => {
    setBusy("chat-overlay", overlayOpen);
    return () => setBusy("chat-overlay", false);
  }, [overlayOpen]);
  // A turn of Voice conversation is lost by a restart, as a spoken question is.
  useEffect(() => {
    setBusy("voice-conversation", voiceOpen);
    return () => setBusy("voice-conversation", false);
  }, [voiceOpen]);

  // A deleted chat that was on screen gives way to a new one; its draft goes with it.
  const removedChat = (c: ChatRef) => {
    const o = openRef.current;
    if (!((c.id && c.id === o.id) || (c.key && c.key === o.key))) return;
    forgetOpenChat(account);
    showChat({ key: freshKey() }, []);
    const gone = draftKey(account, c.id);
    if (c.id && gone) saveDraft(gone, "");
  };

  // ── Images an answer drew, polled (the website's attachImageJobs) ─────
  const [imageJobState, setImageJobState] = useState<Record<string, ImageJobDetail>>({});
  const imagePollers = useRef<Record<string, () => void>>({});
  useEffect(() => {
    const ids = new Set<string>();
    shown.forEach((m) => (m.imageJobs || []).forEach((j) => { if (validJobId(j.jobId)) ids.add(j.jobId); }));
    chatImages.forEach((j) => { if (validJobId(j.jobId)) ids.add(j.jobId); });
    ids.forEach((id) => {
      if (imagePollers.current[id]) return;
      imagePollers.current[id] = pollImageJob(id, (job) => setImageJobState((s) => ({ ...s, [id]: job })));
    });
    Object.keys(imagePollers.current).forEach((id) => {
      if (ids.has(id)) return;
      imagePollers.current[id]();
      delete imagePollers.current[id];
    });
  }, [shown, chatImages]);
  useEffect(() => () => Object.values(imagePollers.current).forEach((stopPoll) => stopPoll()), []);

  // ── Asking ───────────────────────────────────────────────────────────
  // `historyBase` lets Regenerate resend the question against the history it
  // computed; `sendPictures` is false only for Regenerate: the replayed
  // question keeps its photos on screen, but the request carries none, as
  // the website's regenerateMessage sends only the composer's photos.
  // `fromBox` is false for a starter pill: its question is asked on its own,
  // and what the box holds (text, photos) stays there, unsent.
  // True once the question is asked (Voice conversation waits for its answer).
  const submit = (question: string, pics: Attachment[] = [], historyBase?: ChatMessage[], sendPictures = true, fromBox = true): boolean => {
    const q = question.trim();
    if (!q) return false;
    if (isAnswering(liveFor(openRef.current.key, openRef.current.id))) return false; // Return does nothing while an answer streams
    // A saved chat still opening (or that couldn't open): the text stays in the box.
    if (!readyRef.current) {
      toast(waitReasonRef.current || WAIT_TO_OPEN, { error: true });
      return false;
    }
    if (!isOnline()) {
      toast("You're offline — the assistant needs a connection", { error: true });
      // The question waits in the box, unless a starter's would replace what is there.
      if (fromBox || !composer.current?.getText()) composer.current?.setText(q);
      if (fromBox) setPictures(pics);
      return false;
    }
    const o = openRef.current;
    const before = historyBase ?? messagesRef.current;
    const mine: ChatMessage = { role: "user", content: q, ...(pics.length ? { attachments: pics } : {}) };
    if (fromBox) {
      composer.current?.setText("");
      setPictures([]);
    }
    const wire = sendPictures ? pics : [];
    const body: AskPayload = {
      message: q,
      idempotencyKey: newKey(),
      // Each turn's figures go as {type, title, alt} only; the server recalls them to the model.
      history: before.map(historyTurn),
      includeContext: true,
      ...(wire.length ? { images: wire.map((p) => ({ dataBase64: p.dataBase64, mimeType: p.mimeType })) } : {}),
      ...(models.model ? { chatModel: models.model } : {}),
    };
    const images = chatImagesRef.current;
    const save: Save = async (all, id) => {
      try {
        return await persist(all, id, images);
      } catch (e: any) {
        throw new Error(e instanceof ApiError && e.status ? e.message : "");
      }
    };
    setTipAt(null);
    setPinned(before.length);
    startAnswer({ key: o.key, chatId: o.id, before, question: mine, payload: body, run: ask, save });
    rememberOpenChat(account, o.id);
    return true;
  };

  // A starter pill: its question, asked on its own (EmptyState).
  const askStarter = (prompt: string) => submit(prompt, [], undefined, true, false);

  const stop = () => {
    const rec = stopAnswer(openRef.current.key);
    if (!rec) return;
    setPinned(null);
    putBack(rec.question);
  };

  const lastAssistant = shown.length && shown[shown.length - 1].role === "assistant" ? shown.length - 1 : -1;

  // A question copies as typed. An answer copies its words (lib/answerPlain.ts:
  // no Markdown marks, citations as the chips' numbers, its sources named at
  // the end), as shown: the translation while one shows (with the sources it
  // dropped), an old clipped answer's retained full text. the owner, 2026-12-04:
  // the website copies the raw Markdown, which pasted badly. A question says
  // so; an answer's Copy ticks instead (the action row).
  const copy = async (m: ChatMessage) => {
    if (m.role === "user") {
      await Clipboard.setStringAsync(m.content);
      toast("Question copied");
      return;
    }
    const translation = translated[shown.indexOf(m)];
    const answer = messagePresentation(m).answer;
    // A translation is numbered by the answer as shown and translated from the
    // message's text, as MessageList's Answer draws it; the sources it dropped
    // are listed too, as they are under it on the screen.
    await Clipboard.setStringAsync(translation
      ? answerPlainText(translation.text, m.sources, { shown: answer, original: m.content })
      : answerPlainText(answer, m.sources));
  };

  const edit = (index: number) => composer.current?.setText(editText(shown[index]));

  const regenerate = (index: number) => {
    if (answering) { toast("Assistant is still finishing the current answer", { error: true }); return; }
    if (index !== lastAssistant) { toast("Only the latest answer can be regenerated in this chat.", { error: true }); return; }
    const target = regenerateTarget(shown, index);
    if (!target) { toast("No question precedes this answer to regenerate.", { error: true }); return; }
    setMessages(target.before);
    submit(target.question.content, target.question.attachments || [], target.before, false);
  };

  // This chat, for the header's ⋯, the + menu's Export PDF and each answer's own.
  const chatRef: ChatRef = { id: open.id, key: open.key, title: title || "Chat", pinned: pinnedChat, messages: shown, generatedImageJobs: chatImages };

  // Patient take home, from an answer's own row: written from THAT answer
  // (an old clipped one from its retained full text, as it is shown).
  const openTakeHome = (index: number) => {
    const m = shown[index];
    const answer = m && m.role === "assistant" ? messagePresentation(m).answer : "";
    if (answer.trim()) setTakehome(answer);
  };
  // Export PDF from an answer's own row: that answer and its question only,
  // through the chat's own export (the server names the PDF after the question).
  const exportAnswerPdf = (index: number) => {
    const messages = singleAnswerMessages(shown, index);
    if (messages) headerActions.ask.exportPdf({ ...chatRef, messages, generatedImageJobs: undefined });
  };

  const translateMessage = async (index: number, target: string) => {
    setTranslateFor(null);
    const m = shown[index];
    if (!m || !m.content.trim()) return;
    rememberLanguage(target);
    setTranslating({ index, lang: target });
    // A translation that comes back after another chat is opened is dropped:
    // it belongs to an answer no longer on screen.
    const key = openRef.current.key;
    const here = () => openRef.current.key === key;
    try {
      const r = await translateText(m.content, target);
      if (!r.success) throw new Error(r.error || "Translation failed");
      if (here()) setTranslated((t) => ({ ...t, [index]: { lang: target, text: r.translated || "" } }));
    } catch (e: any) {
      if (here()) toast(e.message || "Translation failed", { error: true });
    } finally {
      if (here()) setTranslating(null);
    }
  };
  const showOriginal = (index: number) => { setTranslateFor(null); setTranslated((t) => { const next = { ...t }; delete next[index]; return next; }); };

  // Rows are memoized, so their controls get these once; each call still
  // reaches the latest render's own handlers.
  // An ask-back's option: asked as the next question, the box left alone.
  const choose = (option: string) => { Keyboard.dismiss(); submit(option, [], undefined, true, false); };

  const handlers = useRef({ copy, edit, regenerate, showOriginal, dismissTip, choose, openTakeHome, exportAnswerPdf });
  useEffect(() => { handlers.current = { copy, edit, regenerate, showOriginal, dismissTip, choose, openTakeHome, exportAnswerPdf }; });
  const rowActions = useMemo<RowActions>(() => ({
    copy: (m) => handlers.current.copy(m),
    edit: (index) => handlers.current.edit(index),
    regenerate: (index) => handlers.current.regenerate(index),
    takeHome: (index) => { Keyboard.dismiss(); handlers.current.openTakeHome(index); },
    exportPdf: (index) => { Keyboard.dismiss(); handlers.current.exportAnswerPdf(index); },
    showOriginal: (index) => handlers.current.showOriginal(index),
    // Each opens a sheet or the viewer over the chat: the keyboard goes down first.
    setSheet: (sheet) => { Keyboard.dismiss(); setSheet(sheet); },
    setViewing: (image) => { Keyboard.dismiss(); setViewing(image); },
    translate: (index) => { Keyboard.dismiss(); setTranslateFor(index); },
    questionMenu: (index) => { Keyboard.dismiss(); handlers.current.dismissTip(); setQuestionMenu(index); },
    dismissTip: () => handlers.current.dismissTip(),
    choose: (option) => handlers.current.choose(option),
  }), []);

  // ── The left-edge swipe opens the chats ──────────────────────────────
  // (the keyboard goes down first, as for ☰).
  const [edgePan] = useState(() => {
    let startX = 0;
    const openDrawer = () => { Keyboard.dismiss(); setDrawer(true); };
    return PanResponder.create({
      onStartShouldSetPanResponderCapture: (e) => { startX = e.nativeEvent.pageX; touchStarted(); return false; },
      onMoveShouldSetPanResponderCapture: (_e, g) => isEdgeSwipe(startX, g.dx, g.dy),
      onPanResponderMove: (_e, g) => { if (g.dx > OPEN_AFTER_PT) openDrawer(); },
      onPanResponderRelease: (_e, g) => { if (g.dx > OPEN_AFTER_PT / 2 || g.vx > 0.3) openDrawer(); },
    });
  });

  const isNew = !open.id && !shown.length;
  const current = { key: open.key, id: open.id };
  let body;
  if (loading && !shown.length) body = <Loading />;
  else if (loadError && !shown.length) body = <ErrorBox message={loadError} onRetry={() => { if (open.id) { setLoadError(null); setLoading(true); load(open.id); } }} />;
  else if (isNew) body = <EmptyState name={me.data?.name} examples={examples.data} chatKey={open.key} onAsk={askStarter} />;
  else {
    body = (
      <MessageList
        // A list of its own for each chat: one opened (or switched to) starts
        // at its end, never at the scroll position of the chat before it.
        key={open.key}
        ref={list}
        messages={shown}
        live={live}
        translated={translated}
        translating={translating}
        imageJobState={imageJobState}
        chatImages={chatImages}
        showSources={showSources}
        pinned={pinned}
        tipAt={tipAt}
        on={rowActions}
        onScrolled={setScrolled}
      />
    );
  }

  const questionAt = questionMenu !== null ? shown[questionMenu] : null;
  const lastQuestion = [...shown].reverse().find((m) => m.role === "user")?.content;
  const drawerProps = {
    current,
    onPick: (c: ChatSummary) => openSaved(c.id),
    onPickPending: openPending,
    onNew: () => startNew(),
    // The keyboard goes down first: on an iPad the sidebar is beside a box that may be focused.
    onAccount: () => { Keyboard.dismiss(); setDrawer(false); router.navigate("/more"); },
    onRenamed: (c: ChatRef, t: string) => { if (c.id && c.id === openRef.current.id) setOpen((o) => ({ ...o, title: t })); },
    onPinned: (c: ChatRef, p: boolean) => { if (c.id && c.id === openRef.current.id) setOpen((o) => ({ ...o, pinned: p })); },
    onDeleted: (c: ChatRef) => removedChat(c),
  };

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[st.screen, wide && { flexDirection: "row" }]}>
      {wide && (sidebar || drawer) ? <ChatDrawer open docked onClose={() => { setSidebar(false); setDrawer(false); }} {...drawerProps} /> : null}
      <View style={{ flex: 1 }} {...edgePan.panHandlers} testID="chat-screen">
        <ChatHeader
          drawerButtonRef={drawerButton}
          title={title}
          saveFailed={saveFailed}
          model={models.model}
          canChooseModel={models.choices.length > 0}
          hasAnswer={hasAnswer && !!open.id}
          scrolled={scrolled}
          onDrawer={() => {
            if (!wide) { Keyboard.dismiss(); focusBack.current = false; setDrawer(true); }
            else if (sidebar || drawer) { setSidebar(false); setDrawer(false); }
            else setSidebar(true);
          }}
          onModel={() => { Keyboard.dismiss(); setModelMenu(true); }}
          onMore={() => { Keyboard.dismiss(); setChatMenu(true); }}
          onNew={() => startNew()}
        />
        {/* This view starts under the status bar, not at the screen's top: the
            room for the keyboard is offset by as much (KeyboardRoom.tsx). */}
        <KeyboardRoom offset={insets.top}>
          <Animated.View style={{ flex: 1, opacity: fade }}>{body}</Animated.View>
          <Composer
            ref={composer}
            onHasText={onHasText}
            onSend={(text) => submit(text, pictures)}
            busy={answering}
            waitReason={waitReason}
            onStop={answering ? stop : undefined}
            pictures={pictures}
            onPictures={setPictures}
            hasAnswer={hasAnswer}
            isAdmin={isAdmin}
            onExportPdf={() => headerActions.ask.exportPdf(chatRef)}
            onVoice={() => setVoiceOpen(true)}
            onTranscript={() => downloadTranscript({ title: chatRef.title, messages: shown, generatedImageJobs: chatImages }).catch((e) => toast(e?.message || "The transcript couldn't be saved", { error: true }))}
            conversationChars={conversationSize(shown)}
            limit={limit}
            onNewChat={() => startNew()}
          />
        </KeyboardRoom>
      </View>

      {!wide ? <ChatDrawer open={drawer} onClose={closeDrawer} onClosed={drawerClosed} {...drawerProps} /> : null}
      <ModelMenu open={modelMenu} configured={models.configured} choices={models.choices} model={models.model}
        onChoose={(m) => { setChatModel(m, account); setModelMenu(false); }} onClose={() => setModelMenu(false)} />
      <ChatMenu open={chatMenu} title={title || "Chat"} items={chatMenuItems({ pinned: pinnedChat })} onClose={() => setChatMenu(false)}
        onChoose={(key) => {
          if (key === "rename") headerActions.ask.rename(chatRef);
          else if (key === "pin") headerActions.ask.pin(chatRef);
          else if (key === "delete") headerActions.ask.delete(chatRef);
        }} />
      {headerActions.dialogs}
      <Sheet open={questionMenu !== null} onClose={() => setQuestionMenu(null)} grabber closeLabel="Close question options" testID="question-menu">
        {questionAt ? (
          <>
            <MenuRow item={{ key: "copy", label: "Copy", icon: "copy" }} onPress={() => { setQuestionMenu(null); copy(questionAt); }} />
            <MenuRow item={{ key: "edit", label: "Edit", icon: "edit" }} onPress={() => { const i = questionMenu!; setQuestionMenu(null); edit(i); }} />
            <MenuRow item={{ key: "translate", label: "Translate", icon: "web" }} onPress={() => {
              const i = questionMenu!;
              setQuestionMenu(null);
              setTimeout(() => setTranslateFor(i), Platform.OS === "ios" ? 450 : 0);
            }} />
          </>
        ) : null}
      </Sheet>
      <TranslateSheet open={translateFor !== null} languages={languages.data || []} current={translateFor !== null ? translated[translateFor]?.lang : undefined}
        onPick={(code) => { if (translateFor !== null) translateMessage(translateFor, code); }}
        onShowOriginal={() => { if (translateFor !== null) showOriginal(translateFor); }}
        onClose={() => setTranslateFor(null)} />
      <SourcesSheet sources={sheet?.sources || null} focus={sheet?.focus} question={sheet?.question} isAdmin={isAdmin} onClose={() => setSheet(null)} />
      <TakeHomeSheet visible={takehome !== null} answer={takehome || ""} onClose={() => setTakehome(null)} />
      <ImageViewer image={viewing} onClose={() => setViewing(null)} />
      <VoiceConversation ref={voice} open={voiceOpen} lastQuestion={lastQuestion} onAsk={(q) => submit(q)} onClose={() => setVoiceOpen(false)} />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.card },
});
