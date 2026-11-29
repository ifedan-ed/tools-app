// One number per source: answers arrive numbered by the server (a book, a
// document or a paper once, in order of first citation), with sources that
// carry the passages they group. The website's citations.js and
// sourceLabels.js (synced into src/shared) must show the server's numbers
// as written: in a block rendered on its own while the answer streams, in
// the ordered list, in the chip's label and in the meta line.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

globalThis.markdownit = require('markdown-it');

const web = (file) => import('data:text/javascript;charset=utf-8,' +
  encodeURIComponent(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'assistant', file), 'utf8')));

// As the server sends them for "… [1] … [2]": the tumours overview, then
// Holcomb at two pages, then an uncited book.
const SOURCES = [
  { number: 1, title: 'Pediatric Solid Tumors of Infancy - An Overview', page: 6, page_list: [6], passages: [{ number: 8, page: 6 }, { number: 10, page: 6 }] },
  { number: 2, title: "Holcomb and Ashcraft's Pediatric Surgery", page: '1042, 1045', page_list: [1042, 1045], passages: [{ number: 6, page: 1042 }, { number: 1, page: 1045 }] },
  { number: 3, title: 'Nelson', page: 2741, page_list: [2741], passages: [{ number: 2, page: 2741 }], uncited: true },
];

const chips = (html) => [...html.matchAll(/data-source-number="(\d+)"[^>]*data-display-number="(\d+)"[^>]*title="([^"]*)"/g)]
  .map((m) => [Number(m[1]), Number(m[2]), m[3]]);

test('a later block streamed on its own shows the server\'s number, not its own first-appearance count', async () => {
  const { renderAssistantMarkdown } = await web('citations.js');
  // The second paragraph as the stream renders it: alone.
  const got = chips(renderAssistantMarkdown('Most present before 2 years [2].', SOURCES, {}));
  assert.deepEqual(got, [[2, 2, "Source 2: Holcomb and Ashcraft's Pediatric Surgery, pages 1042, 1045"]]);
});

test('older passage-numbered sources are still numbered by first appearance', async () => {
  const { renderAssistantMarkdown } = await web('citations.js');
  const got = chips(renderAssistantMarkdown('Claim [2].', [{ number: 1, title: 'A' }, { number: 2, title: 'B', page: 3 }], {}));
  assert.deepEqual(got, [[2, 1, 'Source 1: B, page 3']]);
});

test('the server\'s list is kept as sent: already in citation order, the uncited marked', async () => {
  const { orderSourcesByCitation } = await web('citations.js');
  const out = orderSourcesByCitation('A [2]. B [1].', SOURCES, { markdownIt: globalThis.markdownit() });
  assert.equal(out.sources, SOURCES);
});

test('the meta line and the printed reference say "Pages 1042, 1045"', async () => {
  const { sourceMeta, pagesText } = await web('sourceLabels.js');
  assert.deepEqual(sourceMeta(SOURCES[1], false), ['Pages 1042, 1045']);
  assert.deepEqual(sourceMeta(SOURCES[0], false), ['Page 6']);
  assert.deepEqual(sourceMeta(SOURCES[2], false), ['Page 2741', 'Not cited']);
  assert.equal(pagesText({ page: 12 }), 'page 12');
  assert.equal(pagesText({ title: 'No page' }), '');
});
