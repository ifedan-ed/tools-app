// The chat that was open, per account, so a cold start lands back in it —
// the website's restoreOpenChat, with one difference the owner asked for:
// only a chat used within the last 12 hours is reopened; an older one has
// done its job, and the app opens on a new chat as it always did.
//
// Kept on this phone as pa:openChat:<account> = { id, at }: set when a chat
// is opened and refreshed on every question, cleared by New chat, and on
// sign-out with the drafts (lib/chats.ts's clearDrafts). A chat deleted
// elsewhere is skipped quietly (the screen opens a new chat).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery } from "@tanstack/react-query";

import { api } from "./api";
import type { User } from "./types";

/** A chat is reopened on a cold start only if it was used within this long: 12 hours. */
export const REOPEN_MS = 12 * 60 * 60_000;

export const OPEN_CHAT_PREFIX = "pa:openChat:";

/** Who is signed in: the More tab's own query (same key, same request). */
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api.get<{ user: User }>("/auth/me").then((r) => r.user),
    staleTime: 10 * 60_000,
  });
}

/** What keys this account's own things on this phone: its user id. Null until it is known. */
export function accountKey(user?: Pick<User, "id" | "email"> | null): string | null {
  if (!user) return null;
  if (user.id != null && String(user.id)) return String(user.id);
  return user.email ? String(user.email).toLowerCase() : null;
}

/** This account's key, once /auth/me has said who it is (from the cache at once on a warm start). */
export function useAccount(): string | null {
  return accountKey(useMe().data);
}

type Remembered = { id: number; at: number };

function read(raw: string | null): Remembered | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    const id = Number(v?.id);
    const at = Number(v?.at);
    return Number.isInteger(id) && id > 0 && Number.isFinite(at) ? { id, at } : null;
  } catch {
    return null;
  }
}

/** The open chat was opened, or asked a question: remember it, and when. */
export async function rememberOpenChat(account: string | null, id: number | undefined | null, now = Date.now()): Promise<void> {
  if (!account || !id) return;
  try { await AsyncStorage.setItem(OPEN_CHAT_PREFIX + account, JSON.stringify({ id, at: now })); } catch { /* storage full */ }
}

/** New chat: a deliberate fresh start stays fresh. */
export async function forgetOpenChat(account: string | null): Promise<void> {
  if (!account) return;
  try { await AsyncStorage.removeItem(OPEN_CHAT_PREFIX + account); } catch { /* ignore */ }
}

/** The chat to reopen on a cold start: the one remembered, if it was used
 * within REOPEN_MS of `now`; otherwise null. */
export async function chatToReopen(account: string | null, now = Date.now()): Promise<number | null> {
  if (!account) return null;
  let kept: Remembered | null = null;
  try { kept = read(await AsyncStorage.getItem(OPEN_CHAT_PREFIX + account)); } catch { return null; }
  if (!kept) return null;
  const age = now - kept.at;
  return age >= 0 && age < REOPEN_MS ? kept.id : null;
}
