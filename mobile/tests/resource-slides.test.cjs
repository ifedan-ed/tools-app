// Modify on the phone picks a slide from the deck's own list (GET
// /my-resources/{id}/edits "slides"), never from the drawn pages: the labels,
// the slide "Slide" opens on, and when Fix it is offered (src/lib/resources.ts).
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The module's native neighbours, stubbed as the other library tests do.
const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('react-native', { Platform: { OS: 'ios' }, Share: { share: async () => {} } });
stub('expo', { requireOptionalNativeModule: () => null });
stub('expo-file-system', { File: class {}, Directory: class {}, Paths: {} });
stub('expo-sharing', { isAvailableAsync: async () => true, shareAsync: async () => {} });
const { slideLabel, slideNumber, firstSlide, fixable, modifyResource, fixSlide, TITLE_SLIDE } = require('../src/lib/resources.ts');
const { api } = require('../src/lib/api.ts');

const EDITS = {
  slides: [{ slide: -1, heading: 'Croup in children' }, { slide: 0, heading: 'Definition' }, { slide: 1, heading: '' }],
  changed: [1], flags: [{ slide: -1, kind: 'overflow', says: 'Text runs past its box' }],
};

test('each slide is its number in the drawn deck and its heading; the title slide is first', () => {
  assert.equal(TITLE_SLIDE, -1);
  assert.equal(slideLabel(EDITS, -1), '1 · Croup in children');
  assert.equal(slideLabel(EDITS, 0), '2 · Definition');
  assert.equal(slideLabel(EDITS, 1), '3', 'a slide with no heading is its number');
  assert.equal(slideLabel({ slides: [{ slide: -1, heading: '' }] }, -1), '1 · Title');
  assert.equal(slideNumber(EDITS, 7), null);
  assert.equal(slideLabel(EDITS, 7), '');
});

test('"Slide" opens on the page shown when the preview says which, else the first after the title slide', () => {
  assert.equal(firstSlide(EDITS, 1), 1);
  assert.equal(firstSlide(EDITS, null), 0);
  assert.equal(firstSlide(EDITS, 9), 0, 'a page the list does not have is ignored');
  assert.equal(firstSlide({ slides: [{ slide: 0, heading: 'A' }] }, null), 0);
  assert.equal(firstSlide({ slides: [] }, null), null);
});

test('Fix it is offered for what shortening or moving words cures, not an empty box', () => {
  assert.equal(fixable([{ slide: 0, kind: 'overflow', says: '' }]), true);
  assert.equal(fixable([{ slide: 0, kind: 'placeholder', says: '' }]), false);
  assert.equal(fixable([{ slide: 0, kind: 'placeholder', says: '' }, { slide: 0, kind: 'small-text', says: '' }]), true);
});

test('a slide change sends its slide (the title slide as -1), the whole deck none; Fix it sends fix', async () => {
  const sent = [];
  api.post = async (path, body) => { sent.push({ path, body }); return { job: { id: 1 } }; };
  const sources = { useCorpus: true, withPubmed: false, withWebSearch: false, withImages: false };
  await modifyResource(4, ' shorter ', sources, '', TITLE_SLIDE);
  await modifyResource(4, 'shorter', sources);
  await fixSlide(4, 2);
  assert.deepEqual(sent[0], { path: '/my-resources/4/refine', body: { instructions: 'shorter', model: '', useCorpus: 'true', withPubmed: 'false', withWebSearch: 'false', withImages: 'false', slide: -1 } });
  assert.equal('slide' in sent[1].body, false);
  assert.deepEqual(sent[2], { path: '/my-resources/4/refine', body: { fix: 2, model: '' } });
});
