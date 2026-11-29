// The saved cache (src/lib/cachePersister): each query in an entry of its
// own, written only when its data changed, a burst of changes written once,
// an index written after the entries it names, the size limits (one entry,
// the whole), the newest kept first, damaged or missing entries dropped
// without losing the rest, files no index names cleaned up, the old one-value
// cache read once and deleted, and sign-out never overtaken by a write.
// A real QueryClient (query-core) dehydrates and hydrates; an in-memory
// shelf stands in for the encrypted files (lib/cacheShelf).
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { QueryClient, dehydrate, hydrate } = require('@tanstack/query-core');

const { createSplitPersister, entryName, INDEX } = require('../src/lib/cachePersister.ts');

function memoryShelf() {
  const items = new Map();
  const log = [];
  return {
    items, log,
    shelf: {
      async get(n) { return items.has(n) ? items.get(n) : null; },
      async set(n, t) { log.push(['set', n]); items.set(n, t); },
      async remove(n) { log.push(['remove', n]); items.delete(n); },
      async names() { return [...items.keys()]; },
      async clear() { log.push(['clear']); items.clear(); },
    },
  };
}

const snapshot = (qc) => ({ buster: '1', timestamp: Date.now(), clientState: dehydrate(qc) });
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

async function persistNow(p, qc) {
  p.persistClient(snapshot(qc));
  await tick();
  await p.settle();
}

test('each query is an entry of its own; the index names them; a restore gives them back', async () => {
  const { shelf, items } = memoryShelf();
  const p = createSplitPersister({ shelf, throttleMs: 0 });
  const qc = new QueryClient();
  qc.setQueryData(['me'], { name: 'Ada' });
  qc.setQueryData(['dashboard'], { questions_seen: 12 });
  await persistNow(p, qc);
  assert.equal(items.size, 3);
  const idx = JSON.parse(items.get(INDEX));
  assert.deepEqual(Object.keys(idx.entries).sort(), ['["dashboard"]', '["me"]']);

  const fresh = createSplitPersister({ shelf, throttleMs: 0 });
  const back = await fresh.restoreClient();
  const qc2 = new QueryClient();
  hydrate(qc2, back.clientState);
  assert.deepEqual(qc2.getQueryData(['me']), { name: 'Ada' });
  assert.deepEqual(qc2.getQueryData(['dashboard']), { questions_seen: 12 });
  assert.equal(back.buster, '1');
});

test('only a query whose data changed is written again; a burst of changes is one write', async () => {
  const { shelf, log } = memoryShelf();
  const p = createSplitPersister({ shelf, throttleMs: 20 });
  const qc = new QueryClient();
  qc.setQueryData(['me'], { name: 'Ada' });
  qc.setQueryData(['articles'], [1, 2, 3]);
  await persistNow(p, qc);
  await tick(30);
  await p.settle();
  log.length = 0;
  // Three changes to one query within the throttle: written once.
  for (const n of [1, 2, 3]) {
    qc.setQueryData(['me'], { name: `Ada ${n}` }, { updatedAt: Date.now() + n });
    p.persistClient(snapshot(qc));
  }
  await tick(40);
  await p.settle();
  const sets = log.filter(([op]) => op === 'set').map(([, n]) => n);
  assert.deepEqual(sets, [entryName('["me"]'), INDEX]);
});

test('the index is written after the entries it names', async () => {
  const { shelf, log } = memoryShelf();
  const p = createSplitPersister({ shelf, throttleMs: 0 });
  const qc = new QueryClient();
  qc.setQueryData(['a'], 1);
  qc.setQueryData(['b'], 2);
  await persistNow(p, qc);
  assert.deepEqual(log.at(-1), ['set', INDEX]);
});

test('a query too big is not kept; past the total the oldest go first', async () => {
  const { shelf, items } = memoryShelf();
  const p = createSplitPersister({ shelf, throttleMs: 0, maxEntryChars: 1000, maxTotalChars: 1100 });
  const qc = new QueryClient();
  const now = Date.now();
  qc.setQueryData(['huge'], 'x'.repeat(1200), { updatedAt: now });
  qc.setQueryData(['old'], 'o'.repeat(150), { updatedAt: now - 3000 });
  qc.setQueryData(['mid'], 'm'.repeat(150), { updatedAt: now - 2000 });
  qc.setQueryData(['new'], 'n'.repeat(150), { updatedAt: now - 1000 });
  await persistNow(p, qc);
  const kept = Object.keys(JSON.parse(items.get(INDEX)).entries).sort();
  // Each entry is ~470 characters of JSON: two fit in 1100, the newest two.
  assert.deepEqual(kept, ['["mid"]', '["new"]']);
  assert.equal(items.has(entryName('["huge"]')), false);
});

