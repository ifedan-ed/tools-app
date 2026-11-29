// What the server last said, kept on the phone between starts: a persister
// for TanStack Query (the `persister` of PersistQueryClientProvider in
// app/_layout.tsx) that keeps each query in an entry of its own on a
// "shelf" (lib/cacheShelf: encrypted files on the phone), with an index entry
// that says which entries make up the cache.
//
// Why not the stock AsyncStorage persister, which this replaces (2026-11-29):
// it wrote the whole cache as ONE AsyncStorage value, again on every change.
//   - On Android that value is a row of a SQLite table, read through a 2 MB
//     window: once the cache grew past about 2 MB (a handful of articles),
//     reading it failed at start-up, the persister threw the cache away, and
//     every start began empty. The whole database is capped at 6 MB too.
//     Chats with long answers and Scribe notes grow it quickly.
//   - Every change re-serialised everything (several MB of JSON on the JS
//     thread, once a second while anything changed).
//   - It was stored as plain text, Scribe's notes (patients' visits) included.
// Here each query is written only when its data changed, a big one never
// stops the rest from being read, and the shelf encrypts what it stores.
//
// Limits (docs/limits.md, the app): an entry over MAX_ENTRY_CHARS is not kept
// (the screen still works, it just loads it again next start), and past
// MAX_TOTAL_CHARS the entries updated longest ago are dropped first, so a
// start never reads more than that. Sizes are counted in JSON characters, a
// close enough stand-in for bytes, and cheaper than encoding to count.
//
// Kept apart from the shelf so the logic is tested in Node with an in-memory
// shelf (tests/cache-persister.test.cjs).
import type { PersistedClient, Persister } from "@tanstack/react-query-persist-client";

/** Where the entries live: named text values. A shelf never throws on `get`
 * for an entry it cannot read (missing, damaged, its key gone): it says null,
 * and the persister drops that entry. */
export type Shelf = {
  get(name: string): Promise<string | null>;
  set(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
  /** Every entry name on the shelf (to find ones no index names). */
  names(): Promise<string[]>;
  /** Everything gone, and whatever protects it (the shelf's key) with it. */
  clear(): Promise<void>;
};

/** One query as TanStack dehydrates it. */
type DehydratedQuery = PersistedClient["clientState"]["queries"][number];

/** The index: which entry holds which query, and how fresh each is. */
type Index = {
  v: 1;
  buster: string;
  timestamp: number;
  /** queryHash → its entry: the entry's name, when its data was last updated, its size. */
  entries: Record<string, { name: string; at: number; chars: number }>;
  /** Paused mutations, as dehydrated (few and small: kept in the index itself). */
  mutations: PersistedClient["clientState"]["mutations"];
};

export const INDEX = "index";
/** 1.5 million characters: one query bigger than this is not kept. */
export const MAX_ENTRY_CHARS = 1_500_000;
/** 8 million characters in all: what a start reads at most. */
export const MAX_TOTAL_CHARS = 8_000_000;
/** Writes wait this long after a change, so a burst of changes is one write. */
export const THROTTLE_MS = 1000;

/** The entry name of a query: a short stable hash of its key (FNV-1a, 52 bits,
 * as base 36), so any key makes a safe file name. A collision would only make
 * two queries share a file; the index keeps the full queryHash and a restore
 * checks it, so the wrong data is never handed to a query. */
export function entryName(queryHash: string): string {
  // Two 32-bit FNV-1a halves with different offsets, joined.
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < queryHash.length; i++) {
    const c = queryHash.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193 + 0x200) >>> 0;
  }
  return `q-${a.toString(36)}${(b & 0xfffff).toString(36)}`;
}

type Options = {
  shelf: Shelf;
  /** Writes wait this long (ms) for more changes. Tests pass 0. */
  throttleMs?: number;
  maxEntryChars?: number;
  maxTotalChars?: number;
  /** A cache kept the old way (one value), read once when there is no index
   * yet and then deleted, so the first start after this update still opens
   * on saved data. */
  legacy?: { read: () => Promise<PersistedClient | undefined>; remove: () => Promise<void> };
  /** Only so the tests can see what happened; nothing in the app sets it. */
  onWrite?: (written: string[], removed: string[]) => void;
};

export type SplitPersister = Persister & {
  /** Waits for the writes already due (tests, and sign-out ordering). */
  settle(): Promise<void>;
};

