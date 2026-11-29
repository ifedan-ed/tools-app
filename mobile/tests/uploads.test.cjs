// My files (src/lib/uploads.ts): each file goes up in a request of its own,
// at most two at a time, as `files`; a file refused before sending (its type,
// 20 MB or more) is said and never sent; one refused by the server does not
// stop the rest; the list, its status lines and usage read as the server
// sends them; a finished job's `uploads` says what was drawn on; and
// generateResource sends the chosen files as `uploads`.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('react-native', { Platform: { OS: 'ios' }, Share: { share: async () => {} } });
stub('expo', { requireOptionalNativeModule: () => null });
class File { constructor(uri) { this.uri = uri; } async bytes() { return new Uint8Array([1]); } }
stub('expo-file-system', { File, Directory: class {}, Paths: {} });
stub('expo-sharing', { isAvailableAsync: async () => true, shareAsync: async () => {} });

global.FormData = class { constructor() { this._parts = []; } append(k, v) { this._parts.push([k, v]); } };

// The server: every request seen, answered by `reply`.
const seen = [];
let reply = () => ({ status: 200, body: {} });
let inFlight = 0, most = 0;
global.XMLHttpRequest = class {
  constructor() { this.upload = {}; this.headers = {}; }
  open(method, url) { this.method = method; this.url = url; }
  setRequestHeader(k, v) { this.headers[k] = v; }
  send(form) {
    inFlight++; most = Math.max(most, inFlight);
    const parts = form._parts.map(([k, v]) => [k, v && v.name]);
    seen.push({ method: this.method, url: this.url, parts });
    setTimeout(() => {
      inFlight--;
      this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 1 });
      const r = reply(parts);
      this.status = r.status;
      this.responseText = JSON.stringify(r.body);
      this.onload();
    }, 5);
  }
};
global.fetch = async (url, init = {}) => {
  seen.push({ method: init.method || 'GET', url, body: init.body ? JSON.parse(init.body) : undefined });
  const r = reply(null, url, init);
  return { ok: r.status < 400, status: r.status, text: async () => JSON.stringify(r.body) };
};

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'tok', () => {});
const up = require('../src/lib/uploads.ts');
const res = require('../src/lib/resources.ts');

const READY = { id: 'u1', name: 'Guideline.pdf', kind: 'pdf', bytes: 2_500_000, status: 'ready', error: null, notice: null, pages: 12, chunks: 40, pictures: 3, created_at: 'x', updated_at: 'x' };

test('each file in a request of its own, as `files`, at most two at once; refusals said, the rest still sent', async () => {
  seen.length = 0; most = 0;
  reply = (parts) => parts[0][1] === 'b.docx'
    ? { status: 409, body: { error: 'You have 50 files, the most kept. Delete one first.', code: 'UPLOAD_QUOTA' } }
    : { status: 202, body: { success: true, uploads: [{ ...READY, id: parts[0][1], name: parts[0][1], status: 'queued' }] } };
  const files = [
    { uri: 'file:///a.pdf', name: 'a.pdf', size: 1000 },
    { uri: 'file:///b.docx', name: 'b.docx', size: 1000 },
    { uri: 'file:///c.pptx', name: 'c.pptx', size: 1000 },
    { uri: 'file:///big.pdf', name: 'big.pdf', size: 20 * 1024 * 1024 },
    { uri: 'file:///d.txt', name: 'd.txt', size: 10 },
    { uri: 'file:///e.jpg', name: 'e.jpg', size: 10 },
  ];
  const out = await up.sendAll(files, (p) => up.sendFile(p, () => {}));
  assert.equal(seen.length, 4, 'the two refused before sending are never sent');
  assert.ok(most <= 2, `at most two at once (saw ${most})`);
  for (const s of seen) {
    assert.equal(s.url, 'https://example.test/api/my-resources/uploads');
    assert.equal(s.parts.length, 1);
    assert.equal(s.parts[0][0], 'files');
  }
  assert.equal(out[0].upload.id, 'a.pdf');
  assert.equal(out[1].error, 'You have 50 files, the most kept. Delete one first.');
  assert.equal(out[2].upload.id, 'c.pptx');
  assert.match(out[3].error, /larger than 20 MB/);
  assert.equal(out[4].upload.id, 'd.txt');
  assert.match(out[5].error, /not a PDF, Word/);
});

