// Assistant chats are saved to the person's account after every answer, as on
// the website, so a chat started on the phone is in the web's history too.
// The first save creates the chat; later saves update it by id.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";

import { api } from "./api";
import { savedFigures, trustedFigures } from "./figures";
import type { ChatMessage, ImageJob, SavedChat, Source } from "./types";

// The website's own rules for old clipped chats (public/js/assistant/legacy.js,
// synced byte for byte into src/shared by mobile/scripts/sync-shared.js).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Legacy = require("../shared/legacy.js") as {
  isRetainedLegacyAnswer(content: string, retained: unknown): retained is string;
  savedMessagePresentation(message: ChatMessage): { answer: string; notice: string };
};
const { isRetainedLegacyAnswer } = Legacy;

/** What an answer shows: a legacy clipped one, its retained full text, with
 * the website's notice saying so; any other, its own text and no notice. */
export function messagePresentation(message: ChatMessage): { answer: string; notice: string } {
  return Legacy.savedMessagePresentation(message);
}

export type Chat = {
  id?: number;
  title?: string;
  messages: ChatMessage[];
  /** Pictures made with Create image while the chat was open, before it was retired (the website's payload.generatedImageJobs). */
  generatedImageJobs?: ImageJob[];
};

export function newKey(): string {
  return Crypto.randomUUID();
}

export async function saveChat(chat: Chat): Promise<number> {
  return (await postChat(chat)).id;
}

/** What the server is sent for a chat: each answer with its own sources, and
 * the latest answer's sources at the top level too, where older website
 * builds read them. A legacy clipped message keeps its markers, so the next
 * save writes back exactly what was read. */
export function chatBody(chat: Chat) {
  const last = [...chat.messages].reverse().find((m) => m.role === "assistant");
  return {
    ...(chat.id ? { id: chat.id } : {}),
    ...(chat.title ? { title: chat.title } : {}),
    messages: chat.messages.map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.sources?.length ? { sources: m.sources } : {}),
      ...(m.attachments?.length ? { attachments: m.attachments } : {}),
      ...(m.imageJobs?.length ? { imageJobs: m.imageJobs } : {}),
      // Each figure as its spec only: the server draws it again (and refuses a save whose figure doesn't draw).
      ...(m.figures?.length ? { figures: savedFigures(m.figures) } : {}),
      ...(m.legacyClipped ? { legacyClipped: true } : {}),
      ...(m.legacyClipped && m.retainedAnswer ? { retainedAnswer: m.retainedAnswer } : {}),
    })),
    ...(last?.sources?.length ? { sources: last.sources } : {}),
    ...(chat.generatedImageJobs?.length ? { generatedImageJobs: chat.generatedImageJobs } : {}),
    lastAnswer: last?.content || "",
  };
}

/** Saves the chat; the server's id for it, and the title it has (the first
 * question, for a new chat). */
export async function postChat(chat: Chat): Promise<{ id: number; title?: string }> {
  const saved = await api.post<{ id: number; title?: string }>("/clinical-assistant/chats", chatBody(chat));
  return { id: Number(saved.id), title: typeof saved.title === "string" ? saved.title : undefined };
}

export function fetchChat(id: number): Promise<SavedChat> {
  return api.get<{ chat: SavedChat }>(`/clinical-assistant/chats/${id}`).then((r) => r.chat);
}

/**
 * A saved chat's messages as the screen shows them — the website's
 * restoreSavedChat: a message from before version 2 (or marked so) that is
 * exactly 12,000 characters on one line was clipped, and an answer clipped
 * that way shows the retained lastAnswer instead when that exactly extends
 * it. Each answer keeps its own sources; the last answer of an older
 * website chat, saved with none of its own, takes the chat's top-level ones.
 */
export function savedMessages(payload: SavedChat["payload"] | undefined): ChatMessage[] {
  const list = Array.isArray(payload?.messages) ? payload!.messages : [];
  const top: Source[] = Array.isArray(payload?.sources) ? payload!.sources! : [];
  const messages: ChatMessage[] = list.map((m) => {
    const message: ChatMessage = {
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content || ""),
      ...(Array.isArray(m.sources) && m.sources.length ? { sources: m.sources } : {}),
      ...(Array.isArray(m.attachments) && m.attachments.length ? { attachments: m.attachments } : {}),
      ...(Array.isArray(m.imageJobs) && m.imageJobs.length ? { imageJobs: m.imageJobs } : {}),
    };
    // The server sends each figure whole (PNGs and all); one it couldn't is left out.
    const figures = trustedFigures(m.figures);
    if (figures.length) message.figures = figures;
    if ((payload?.version !== 2 || m.legacyClipped === true) && message.content.length === 12000 && !/[\r\n]/.test(message.content)) {
      message.legacyClipped = true;
      if (message.role === "assistant" && isRetainedLegacyAnswer(message.content, m.retainedAnswer)) message.retainedAnswer = m.retainedAnswer;
    }
    return message;
  });
  const final = messages[messages.length - 1];
  const lastAnswer = String(payload?.lastAnswer || "");
  if (final && final.role === "assistant" && final.legacyClipped && !final.retainedAnswer &&
      (!final.sources?.length || JSON.stringify(final.sources) === JSON.stringify(top)) &&
      isRetainedLegacyAnswer(final.content, lastAnswer)) final.retainedAnswer = lastAnswer;
  if (final && final.role === "assistant" && !final.sources?.length && top.length) final.sources = top;
  return messages;
}

/** Where a chat's unsent text is kept: per account, and per chat ("new" until it is saved). */
export function draftKey(account: string | null, chatId?: number | null): string | null {
  return account ? `${account}:${chatId || "new"}` : null;
}

/**
 * Whether a cached chat holds photos or figures (both carried as base64
 * pictures). Those chats stay out of the cache kept on the phone: it is
 * stored as one value, and Android can't read a value back much past 2 MB,
 * so a few pictures would cost every cached screen.
 */
export function holdsPictures(data: unknown): boolean {
  const messages = (data as { payload?: { messages?: { attachments?: unknown[]; figures?: unknown[] }[] } } | undefined)?.payload?.messages;
  return Array.isArray(messages) && messages.some((m) =>
    (Array.isArray(m?.attachments) && m.attachments.length > 0) || (Array.isArray(m?.figures) && m.figures.length > 0));
}

/** The composer's unsent text, per chat, kept on the phone only. */
export async function loadDraft(key: string): Promise<string> {
  try { return (await AsyncStorage.getItem(`pa:draft:${key}`)) || ""; } catch { return ""; }
}

export async function saveDraft(key: string, text: string) {
  try {
    if (text) await AsyncStorage.setItem(`pa:draft:${key}`, text);
    else await AsyncStorage.removeItem(`pa:draft:${key}`);
  } catch { /* storage full */ }
}

/** Signing out: every unsent draft, and the chat each account had open
 * (lib/openChat.ts's pa:openChat:<account>), go with the person. */
export async function clearDrafts() {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith("pa:draft:") || k.startsWith("pa:openChat:"));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch { /* ignore */ }
}