export function createSplitPersister(opts: Options): SplitPersister {
  const { shelf } = opts;
  const throttleMs = opts.throttleMs ?? THROTTLE_MS;
  const maxEntry = opts.maxEntryChars ?? MAX_ENTRY_CHARS;
  const maxTotal = opts.maxTotalChars ?? MAX_TOTAL_CHARS;

  // Every shelf operation runs one after another on this chain, so a sign-out
  // (removeClient) can never be overtaken by a write of the person leaving.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = chain.then(work, work);
    chain = next.catch(() => {});
    return next;
  };

  // What is on the shelf now, as the last write or the restore left it.
  let known: Index | null = null;
  let waiting: PersistedClient | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  async function readIndex(): Promise<Index | null> {
    const text = await shelf.get(INDEX);
    if (!text) return null;
    try {
      const idx = JSON.parse(text) as Index;
      return idx && idx.v === 1 && idx.entries ? idx : null;
    } catch {
      return null;
    }
  }

  async function write(client: PersistedClient): Promise<void> {
    const before = known ?? (await readIndex()) ?? { v: 1, buster: client.buster, timestamp: 0, entries: {}, mutations: [] };
    // Newest first, so the budget keeps what was updated most recently.
    const queries = [...client.clientState.queries].sort((x, y) => (y.state.dataUpdatedAt || 0) - (x.state.dataUpdatedAt || 0));
    const entries: Index["entries"] = {};
    const written: string[] = [];
    let total = 0;
    for (const q of queries) {
      const at = q.state.dataUpdatedAt || 0;
      const had = before.entries[q.queryHash];
      // Unchanged since the last write: its entry stays as it is.
      if (had && had.at === at && before.buster === client.buster) {
        if (total + had.chars > maxTotal) continue;
        total += had.chars;
        entries[q.queryHash] = had;
        continue;
      }
      const text = JSON.stringify(q);
      if (text.length > maxEntry || total + text.length > maxTotal) continue;
      const name = entryName(q.queryHash);
      await shelf.set(name, text);
      written.push(name);
      total += text.length;
      entries[q.queryHash] = { name, at, chars: text.length };
    }
    const next: Index = { v: 1, buster: client.buster, timestamp: client.timestamp, entries, mutations: client.clientState.mutations };
    // The index goes after the entries it names: a write cut short leaves the
    // old index, naming entries that are all still whole.
    await shelf.set(INDEX, JSON.stringify(next));
    known = next;
    // Entries no longer named (queries gone, over the budget, renamed).
    const keep = new Set(Object.values(entries).map((e) => e.name));
    const removed = Object.values(before.entries).map((e) => e.name).filter((n) => !keep.has(n));
    for (const n of new Set(removed)) await shelf.remove(n);
    opts.onWrite?.(written, [...new Set(removed)]);
  }

  function flushSoon() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      const client = waiting;
      waiting = null;
      if (client) serial(() => write(client)).catch(() => { /* kept next time */ });
    }, throttleMs);
  }

  async function restore(): Promise<PersistedClient | undefined> {
    const idx = await readIndex();
    if (!idx) {
      // No index: a phone still holding the cache the old way opens on it
      // once; it is written the new way by the next write.
      if (!opts.legacy) return undefined;
      let old: PersistedClient | undefined;
      try { old = await opts.legacy.read(); } catch { old = undefined; }
      await opts.legacy.remove().catch(() => {});
      return old;
    }
    const found = await Promise.all(Object.entries(idx.entries).map(async ([hash, e]) => {
      const text = await shelf.get(e.name);
      if (!text) return null;
      try {
        const q = JSON.parse(text) as DehydratedQuery;
        return q.queryHash === hash ? q : null;
      } catch {
        return null;
      }
    }));
    const queries = found.filter((q): q is DehydratedQuery => !!q);
    // What could not be read is forgotten by the next write; files no index
    // names (a write cut short) are removed now.
    const kept = new Set(Object.values(idx.entries).map((e) => e.name));
    kept.add(INDEX);
    known = { ...idx, entries: Object.fromEntries(Object.entries(idx.entries).filter(([hash]) => queries.some((q) => q.queryHash === hash))) };
    shelf.names().then((names) => names.filter((n) => !kept.has(n)).forEach((n) => { shelf.remove(n).catch(() => {}); })).catch(() => {});
    return { buster: idx.buster, timestamp: idx.timestamp, clientState: { queries, mutations: idx.mutations || [] } };
  }

  return {
    persistClient(client) {
      waiting = client;
      flushSoon();
    },
    restoreClient: () => serial(restore),
    removeClient() {
      if (timer) clearTimeout(timer);
      timer = null;
      waiting = null;
      known = null;
      return serial(() => shelf.clear());
    },
    settle: () => serial(async () => {}),
  };
}
