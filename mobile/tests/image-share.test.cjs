// Share for a generated image (lib/imageShare.ts): the picture is fetched
// with this phone's session from its job's download route into the cache and
// handed to the share sheet as what it is (PNG, JPEG or WebP), so iOS offers
// Save Image — the way resources.ts's downloadAndShare hands over an export.
// expo-file-system and expo-sharing are native; their stand-ins here record
// what they were asked to do.
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

const Platform = { OS: 'ios' };
stub('react-native', { Platform });
stub('expo-crypto', { __esModule: true, randomUUID: () => 'aaaaaaaa-0000-4000-8000-000000000000' });

// The cache as a set of folder URIs, and every call made on it.
const folders = new Set();
const done = [];
let download = async () => { throw new Error('no download scripted'); };
const uriOf = (p) => (typeof p === 'string' ? p : p.uri);
class Directory {
  constructor(...parts) { this.uri = parts.map(uriOf).join('/'); }
  get exists() { return folders.has(this.uri); }
  create(opts) { done.push(['create', this.uri, opts]); folders.add(this.uri); }
  delete() { done.push(['delete', this.uri]); folders.delete(this.uri); }
}
class File {
  constructor(uri) { this.uri = uri; }
  get extension() { return path.extname(this.uri); }
  static async downloadFileAsync(url, destination, options) {
    done.push(['download', url, destination, options]);
    return new File(`${destination.uri}/${await download()}`);
  }
}
stub('expo-file-system', { __esModule: true, Directory, File, Paths: { cache: new Directory('file:///cache') } });

const sharing = { available: true, shared: [] };
stub('expo-sharing', {
  __esModule: true,
  isAvailableAsync: async () => sharing.available,
  // As expo-sharing does on iOS and Android: resolves once the sheet is closed,
  // whatever was (or wasn't) picked in it.
  shareAsync: async (uri, options) => { sharing.shared.push({ uri, options }); },
});

let signedOut = 0;
const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => { signedOut++; });
const { clearSharedImages, downloadAndShareImage, imageShareType } = require('../src/lib/imageShare.ts');

const JOB = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const FOLDER = 'file:///cache/generated-images';

beforeEach(() => {
  Platform.OS = 'ios';
  folders.clear();
  done.length = 0;
  sharing.available = true;
  sharing.shared.length = 0;
  signedOut = 0;
  download = async () => 'generated-image.png';
});

