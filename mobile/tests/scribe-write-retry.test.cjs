// A write that can't reach the server while the phone counts as online (the
// server restarting, a dropped connection NetInfo never saw) is kept, not
// stuck: the page offers Try again, and the app tries it again by itself when
// it comes to the front and every minute (app/_layout.tsx resync), as it does
// for notes waiting to be saved.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('react-native', { Platform: { OS: 'ios' } });
stub('expo', { requireOptionalNativeModule: () => null });
class Directory { constructor(base, name) { this.uri = `${base.uri}${name}/`; this.exists = true; } create() {} }
class File { constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; this.exists = true; } async move(dest) { this.uri = dest.uri; } delete() {} }
stub('expo-file-system', { Directory, File, Paths: { document: { uri: 'file:///app/Documents/' }, cache: { uri: 'file:///app/Caches/' } } });
const stored = new Map();
stub('@react-native-async-storage/async-storage', {
  __esModule: true,
  default: {
    getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => { stored.set(k, v); }, removeItem: async (k) => { stored.delete(k); },
    getAllKeys: async () => [...stored.keys()], multiGet: async (keys) => keys.map((k) => [k, stored.get(k) ?? null]), multiRemove: async (keys) => { keys.forEach((k) => stored.delete(k)); },
  },
});
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => true, onOnlineChange: () => () => {}, useOnline: () => true });
stub(path.join(__dirname, '../src/lib/outbox.ts'), { send: async () => {} });
stub(path.join(__dirname, '../src/lib/filePart.ts'), { filePart: (uri, name, type) => ({ name, type, bytes: async () => new Uint8Array() }) });

const fs = require('fs');
const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});
let down = true;
const sent = [];
global.fetch = async (url, opts = {}) => {
  const p = url.replace('https://example.test/api', '');
  if (down && p.startsWith('/generate')) throw new TypeError('Network request failed');
  sent.push(p);
  const json = p === '/generate-hpi-encounter' ? { success: true, hpi: 'The HPI.', model: 'm' }
    : p === '/memories/context' ? { success: true, context: '' }
    : p === '/encounters/saved' ? { success: true, id: 92 } : { success: true };
  return { ok: true, status: 200, json: async () => json, text: async () => JSON.stringify(json) };
};
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

const drafts = require('../src/lib/scribe/drafts.ts');
const write = require('../src/lib/scribe/write.ts');
require('../src/lib/scribe/save.ts');

test('the server unreachable while online: kept, and written by the next try with nothing changing on the phone', async () => {
  const d = drafts.newDraft('encounter', undefined, { transcript: 'Mum says fever.' });
  assert.equal(await write.writeDraft(d.id), 'queued');
  assert.equal(drafts.getDraft(d.id).pendingWrite, true);
  down = false;
  write.writeWaiting();
  await settle();
  assert.ok(sent.includes('/generate-hpi-encounter'));
  assert.equal(drafts.getDraft(d.id).note, 'The HPI.');
  assert.equal(drafts.getDraft(d.id).pendingWrite, false);
});

test('the app tries notes waiting to be written and saved again when it comes to the front and every minute', () => {
  const layout = fs.readFileSync(path.join(__dirname, '../src/app/_layout.tsx'), 'utf8');
  const resync = layout.slice(layout.indexOf('function resync()'), layout.indexOf('AppState.addEventListener'));
  assert.match(resync, /saveWaiting\(\)/);
  assert.match(resync, /writeWaiting\(\)/);
  assert.match(layout, /AppState\.addEventListener\("change", \(s\) => \{\s*if \(s === "active"\) resync\(\);/);
  assert.match(layout, /setInterval\(\(\) => \{ if \(AppState\.currentState === "active"\) resync\(\); \}, 60_000\)/);
});

test('the page offers Try again, not a disabled "Writes when online", when the phone is online', () => {
  const page = fs.readFileSync(path.join(__dirname, '../src/components/scribe/ScribePage.tsx'), 'utf8');
  assert.match(page, /d\.pendingWrite\s*\?\s*online\s*\?\s*<BarButton label="Try again"/);
});
