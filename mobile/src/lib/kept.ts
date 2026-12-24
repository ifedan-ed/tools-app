// Whose work this phone holds, and the work kept for people who are not
// signed in now. When the server ends a session (a password changed, an
// administrator's Sign out, a year gone by) what the person had not sent yet
// — Scribe drafts, recordings, changes waiting, a chat's unsent text — stays
// on the phone for their next sign-in, where it was: the app's own storage.
// Should somebody else sign in first, it is put aside under a name of its
// own ("pa:kept:<account>:<key>"), which no screen reads, and comes back when
// its owner does (lib/handover.ts). Signing out by choice still deletes it.
import AsyncStorage from "@react-native-async-storage/async-storage";

const OWNER_KEY = "pa:owner";
const KEPT = "pa:kept:";
const LIVE = "pa:recording-live";
/** The recordings' list, whose audio files go with it (lib/recordings.ts). */
export const RECORDINGS = "pa:recordings";
// Lists of { id, … }, one storage item each (lib/recordings.ts,
// lib/liveRecording.ts, lib/outbox.ts).
const LISTS = [RECORDINGS, LIVE, "pa:outbox", "pa:outbox-refused"];
// One item each: Scribe drafts (and the single item of earlier builds), chats' unsent text.
const isWork = (key: string) => LISTS.includes(key) || key.startsWith("pa:scribeDraft") || key.startsWith("pa:draft:");

/** Work of a person who has not signed in again is deleted after this long: 30 days. */
export const KEEP_MS = 30 * 24 * 3600_000;

/** The account a session token is for: the `userId` the server signed into it. Null if it says none. */
export function accountOf(token: string): string | null {
  try {
    const id = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).userId;
    return id == null || id === "" ? null : String(id);
  } catch {
    return null;
  }
}

// Read by work under way when a session ends or changes hands (lib/dictation.ts).
let owner: string | null = null;
let on = true;
/** The account whose work the app is showing, or holding while nobody is signed in. */
export const currentOwner = () => owner;
/** Whether somebody is signed in. */
export const sessionOn = () => on;
export function setSessionOn(now: boolean) { on = now; }

/** The phone is changing hands: work still under way is nobody's to add to (lib/dictation.ts). */
export function letGo() { owner = null; }

export type Owner = { id: string; endedAt?: number };

export async function readOwner(): Promise<Owner | null> {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(OWNER_KEY)) || "null");
    return v && typeof v.id === "string" && v.id ? v : null;
  } catch {
    return null;
  }
}

/** Whose work is on the phone from now on (`endedAt`: their session has ended); null: nobody's. */
export async function setOwner(next: Owner | null): Promise<void> {
  owner = next?.id ?? null;
  if (next) await AsyncStorage.setItem(OWNER_KEY, JSON.stringify(next));
  else await AsyncStorage.removeItem(OWNER_KEY);
}

// Copied, then removed, so a kill between the two loses nothing. A phone too
// full for the copy has room for it once the first is gone.
async function move(from: string, to: string, value: string) {
  try {
    await AsyncStorage.setItem(to, value);
    await AsyncStorage.removeItem(from);
  } catch {
    await AsyncStorage.removeItem(from);
    await AsyncStorage.setItem(to, value);
  }
}

/** Puts `id`'s work aside: nothing the app reads is theirs afterwards. */
export async function putAside(id: string, at: number): Promise<void> {
  const mine = (await AsyncStorage.getAllKeys()).filter(isWork);
  if (!mine.length) return;
  await AsyncStorage.setItem(`${KEPT}${id}:at`, String(at));
  for (const key of mine) {
    const value = await AsyncStorage.getItem(key);
    if (value != null) await move(key, `${KEPT}${id}:${key}`, value);
  }
}

const rows = (raw: string | null): { id?: string; uri?: string; name?: string }[] => {
  try { const v = JSON.parse(raw || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
};

/** Whether the phone has work of `id`'s put aside. */
export async function hasAside(id: string): Promise<boolean> {
  return (await AsyncStorage.getAllKeys()).some((k) => k.startsWith(`${KEPT}${id}:`));
}

/** Brings `id`'s work back where the app reads it. */
export async function bringBack(id: string): Promise<void> {
  const prefix = `${KEPT}${id}:`;
  for (const kept of (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(prefix))) {
    const key = kept.slice(prefix.length);
    const value = await AsyncStorage.getItem(kept);
    if (!isWork(key) || value == null) continue;
    // Something there already (a kill while it was put aside): a list gets
    // both, a draft is the same one.
    const there = await AsyncStorage.getItem(key);
    if (there != null && !LISTS.includes(key)) await AsyncStorage.removeItem(kept);
    else {
      const back = rows(value);
      await move(kept, key, there == null ? value : JSON.stringify([...back, ...rows(there).filter((r) => !back.some((b) => b.id === r.id))]));
    }
  }
  await AsyncStorage.removeItem(`${prefix}at`);
}

/** Deletes work put aside more than KEEP_MS ago; answers its recordings, whose audio goes too. */
export async function dropExpired(now = Date.now()): Promise<{ uri?: string }[]> {
  const keys = await AsyncStorage.getAllKeys();
  const gone: { uri?: string }[] = [];
  for (const at of keys.filter((k) => k.startsWith(KEPT) && k.endsWith(":at"))) {
    if (now - Number(await AsyncStorage.getItem(at)) <= KEEP_MS) continue;
    const prefix = at.slice(0, -2);
    for (const list of [RECORDINGS, LIVE]) gone.push(...rows(await AsyncStorage.getItem(prefix + list)));
    for (const k of keys.filter((k) => k.startsWith(prefix) && k !== at)) await AsyncStorage.removeItem(k);
    await AsyncStorage.removeItem(at);
  }
  return gone;
}

/** The file names of recordings noted for people not signed in now: never tidied away
 * (lib/liveRecording.ts). Throws when the phone's storage can't be read. */
export async function asideFiles(): Promise<string[]> {
  const names: string[] = [];
  for (const k of await AsyncStorage.getAllKeys()) {
    if (k.startsWith(KEPT) && k.endsWith(`:${LIVE}`)) for (const n of rows(await AsyncStorage.getItem(k))) if (n.name) names.push(n.name);
  }
  return names;
}
