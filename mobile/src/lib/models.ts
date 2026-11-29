// The assistant's model, when the server offers a choice: the list is the
// one the website's Model menu shows (/clinical-assistant/status), and "" is
// the default the admin set. One allowed model means no choice, and no menu.
//
// The choice is kept per account on this phone (pa:chatModel:<account>), as
// the website keeps ped_assistant_chat_model per account. A choice made
// before it was per account (pa:chatModel) moves to the first account that
// reads it, and the old key goes.
import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery } from "@tanstack/react-query";

import { api } from "./api";

/** The old, phone-wide key, read once to carry its choice over. */
export const LEGACY_CHAT_MODEL_KEY = "pa:chatModel";
export const chatModelKey = (account: string) => `pa:chatModel:${account}`;

// Per account, in memory once read: "" is the default.
const chosen = new Map<string, string>();
const listeners = new Set<(account: string, v: string) => void>();
// Without a known account (before /auth/me answers) the choice lives in memory only.
const NO_ACCOUNT = "";

/** The model this account chose, reading (and migrating) what the phone kept. */
export async function loadChatModel(account: string | null): Promise<string> {
  const who = account || NO_ACCOUNT;
  if (chosen.has(who)) return chosen.get(who)!;
  let value = "";
  if (account) {
    try {
      const own = await AsyncStorage.getItem(chatModelKey(account));
      if (own !== null) value = own;
      else {
        const legacy = await AsyncStorage.getItem(LEGACY_CHAT_MODEL_KEY);
        if (legacy) {
          value = legacy;
          await AsyncStorage.setItem(chatModelKey(account), legacy);
        }
        if (legacy !== null) await AsyncStorage.removeItem(LEGACY_CHAT_MODEL_KEY);
      }
    } catch { value = ""; }
  }
  if (!chosen.has(who)) chosen.set(who, value);
  return chosen.get(who)!;
}

export function setChatModel(model: string, account: string | null = null) {
  const who = account || NO_ACCOUNT;
  chosen.set(who, model);
  listeners.forEach((fn) => fn(who, model));
  if (!account) return;
  (model ? AsyncStorage.setItem(chatModelKey(account), model) : AsyncStorage.removeItem(chatModelKey(account))).catch(() => {});
}

export type AssistantStatus = {
  chatModel?: string; allowedChatModels?: string[];
  conversationChars?: number; showSources?: boolean;
};

/** /clinical-assistant/status, shared by every reader of it. */
export function useAssistantStatus() {
  return useQuery({
    queryKey: ["assistant-status"],
    queryFn: () => api.get<AssistantStatus>("/clinical-assistant/status"),
    staleTime: 10 * 60_000,
  });
}

export function useChatModels(account: string | null = null): { choices: string[]; configured: string; model: string } {
  const status = useAssistantStatus();
  const who = account || NO_ACCOUNT;
  const [picked, setPicked] = useState<{ who: string; model: string }>(() => ({ who, model: chosen.get(who) ?? "" }));
  useEffect(() => {
    let live = true;
    loadChatModel(account).then((v) => { if (live) setPicked({ who, model: v }); });
    const hear = (from: string, v: string) => { if (from === who) setPicked({ who, model: v }); };
    listeners.add(hear);
    return () => { live = false; listeners.delete(hear); };
  }, [account, who]);
  const model = picked.who === who ? picked.model : chosen.get(who) ?? "";
  const configured = status.data?.chatModel || "";
  const allowed = status.data?.allowedChatModels || [];
  const choices = allowed.length > 1 ? allowed.filter((m) => m && m !== configured) : [];
  // A model the server no longer allows falls back to the default.
  return { choices, configured, model: choices.includes(model) ? model : "" };
}
