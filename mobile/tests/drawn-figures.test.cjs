// Figures everywhere, no picture model (the server's draw_figure): Create
// image is retired — nothing in the app asks for a new picture, Images is
// the pictures made before, read only — and My Resources' switch adds
// figures, a finished job saying how many were drawn and which were not.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('react-native', { Platform: { OS: 'ios' }, Share: { share: async () => {} } });
stub('expo', { requireOptionalNativeModule: () => null });
stub('expo-file-system', { File: class {}, Directory: class {}, Paths: {} });
stub('expo-sharing', { isAvailableAsync: async () => true, shareAsync: async () => {} });

const res = require('../src/lib/resources.ts');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const job = (result) => ({ id: 1, topic: 't', kind: 'presentation', status: 'done', created_at: '', result });

test('a finished job says how many figures were drawn, then each one that was not', () => {
  assert.deepEqual(res.figureNotices(job({ figures: 3, imageFailures: [] })), ['Drew 3 figures.']);
  assert.deepEqual(res.figureNotices(job({ figures: 1 })), ['Drew 1 figure.']);
  assert.deepEqual(res.figureNotices(job({ figures: 0, imageFailures: ['One figure could not be drawn; its slide keeps its words.'] })),
    ['One figure could not be drawn; its slide keeps its words.']);
  assert.deepEqual(res.figureNotices(job({})), [], 'a job from before figures says nothing about them');
  assert.deepEqual(res.figureNotices(job(null)), []);
  assert.deepEqual(res.jobNotices(job({ searches: [], deckNotices: ['Slide 3 was cut'], figures: 2 })), ['Drew 2 figures.', 'Slide 3 was cut']);
});

test('My Resources: the switch is "Add figures", still sent as withImages', () => {
  const drawOn = read('src/components/DrawOn.tsx');
  assert.ok(drawOn.includes('["withImages", "Add figures", !!options?.imagesAvailable]'));
  assert.doesNotMatch(drawOn, /Add illustrations/);
  assert.match(read('src/lib/resources.ts'), /withImages: s\.withImages \? "true" : "false"/);
});

test('Create image is gone: no sheet, no + menu row, no request for a new picture, no image-model picker', () => {
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'src/components/CreateImageSheet.tsx')), false);
  const jobs = read('src/lib/imageJobs.ts');
  assert.doesNotMatch(jobs, /api\.post|requestImageJob|CREATE_IMAGE_MAX_RETRIES/);
  for (const f of ['src/components/chat/menus.ts', 'src/components/Composer.tsx', 'src/components/chat/ChatScreen.tsx', 'src/lib/models.ts', 'src/lib/stream.ts']) {
    assert.doesNotMatch(read(f), /createImage|onCreateImage|CreateImage|useImageModels|imageModel/, f);
  }
});

test('the Images screen is retired: no gallery, no drawer entry, no list fetched anywhere', () => {
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'src/components/chat/ImagesGallery.tsx')), false);
  assert.doesNotMatch(read('src/components/chat/ChatDrawer.tsx'), /onImages|drawer-images|accessibilityLabel="Images"/);
  assert.doesNotMatch(read('src/components/chat/ChatScreen.tsx'), /ImagesGallery|onImages|setImages/);
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(path.join(dir, d.name)) : /\.(ts|tsx)$/.test(d.name) ? [path.join(dir, d.name)] : []);
  for (const file of walk(path.join(__dirname, '..', 'src'))) {
    const text = fs.readFileSync(file, 'utf8');
    // Kept: one job (/image/jobs/:id), its download, and one picture (/generated-images/:id).
    assert.doesNotMatch(text, /image\/jobs\?limit|image\/jobs[`"']|fetchImageJobHistory|\/generated-images[`"'?]|my-resources\/image\/jobs/, path.relative(__dirname, file));
  }
});

test('a 410 from a retired route is said in the server\'s words, never a crash', async () => {
  const api = require('../src/lib/api.ts');
  const body = { success: false, error: 'The Images list is retired. Pictures made earlier stay in the chats they were made in.', code: 'IMAGES_RETIRED' };
  assert.equal(api.message(body, 410), body.error);
  api.configure('https://example.test', 'test-token', () => {});
  const prior = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 410, json: async () => body, text: async () => JSON.stringify(body) });
  try {
    await assert.rejects(api.api.get('/clinical-assistant/image/jobs'), (e) => e instanceof api.ApiError && e.status === 410 && e.message === body.error && e.code === 'IMAGES_RETIRED');
  } finally {
    globalThis.fetch = prior;
  }
});
