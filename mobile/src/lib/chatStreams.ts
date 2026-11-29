// Answers that outlive the screen. A question's answer streams into a small
// store here, keyed by the chat it belongs to, not into the chat screen: so
// opening another chat, or starting a new one, leaves the answer running,
// and when it ends it is saved into its own chat — never into whichever
// chat happens to be open by then. While it runs, that chat's row in the
// drawer shows a spinner (useLiveAnswers), and opening it again shows the
// question with "Still writing the answer…" until the answer is in.
//
// A chat is named by its screen key (`chat:<id>`, or `new:<random>` for one
// not saved yet) and, once saved, its id. The chat screen says which chat it
// is showing (setViewed): an answer that finishes on screen waits for the
// screen to take it (dismissAnswer); one that finishes in the background is
// saved and let go, the saved chat being in the query cache by then. One
// that couldn't be saved, or failed, is held (isHeld) until the screen comes
// back to its chat, so the person still sees what happened: the drawer lists
// a new chat's held answer ("Not saved", "Answer failed") as it lists one
// still being written, and the screen says so with a toast when it ends.
//
// Stop takes the question back (stopAnswer: nothing is saved for the turn);
// deleting a chat stops its answer first (discardChat). While any answer
// streams, saves or is held, "chat-stream" is set in lib/busy.ts, so an
// update never restarts the app under it (a held answer lives only here).
//
// Signing out forgets every answer (forgetAllAnswers, from app/_layout.tsx):
// each running request is aborted, and an answer whose save was already on
// its way is never put back in the store — nothing of one person's is shown
// to, or saved for, whoever signs in next.
//
// The request itself is the caller's (lib/stream.ts's ask), handed in, so
// this store has no network code of its own and can be tested off-device.
import { useSyncExternalStore } from "react";

import { setBusy } from "./busy";
import type { ChatMessage, Figure, ImageJob, Source } from "./types";

export type AnswerPhase = "streaming" | "saving" | "saved" | "unsaved" | "failed";

/** One line of the status line's step list (the website's progress list). */
export type Step = { key: string; label: string; state: "active" | "done" };

export type LiveAnswer = {
  key: string;
  chatId?: number;
  /** The title the server gave the chat when it was saved. */
  title?: string;
  phase: AnswerPhase;
  /** The conversation before this question. */
  before: ChatMessage[];
  question: ChatMessage;
  /** The status line: the client's own words, then the server's, verbatim. */
  status: string;
  steps: Step[];
  /** This answer's sources, once the server has sent them. */
  sources: Source[];
  /** The answer so far. */
  partial: string;
  /** The whole conversation with the answer, once it is in. */
  messages?: ChatMessage[];
  /** Why it failed, or couldn't be saved. */
  error?: string;
  /** Left by the screen while it was still being written. */
  detached: boolean;
};

export type Got = { answer: string; sources: Source[]; imageJobs: ImageJob[]; figures?: Figure[] };
type Handlers = { onStatus?: (text: string) => void; onSources?: (sources: Source[]) => void; onText?: (text: string) => void };
export type Run = (payload: any, handlers: Handlers, signal: AbortSignal) => Promise<Got>;
export type Save = (messages: ChatMessage[], chatId: number | undefined) => Promise<{ id: number; title?: string }>;

// The client's own status texts (the server's are shown as they come).
export const SEARCHING = "Searching the clinical library…";
export const STILL_WRITING = "Still writing the answer…";
export const foundSources = (n: number) => `Found ${n} source${n === 1 ? "" : "s"}`;

// The streaming text is drawn at most this often (every token would redraw
// the whole answer's Markdown): 120 ms.
export const PAINT_MS = 120;

// ── The step list (public/js/clinicalAssistant.js's updateLoadingMessage) ──
// Retrieval runs before the stream opens, so both first steps start at once;
// the sources event ticks both. The server's two known statuses move the
// fixed steps; any other status becomes a step of its own.
const KNOWN: Record<string, { done: string[]; active?: [string, string] }> = {
  "Sources checked; preparing answer...": { done: ["analyze", "search"] },
  "Generating answer...": { done: ["analyze", "search"], active: ["write", "Writing the answer"] },
};

export function firstSteps(): Step[] {
  return [
    { key: "analyze", label: "Analyzing the question", state: "active" },
    { key: "search", label: "Searching the clinical library", state: "active" },
  ];
}

function setStep(steps: Step[], key: string, label: string | null, state: Step["state"]): Step[] {
  const at = steps.findIndex((s) => s.key === key);
  if (at === -1) return [...steps, { key, label: label || key, state }];
  return steps.map((s, i) => (i === at ? { key, label: label || s.label, state } : s));
}