test('the job\'s picture is downloaded with this phone\'s session into the cache, then shared as a PNG', async () => {
  await downloadAndShareImage(JOB);
  const downloads = done.filter((d) => d[0] === 'download');
  assert.equal(downloads.length, 1);
  const [, url, destination, options] = downloads[0];
  assert.equal(url, `https://example.test/api/clinical-assistant/image/jobs/${JOB}/download`);
  assert.deepEqual(options.headers, { Authorization: 'Bearer test-token' });
  assert.equal(options.idempotent, true);
  // A folder, not a file: the file keeps the name (and extension) the server gives it.
  assert.ok(destination instanceof Directory);
  assert.equal(destination.uri, FOLDER);
  assert.deepEqual(sharing.shared, [{
    uri: `${FOLDER}/generated-image.png`,
    options: { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Generated image' },
  }]);
});

// The download route and its file name are the Go server's now, tested
// there (tools-go internal/images: the job is the account's, and the file is
// generated-image.png/.jpg/.webp, the extension imageShareType reads).

test('JPEG and WebP are handed over as what they are; anything else as PNG', () => {
  assert.deepEqual(imageShareType('.png'), { mimeType: 'image/png', UTI: 'public.png' });
  assert.deepEqual(imageShareType('.jpg'), { mimeType: 'image/jpeg', UTI: 'public.jpeg' });
  assert.deepEqual(imageShareType('.JPEG'), { mimeType: 'image/jpeg', UTI: 'public.jpeg' });
  assert.deepEqual(imageShareType('.webp'), { mimeType: 'image/webp', UTI: 'org.webmproject.webp' });
  assert.deepEqual(imageShareType(''), { mimeType: 'image/png', UTI: 'public.png' });
  assert.deepEqual(imageShareType('.bin'), { mimeType: 'image/png', UTI: 'public.png' });
});

test('a JPEG the server sends is shared as a JPEG', async () => {
  download = async () => 'generated-image.jpg';
  await downloadAndShareImage(JOB);
  assert.equal(sharing.shared[0].uri, `${FOLDER}/generated-image.jpg`);
  assert.equal(sharing.shared[0].options.mimeType, 'image/jpeg');
  assert.equal(sharing.shared[0].options.UTI, 'public.jpeg');
});

test('only the picture last shared is kept: the folder is emptied before each download, and by signing out', async () => {
  folders.add(FOLDER);
  await downloadAndShareImage(JOB);
  const order = done.map((d) => d[0]);
  assert.deepEqual(order, ['delete', 'create', 'download']);

  done.length = 0;
  clearSharedImages();
  assert.deepEqual(done, [['delete', FOLDER]]);
  done.length = 0;
  clearSharedImages(); // nothing there: nothing to do, and no error
  assert.deepEqual(done, []);

  const layout = read('mobile/src/app/_layout.tsx');
  const signOut = layout.slice(layout.indexOf('onSignOut(async (ended) => {'), layout.indexOf('});', layout.indexOf('onSignOut(async (ended) => {')));
  assert.ok(signOut.includes('clearSharedImages();'), 'signing out removes a shared picture with everything else of the person\'s');
});

test('closing the share sheet without picking anything is not an error — expo-sharing resolves on every dismissal', async () => {
  await assert.doesNotReject(downloadAndShareImage(JOB));
  // What the stand-in above assumes, read from expo-sharing itself.
  const ios = read('mobile/node_modules/expo-sharing/ios/SharingModule.swift');
  const handler = ios.slice(ios.indexOf('activityController.completionWithItemsHandler'), ios.indexOf('guard let currentViewcontroller'));
  assert.ok(/promise\.resolve\(nil\)/.test(handler) && !/reject/.test(handler), 'expo-sharing (iOS) should resolve on dismissal, cancelled or not');
});

test('a session the server ended signs the phone out; nothing is shared', async () => {
  download = async () => { throw new Error('Unable to download a file: response has status 401'); };
  await assert.rejects(downloadAndShareImage(JOB), { status: 401, message: 'Signed out' });
  assert.equal(signedOut, 1);
  assert.equal(sharing.shared.length, 0);
});

test('a picture that is gone, a server error and no connection each say what happened', async () => {
  download = async () => { throw new Error('Unable to download a file: response has status 404'); };
  await assert.rejects(downloadAndShareImage(JOB), { status: 404, message: 'That image is gone' });
  download = async () => { throw new Error('Unable to download a file: HTTP 503'); }; // Android's wording
  await assert.rejects(downloadAndShareImage(JOB), { status: 503, message: 'Could not download (503)' });
  download = async () => { throw new Error('Unable to download a file: The Internet connection appears to be offline.'); };
  await assert.rejects(downloadAndShareImage(JOB), { status: 0, message: 'No connection — check your network' });
  assert.equal(sharing.shared.length, 0);
  assert.equal(signedOut, 0);
});

test('no share sheet on the phone: said before anything is downloaded', async () => {
  sharing.available = false;
  await assert.rejects(downloadAndShareImage(JOB), { message: 'Sharing is not available on this phone' });
  assert.equal(done.filter((d) => d[0] === 'download').length, 0);
});

test('something that is not a job id is refused before any request', async () => {
  for (const id of ['', 'not-a-job', '../../users/1', `${JOB}/../x`]) {
    await assert.rejects(downloadAndShareImage(id), { message: 'That image cannot be shared' });
  }
  assert.equal(done.length, 0);
});

test('the browser build saves the picture as a file, fetched with the session', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); // the object URL's later revoke
  Platform.OS = 'web';
  const fetched = [];
  const clicked = [];
  const priorFetch = globalThis.fetch;
  const priorDocument = globalThis.document;
  const priorUrl = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  globalThis.fetch = async (url, opts) => {
    fetched.push({ url, headers: opts.headers });
    return { ok: true, status: 200, blob: async () => ({ type: 'image/jpeg' }) };
  };
  globalThis.document = {
    createElement: () => ({ click() { clicked.push({ href: this.href, download: this.download }); }, remove() {} }),
    body: { appendChild() {} },
  };
  URL.createObjectURL = () => 'blob:picture';
  URL.revokeObjectURL = () => {};
  try {
    await downloadAndShareImage(JOB);
  } finally {
    globalThis.fetch = priorFetch;
    globalThis.document = priorDocument;
    URL.createObjectURL = priorUrl.create;
    URL.revokeObjectURL = priorUrl.revoke;
  }
  assert.deepEqual(fetched, [{ url: `https://example.test/api/clinical-assistant/image/jobs/${JOB}/download`, headers: { Authorization: 'Bearer test-token' } }]);
  assert.deepEqual(clicked, [{ href: 'blob:picture', download: 'generated-image.jpg' }]);
  assert.equal(done.length, 0, 'nothing native touched');
});

test('Share is offered for a generated image only — the viewer is given its job; a photo has none', () => {
  // The chat screen and the rows it draws (the Images list is retired).
  const chat = read('mobile/src/components/chat/ChatScreen.tsx') + read('mobile/src/components/chat/MessageList.tsx');
  assert.ok(chat.includes('onView({ ...imageSource(job.imageUrl!), jobId })'), 'an answer\'s generated image opens with its job');
  assert.ok(chat.includes('setViewing({ uri: pictureUri(a) })'), 'a photo opens without one');
  assert.ok(chat.includes('<ImageViewer image={viewing} onClose={() => setViewing(null)} />'));
  const viewer = read('mobile/src/components/ImageViewer.tsx');
  assert.ok(viewer.includes('{image?.jobId ? <ShareButton jobId={image.jobId} busy={sharing} onBusy={setSharing} /> : null}'));
  assert.ok(/<Button label="Share" icon="share" busy=\{busy\} onPress=\{share\} \/>/.test(viewer));
  // Its errors show over the picture: a toast host of its own inside the modal.
  assert.ok(/<Modal[^>]*>\s*\{\/\*[^*]*\*\/\}\s*<ToastHost>/.test(viewer), 'the viewer\'s toasts are drawn inside its modal');
});