test('a query gone from the cache loses its entry', async () => {
  const { shelf, items } = memoryShelf();
  const p = createSplitPersister({ shelf, throttleMs: 0 });
  const qc = new QueryClient();
  qc.setQueryData(['a'], 1);
  qc.setQueryData(['b'], 2);
  await persistNow(p, qc);
  qc.removeQueries({ queryKey: ['b'] });
  await persistNow(p, qc);
  assert.equal(items.has(entryName('["b"]')), false);
  assert.equal(items.has(entryName('["a"]')), true);
});

test('a damaged or missing entry is dropped; the rest are restored', async () => {
  const { shelf, items } = memoryShelf();
  const p = createSplitPersister({ shelf, throttleMs: 0 });
  const qc = new QueryClient();
  qc.setQueryData(['a'], 1);
  qc.setQueryData(['b'], 2);
  qc.setQueryData(['c'], 3);
  await persistNow(p, qc);
  items.set(entryName('["a"]'), '{not json');
  items.delete(entryName('["b"]'));
  const back = await createSplitPersister({ shelf, throttleMs: 0 }).restoreClient();
  assert.deepEqual(back.clientState.queries.map((q) => q.queryHash), ['["c"]']);
});

test('an entry holding another query (a name collision) is never handed out', async () => {
  const { shelf, items } = memoryShelf();
  const p = createSplitPersister({ shelf, throttleMs: 0 });
  const qc = new QueryClient();
  qc.setQueryData(['a'], 1);
  qc.setQueryData(['b'], 2);
  await persistNow(p, qc);
  items.set(entryName('["a"]'), items.get(entryName('["b"]')));
  const back = await createSplitPersister({ shelf, throttleMs: 0 }).restoreClient();
  assert.deepEqual(back.clientState.queries.map((q) => q.queryHash), ['["b"]']);
});

test('files no index names (a write cut short) are removed at restore', async () => {
  const { shelf, items } = memoryShelf();
  const p = createSplitPersister({ shelf, throttleMs: 0 });
  const qc = new QueryClient();
  qc.setQueryData(['a'], 1);
  await persistNow(p, qc);
  items.set('q-stray', '{}');
  items.set(`${entryName('["a"]')}.part`, 'half');
  await createSplitPersister({ shelf, throttleMs: 0 }).restoreClient();
  await tick();
  assert.deepEqual([...items.keys()].sort(), [entryName('["a"]'), INDEX].sort());
});

test('no index: the old one-value cache is read once, then deleted', async () => {
  const { shelf } = memoryShelf();
  const qc = new QueryClient();
  qc.setQueryData(['me'], { name: 'Ada' });
  let old = JSON.stringify(snapshot(qc));
  const legacy = { read: async () => (old ? JSON.parse(old) : undefined), remove: async () => { old = null; } };
  const back = await createSplitPersister({ shelf, throttleMs: 0, legacy }).restoreClient();
  assert.equal(back.clientState.queries[0].queryHash, '["me"]');
  assert.equal(old, null);
  // Unreadable (Android's 2 MB row): nothing restored, and still deleted.
  old = 'x';
  const broken = { read: async () => { throw new Error('Row too big to fit into CursorWindow'); }, remove: async () => { old = null; } };
  assert.equal(await createSplitPersister({ shelf, throttleMs: 0, legacy: broken }).restoreClient(), undefined);
  assert.equal(old, null);
});

test('sign-out: a write already due never lands after the shelf is cleared', async () => {
  const { shelf, items, log } = memoryShelf();
  const p = createSplitPersister({ shelf, throttleMs: 10 });
  const qc = new QueryClient();
  qc.setQueryData(['me'], { name: 'Ada' });
  p.persistClient(snapshot(qc));
  await p.removeClient();
  await tick(30);
  await p.settle();
  assert.equal(items.size, 0);
  assert.deepEqual(log, [['clear']]);
});

test('sign-out while a write is running: the clear comes after it', async () => {
  const { shelf, items } = memoryShelf();
  const slow = { ...shelf, set: async (n, t) => { await tick(15); return shelf.set(n, t); } };
  const p = createSplitPersister({ shelf: slow, throttleMs: 0 });
  const qc = new QueryClient();
  qc.setQueryData(['me'], { name: 'Ada' });
  p.persistClient(snapshot(qc));
  await tick(2);
  await p.removeClient();
  await p.settle();
  assert.equal(items.size, 0);
});

test('entry names are stable, distinct and file-safe', () => {
  const a = entryName('["article",{"ref":"12"}]');
  assert.equal(a, entryName('["article",{"ref":"12"}]'));
  assert.notEqual(a, entryName('["article",{"ref":"13"}]'));
  assert.match(a, /^q-[0-9a-z]+$/);
  const seen = new Set();
  for (let i = 0; i < 20000; i++) seen.add(entryName(`["article",${i}]`));
  assert.equal(seen.size, 20000);
});