const finishActive = (steps: Step[]): Step[] => steps.map((s) => (s.state === "active" ? { ...s, state: "done" } : s));

export function stepsAfterStatus(steps: Step[], message: string): Step[] {
  if (!message) return steps;
  const known = KNOWN[message];
  if (known) {
    let next = steps;
    known.done.forEach((key) => { next = setStep(next, key, null, "done"); });
    if (known.active) next = setStep(finishActive(next), known.active[0], known.active[1], "active");
    return next;
  }
  return setStep(finishActive(steps), message, message, "active");
}

export function stepsAfterSources(steps: Step[], count: number): Step[] {
  const next = setStep(steps, "analyze", null, "done");
  return setStep(next, "search", count > 0 ? `Searching the clinical library · ${foundSources(count)}` : "Searched the clinical library", "done");
}

// ── The store ───────────────────────────────────────────────────────────
const answers = new Map<string, LiveAnswer>();
const controllers = new Map<string, AbortController>();
// Chats deleted while their answer was being saved, with what undoes the save once it lands.
const discarded = new Map<string, ((id: number) => void) | null>();
const listeners = new Set<() => void>();
let viewed: { key: string; chatId?: number } | null = null;
let list: LiveAnswer[] = [];
// Moves on at each sign-out: an answer started before it is never saved or kept after it.
let epoch = 0;

/** Which signed-in stretch this is; a save that lands after a sign-out leaves the caches alone. */
export const answersEpoch = () => epoch;

function emit() {
  list = Array.from(answers.values());
  setBusy("chat-stream", list.some((a) => isAnswering(a) || isHeld(a)));
  listeners.forEach((l) => l());
}

