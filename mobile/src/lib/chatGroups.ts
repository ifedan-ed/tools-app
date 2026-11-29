// The chats drawer's groups — Pinned, Today, Yesterday, Previous 3 days,
// Previous 7 days, Previous 30 days, then months — from the website's own
// public/js/assistant/chatGroups.js (synced byte for byte into src/shared by
// mobile/scripts/sync-shared.js), so a chat sits in the same group on the
// phone as in the website's list. Search filters the list by title and keeps
// the groups.
import type { ChatSummary } from "./types";

export type ChatGroup = { key: string; label: string; order: number; chats: ChatSummary[] };

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Shared = require("../shared/chatGroups.js") as {
  SAVED_CHAT_MONTHS: string[];
  savedChatGroup(value: string | undefined, now: Date): { key: string; label: string; order: number };
  groupSavedChats(chats: ChatSummary[], now: Date, isPinned?: (chat: ChatSummary) => boolean): ChatGroup[];
};

/** The drawer's groups, in order, each with its chats in the server's order (newest first). */
export function groupChats(chats: ChatSummary[], now: Date = new Date()): ChatGroup[] {
  return Shared.groupSavedChats(chats, now, (chat) => !!chat.pinned);
}

/** Chats whose title holds the text, any case; every chat for an empty search. */
export function searchChats(chats: ChatSummary[], query: string): ChatSummary[] {
  const q = query.trim().toLowerCase();
  if (!q) return chats;
  return chats.filter((c) => String(c.title || "").toLowerCase().includes(q));
}

export const savedChatGroup = Shared.savedChatGroup;
