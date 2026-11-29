// Translating a chat message or a patient take-home sheet — the same
// endpoint Notekit's parent-handout translate already calls
// (lib/notekit/requests.ts's translate/translateLanguages, reused here for
// the language list), posted the way the website's
// public/js/assistant/api.js's translateAssistantMessage does
// (public/js/clinicalAssistant.js:2546-2672's requestMessageTranslation and
// :2441-2478's translateTakehome both call it). `provider` is sent even
// though the server ignores it once clinical_assistant.translate_provider is
// set (src/utils/clinicalTranslation.js's chooseProvider) — kept so this
// request matches the website's body field for field.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { api } from "./api";

export const TRANSLATE_PROVIDER = "libretranslate";

export const translateText = (message: string, target: string, format: "text" | "html" = "text") =>
  api.post<{ success: boolean; translated?: string; provider?: string; target?: string; error?: string }>(
    "/clinical-assistant/translate",
    { message, target, provider: TRANSLATE_PROVIDER, format }
  );

// ── Recent languages (the Translate sheet's "Recent") ──────────────────────
// The last 3 languages used to translate, newest first, kept on this phone
// (pa:recentLanguages) — not per account: it is the phone's languages.

/** How many recent languages the Translate sheet lists: 3. */
export const RECENT_LANGUAGES = 3;
const RECENT_KEY = "pa:recentLanguages";

export async function recentLanguages(): Promise<string[]> {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(RECENT_KEY)) || "[]");
    return Array.isArray(list) ? list.filter((c) => typeof c === "string").slice(0, RECENT_LANGUAGES) : [];
  } catch {
    return [];
  }
}

/** A language was just used: first in Recent, the oldest dropped past 3. */
export async function rememberLanguage(code: string): Promise<string[]> {
  const next = [code, ...(await recentLanguages()).filter((c) => c !== code)].slice(0, RECENT_LANGUAGES);
  try { await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* storage full */ }
  return next;
}