function put(key: string, change: Partial<LiveAnswer>) {
  const was = answers.get(key);
  if (!was) return;
  answers.set(key, { ...was, ...change });
  emit();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Called after every change to any answer; returns the unsubscribe. */
export const onAnswersChange = subscribe;

const isViewed = (a: LiveAnswer) => !!viewed && (viewed.key === a.key || (!!a.chatId && viewed.chatId === a.chatId));

/** The answer for this chat, by its key or its saved id. */
export function liveFor(key: string | null | undefined, chatId?: number | null): LiveAnswer | null {
  if (key && answers.has(key)) return answers.get(key)!;
  if (chatId) for (const a of answers.values()) if (a.chatId === chatId) return a;
  return null;
}

/** Every answer the store holds (the drawer's spinners). */
export function liveAnswers(): LiveAnswer[] {
  return list;
}

export function useLiveAnswers(): LiveAnswer[] {
  return useSyncExternalStore(subscribe, liveAnswers, liveAnswers);
}

export function useLiveAnswer(key: string | null | undefined, chatId?: number | null): LiveAnswer | null {
  const get = () => liveFor(key, chatId);
  return useSyncExternalStore(subscribe, get, get);
}

/** Whether this chat's answer is still being written (or saved). */
export function isAnswering(a: LiveAnswer | null | undefined): boolean {
  return !!a && (a.phase === "streaming" || a.phase === "saving");
}

/** An answer that ended but couldn't be saved, or failed: kept until its chat is opened. */
export function isHeld(a: LiveAnswer | null | undefined): boolean {
  return !!a && (a.phase === "unsaved" || a.phase === "failed");
}

/** The chat the screen is showing now. Any other answer still being written
 * was left, and says so ("Still writing the answer…") when it is opened again;
 * one already saved while out of sight is let go. */
export function setViewed(next: { key: string; chatId?: number } | null) {
  viewed = next;
  let changed = false;
  for (const a of Array.from(answers.values())) {
    if (isViewed(a)) continue;
    if (a.phase === "streaming" && !a.detached) { answers.set(a.key, { ...a, detached: true }); changed = true; }
    if (a.phase === "saved") { answers.delete(a.key); changed = true; }
  }
  if (changed) emit();
}

/** Asks the question for this chat. The screen shows `before`, then the
 * question, then the answer as it streams; the store saves the result. */
export function startAnswer({ key, chatId, before, question, payload, run, save }: {
  key: string; chatId?: number; before: ChatMessage[]; question: ChatMessage; payload: unknown; run: Run; save: Save;
}): void {
  if (isAnswering(answers.get(key))) return;
  const mine = epoch;
  const controller = new AbortController();
  controllers.set(key, controller);
  discarded.delete(key);
  answers.set(key, {
    key, chatId, phase: "streaming", before, question, status: SEARCHING, steps: firstSteps(), sources: [], partial: "", detached: false,
  });
  emit();
  let lastPaint = 0;
  let paintTimer: ReturnType<typeof setTimeout> | null = null;
  let text = "";
  const paint = () => { paintTimer = null; lastPaint = Date.now(); if (!controller.signal.aborted) put(key, { partial: text }); };
  const handlers: Handlers = {
    onStatus: (message) => {
      if (controller.signal.aborted) return;
      const a = answers.get(key);
      if (a) put(key, { status: message, steps: stepsAfterStatus(a.steps, message) });
    },
    onSources: (sources) => {
      if (controller.signal.aborted) return;
      const a = answers.get(key);
      if (a) put(key, { sources, status: foundSources(sources.length), steps: stepsAfterSources(a.steps, sources.length) });
    },
    onText: (t) => {
      text = t;
      if (controller.signal.aborted || paintTimer) return;
      const wait = PAINT_MS - (Date.now() - lastPaint);
      if (wait <= 0) paint();
      else paintTimer = setTimeout(paint, wait);
    },
  };
  (async () => {
    let got: Got;
    try {
      got = await run(payload, handlers, controller.signal);
    } catch (e: any) {
      if (paintTimer) clearTimeout(paintTimer);
      controllers.delete(key);
      if (controller.signal.aborted) return; // Stop or Delete: already taken out
      put(key, { phase: "failed", error: e?.message || "The assistant couldn't answer" });
      return;
    }
    if (paintTimer) clearTimeout(paintTimer);
    controllers.delete(key);
    if (controller.signal.aborted || epoch !== mine) return;
    const a = answers.get(key);
    if (!a) return;
    const reply: ChatMessage = { role: "assistant", content: got.answer, sources: got.sources, ...(got.imageJobs.length ? { imageJobs: got.imageJobs } : {}), ...(got.figures?.length ? { figures: got.figures } : {}) };
    const messages = [...a.before, a.question, reply];
    put(key, { phase: "saving", messages, partial: got.answer, sources: got.sources });
    try {
      const saved = await save(messages, a.chatId);
      if (epoch !== mine) return; // signed out meanwhile
      if (discarded.has(key)) { discarded.get(key)?.(saved.id); discarded.delete(key); return; }
      const now = answers.get(key);
      if (!now) return;
      const done = { ...now, phase: "saved" as const, chatId: saved.id, title: saved.title };
      if (isViewed(done)) answers.set(key, done);
      else answers.delete(key);
      emit();
    } catch (e: any) {
      if (epoch !== mine) return;
      if (discarded.has(key)) { discarded.delete(key); return; }
      put(key, { phase: "unsaved", error: e?.message || "" });
    }
  })();
}

/** Stop: the answer is abandoned, nothing is saved for the turn, and the
 * question comes back to the caller (to go back in the box). */
export function stopAnswer(key: string): LiveAnswer | null {
  const a = answers.get(key);
  if (!a || a.phase !== "streaming") return null;
  controllers.get(key)?.abort();
  controllers.delete(key);
  answers.delete(key);
  emit();
  return a;
}

/** What the box holds after Stop (or a failed answer): the question first,
 * then anything typed since, a blank line between; its photos ahead of any
 * added since. */
export function questionBack<P>(question: { content: string; attachments?: P[] }, typed: string, pictures: P[]): { text: string; pictures: P[] } {
  return {
    text: typed.trim() ? `${question.content}\n\n${typed}` : question.content,
    pictures: [...(question.attachments || []), ...pictures],
  };
}

/** The screen has taken a finished (or failed) answer into its chat. */
export function dismissAnswer(key: string) {
  const a = answers.get(key);
  if (!a || isAnswering(a)) return;
  answers.delete(key);
  emit();
}

/** The chat is being deleted: its answer stops first. A save already on its
 * way can't be called back; once it lands, `undo` is given the id the server
 * gave it (a chat that had none yet would otherwise come back as new). */
export function discardChat(match: { key?: string; chatId?: number }, undo?: (id: number) => void) {
  const a = liveFor(match.key, match.chatId);
  if (!a) return;
  controllers.get(a.key)?.abort();
  controllers.delete(a.key);
  if (a.phase === "saving") discarded.set(a.key, a.chatId ? null : undo || null);
  answers.delete(a.key);
  emit();
}

/** Signing out: every answer is stopped and forgotten, and one whose save
 * is already on its way is not kept when it lands. The update hold clears. */
export function forgetAllAnswers() {
  epoch++;
  controllers.forEach((c) => c.abort());
  controllers.clear();
  answers.clear();
  discarded.clear();
  viewed = null;
  emit();
}

/** For tests: forget everything (as signing out does). */
export const resetChatStreams = forgetAllAnswers;
