// Changes made on this phone, kept until the server has them: notes, saved
// encounters, chat renames and pins. Each is sent at once when online;
// offline (or on a dropped connection)
// it waits here, on the phone, and the queue is sent in order as soon as
// the connection is back — before anything is refreshed, so what the
// server says afterwards already includes it. A change the server refuses
// for good is never dropped without a word: it is kept in `refused()` with
// the server's reason (and the note's text, to copy back), the person is told
// at once (SyncBar's toast, through onRefused), and More lists it until it is
// dismissed.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { api, ApiError } from "./api";
import { isOnline, onOnlineChange } from "./net";

type Item = { id: string; method: "POST" | "PUT" | "PATCH" | "DELETE"; path: string; body?: unknown; key?: string; label?: string; at: number };

/** A change the server refused for good: what it was, why, and (for a note)
 * its text, so nothing typed is lost without the person knowing. */
export type Refused = { id: string; what: string; reason: string; status: number; at: number; refusedAt: number; text?: string };

const KEY = "pa:outbox";
const REFUSED_KEY = "pa:outbox-refused";
let items: Item[] = [];
let refusedItems: Refused[] = [];
const refusedListeners = new Set<(r: Refused) => void>();
let loaded = false;
let flushing: Promise<void> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let backoff = 2000;
const listeners = new Set<() => void>();
const afterSync = new Set<() => void>();

async function load() {
  if (loaded) return;
  try { items = JSON.parse((await AsyncStorage.getItem(KEY)) || "[]"); } catch { items = []; }
  try { refusedItems = JSON.parse((await AsyncStorage.getItem(REFUSED_KEY)) || "[]"); } catch { refusedItems = []; }
  loaded = true;
}

async function persist() {
  if (!loaded) return; // let go of (dropOutbox)
  try { await AsyncStorage.setItem(KEY, JSON.stringify(items)); } catch { /* storage full: still in memory */ }
  try { await AsyncStorage.setItem(REFUSED_KEY, JSON.stringify(refusedItems)); } catch { /* still in memory */ }
  listeners.forEach((l) => l());
}

const plain = (html: string) => html.replace(/<(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&")
  .replace(/\n{3,}/g, "\n\n").trim();

// "Save note “Clinic follow-up”": the label, and the title when there is one.
function describe(it: Item): string {
  const body = (it.body || {}) as { title?: unknown };
  const title = typeof body.title === "string" && body.title.trim() ? ` “${body.title.trim()}”` : "";
  return `${it.label || `${it.method} ${it.path}`}${title}`;
}

// A note's own words, to copy back: its title and its text.
function textOf(it: Item): string | undefined {
  const body = (it.body || {}) as { title?: unknown; body?: unknown };
  const parts = [typeof body.title === "string" ? body.title.trim() : "", typeof body.body === "string" ? plain(body.body) : ""].filter(Boolean);
  return parts.length ? parts.join("\n\n") : undefined;
}

let seq = 0;
const newId = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** Send a change now, or keep it for later. `key` replaces an older change
 * with the same key that hasn't gone yet (the latest text of a note). */
export async function send(method: Item["method"], path: string, body?: unknown, opts: { key?: string; label?: string } = {}) {
  await load();
  if (opts.key) items = items.filter((i) => i.key !== opts.key);
  items.push({ id: newId(), method, path, body, key: opts.key, label: opts.label, at: Date.now() });
  await persist();
  return flush();
}

/** Send what's waiting, in order. Stops at the first one that can't go yet
 * (no connection, server trouble) and leaves it and the rest for later; a
 * change the server refuses for good (the note was deleted on the web, or a
 * new note past the server's 500-note cap, say)
 * leaves the queue and is kept in refused() with the server's reason, and the
 * person is told (onRefused). A send that could not go is tried again after
 * 2 s, doubling to a minute. docs/mobile-app.md. */
export function flush(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    await load();
    let sent = 0;
    let stuck = false;
    while (items.length && isOnline()) {
      const it = items[0];
      try {
        if (it.method === "POST") await api.post(it.path, it.body ?? {});
        else if (it.method === "PUT") await api.put(it.path, it.body ?? {});
        else if (it.method === "PATCH") await api.patch(it.path, it.body ?? {});
        else await api.del(it.path);
      } catch (e) {
        const status = e instanceof ApiError ? e.status : 0;
        if (status === 0 || status === 401 || status === 408 || status === 429 || status >= 500) { stuck = true; break; }
        const entry: Refused = {
          id: it.id, what: describe(it), status, at: it.at, refusedAt: Date.now(), text: textOf(it),
          reason: (e instanceof Error && e.message) || "The server refused it",
        };
        refusedItems = [...refusedItems.filter((r) => r.id !== it.id), entry];
        refusedListeners.forEach((fn) => fn(entry));
      }
      // By its id: a newer save with the same key, made while this one was on
      // its way, has already taken it out of the queue and must stay.
      items = items.filter((i) => i.id !== it.id);
      sent += 1;
      await persist();
    }
    if (sent && !items.length) afterSync.forEach((fn) => fn());
    // Online but the send failed (a connection that has just come back, a
    // busy server): try again shortly, waiting longer each time, up to a minute.
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (stuck && isOnline()) {
      retryTimer = setTimeout(() => { retryTimer = null; flush(); }, backoff);
      backoff = Math.min(backoff * 2, 60_000);
    } else {
      backoff = 2000;
    }
  })().finally(() => { flushing = null; });
  return flushing;
}

export function pending(): number {
  return items.length;
}

/** Changes still waiting, oldest first (what signing out would lose). */
export function waiting(): { label?: string; at: number }[] {
  return items.map((i) => ({ label: i.label, at: i.at }));
}

/** Changes the server refused for good, oldest first, until dismissed. */
export function refused(): Refused[] {
  return refusedItems;
}

/** Called once for each change the server refuses for good. */
export function onRefused(fn: (r: Refused) => void): () => void {
  refusedListeners.add(fn);
  return () => { refusedListeners.delete(fn); };
}

/** The person has read it: take one (or, with no id, every one) off the list. */
export async function dismissRefused(id?: string) {
  await load();
  refusedItems = id ? refusedItems.filter((r) => r.id !== id) : [];
  await persist();
}

/** Take back a change that hasn't gone yet (a note deleted before it was sent). */
export async function drop(key: string) {
  await load();
  items = items.filter((i) => i.key !== key);
  await persist();
}

/** The phone changing hands (lib/handover.ts): the queue is let go of, then read again as storage has it. */
export function dropOutbox() {
  loaded = false;
  items = [];
  refusedItems = [];
}
export async function reloadOutbox() {
  await load();
  listeners.forEach((l) => l());
}

/** Forget everything waiting, and every refusal (signing out). */
export async function clear() {
  await load();
  items = [];
  refusedItems = [];
  await persist();
}

export function onChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Called once everything waiting has reached the server. */
export function onSynced(fn: () => void): () => void {
  afterSync.add(fn);
  return () => afterSync.delete(fn);
}

// Back online: send what's waiting first.
onOnlineChange(() => { if (isOnline()) flush(); });
load().then(() => { listeners.forEach((l) => l()); flush(); });