test('the type a file is sent as comes from its name', () => {
  assert.equal(up.mimeFor('x.PDF'), 'application/pdf');
  assert.equal(up.mimeFor('x.pptx'), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  assert.equal(up.mimeFor('notes.txt'), 'text/plain');
  assert.equal(up.refusal({ uri: '', name: 'a.docx', size: 20 * 1024 * 1024 - 1 }), null);
});

test('status lines, sizes and usage', () => {
  assert.equal(up.statusLine({ ...READY, status: 'queued' }), 'Waiting');
  assert.equal(up.statusLine({ ...READY, status: 'processing' }), 'Reading…');
  assert.equal(up.statusLine(READY), 'Ready · 12 pages · 3 pictures');
  assert.equal(up.statusLine({ ...READY, pages: 1, pictures: 0 }), 'Ready · 1 page');
  assert.equal(up.statusLine({ ...READY, status: 'failed', error: 'No text could be read from this file.' }), 'Failed — No text could be read from this file.');
  assert.equal(up.isBusy({ status: 'processing' }), true);
  assert.equal(up.isBusy({ status: 'ready' }), false);
  assert.equal(up.usageLine({ files: 3, bytes: 12 * 1048576, maxFiles: 50, maxBytes: 300 * 1048576, maxFileBytes: 1, unlimited: false }), '3 of 50 files · 12 MB of 300 MB');
  assert.equal(up.usageLine({ files: 1, bytes: 500, maxFiles: null, maxBytes: null, maxFileBytes: 1, unlimited: true }), '1 file · 500 B');
});

test('the list, one, its pictures and delete', async () => {
  seen.length = 0;
  reply = (_, url, init) => {
    if (url.endsWith('/uploads')) return { status: 200, body: { uploads: [READY], usage: { files: 1, bytes: 1, maxFiles: 50, maxBytes: 9, maxFileBytes: 9, unlimited: false }, accept: ['.pdf'] } };
    if (url.endsWith('/pictures')) return { status: 200, body: { pictures: [{ id: 'p1', page: 3, width: 800, height: 600 }] } };
    if (init.method === 'DELETE') return { status: 200, body: { success: true } };
    return { status: 200, body: { upload: READY } };
  };
  const list = await up.listUploads();
  assert.equal(list.uploads[0].id, 'u1');
  assert.equal(list.usage.maxFiles, 50);
  assert.equal((await up.getUpload('u1')).name, 'Guideline.pdf');
  assert.equal((await up.uploadPictures('u1'))[0].page, 3);
  await up.deleteUpload('u1');
  assert.deepEqual(seen.map((s) => `${s.method} ${s.url.replace('https://example.test/api', '')}`), [
    'GET /my-resources/uploads', 'GET /my-resources/uploads/u1', 'GET /my-resources/uploads/u1/pictures', 'DELETE /my-resources/uploads/u1']);
  // A server without My files (no group: 404 page or nothing) is an empty list, not a crash.
  reply = () => ({ status: 200, body: { success: true } });
  assert.deepEqual((await up.listUploads()).uploads, []);
});

test('a resource made with chosen files sends them as `uploads`, and its job says what it drew on', async () => {
  seen.length = 0;
  reply = () => ({ status: 202, body: { success: true, job: { id: 9 } } });
  const base = { topic: 'croup', kind: 'presentation', slideCount: 8, wordCount: 800, model: '', theme: '', format: '', details: '', refinement: '', sources: res.NO_EXTRAS };
  await res.generateResource({ ...base, uploads: ['u1', 'u2'] });
  await res.generateResource(base);
  assert.deepEqual(seen[0].body.uploads, ['u1', 'u2']);
  assert.equal('uploads' in seen[1].body, false, 'no files chosen: nothing sent');
  const job = (uploads) => ({ id: 1, topic: 't', kind: 'presentation', status: 'done', created_at: '', result: { searches: [], deckNotices: ['Slide 3 was cut'], uploads } });
  assert.deepEqual(res.jobNotices(job({ used: true, files: 2, passages: 7, pictures: 1 })),
    ['Drew on 7 passages from your 2 files; 1 picture placed on slides.', 'Slide 3 was cut']);
  assert.deepEqual(res.jobNotices(job({ used: false, files: 1, passages: 0, pictures: 0 })), ['Nothing in your 1 file matched the topic.', 'Slide 3 was cut']);
  assert.deepEqual(res.jobNotices(job(null)), ['Slide 3 was cut']);
});
