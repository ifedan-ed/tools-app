// Citation numbers while an answer streams (components/chat/
// StreamingMarkdown.tsx). The answer is drawn a block at a time
// (lib/streamText's liveBlocks), each block parsed on its own; a block whose
// first citation was [2] counted from 1 and showed chip "1", then 2 once the
// answer was kept. Each block now numbers on from the blocks above it
// (lib/citations' citedBeforeEach), so at every step of the stream the chips
// drawn are the kept answer's chips, number for number, tables included.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

globalThis.markdownit = require('markdown-it');

const { citeAwareParser, citationOrder, citedBeforeEach } = require('../src/lib/citations.ts');
const { liveBlocks } = require('../src/lib/streamText.ts');

// Passage-numbered sources (no `passages`): the chip number is the order of
// first appearance, the case only whole-answer numbering gets right. [3] is
// cited first, so it shows 1 everywhere.
const SOURCES = [1, 2, 3, 4].map((number) => ({ number, title: `S${number}`, page: number }));

const ANSWER = 'Croup is viral [3]; epiglottitis is rare since Hib [1].\n\n' +
  '| Feature | Croup | Epiglottitis |\n|---|---|---|\n| Onset | Days [3] | Hours [2] |\n| Cough | Barking | Absent |\n\n' +
  '1. Keep the child calm.\n2. See the [guidance](https://example.org/croup) for severe croup [2].\n\n' +
  '> Never examine the throat `[4]` [4][1].\n\n' +
  'Admit after 2–3 doses [2, 4].';

/** The chips, in document order, as [source, shown], from the tokens the
 * app draws: inline chips and table cells alike (both read meta.display). */
function chips(tokens) {
  const out = [];
  const walk = (list) => list.forEach((t) => {
    if (t.type === 'assistant_cite') out.push([t.meta.source, t.meta.display]);
    if (t.children) walk(t.children);
  });
  walk(tokens);
  return out;
}

const kept = chips(citeAwareParser(SOURCES).parse(ANSWER));

test('the kept answer numbers by first appearance (the fixture is meaningful)', () => {
  assert.deepEqual(kept, [[3, 1], [1, 2], [3, 1], [2, 3], [2, 3], [1, 2], [4, 4], [2, 3], [4, 4]]);
});

test('at every step of the stream, the chips drawn are the kept answer\'s, number for number', () => {
  const cache = new Map();
  const keptNumber = new Map(kept);
  let seen = 0;
  for (let i = 0; i <= ANSWER.length; i += 1) {
    const blocks = liveBlocks(ANSWER.slice(0, i));
    const before = citedBeforeEach(blocks, SOURCES, cache);
    const live = blocks.flatMap((block, k) => chips(citeAwareParser(SOURCES, before[k]).parse(block)));
    // Every chip drawn shows its source's kept number. (Compared by source,
    // not by place: adjacent chips are sorted by number, so "[4][1]" reads
    // "2 4" kept, and while its "[1" is still arriving 4 stands alone.)
    live.forEach(([source, shown]) => assert.equal(shown, keptNumber.get(source), `step ${i}: chip for [${source}]`));
    seen = Math.max(seen, live.length);
  }
  assert.equal(seen, kept.length, 'the whole answer was drawn');
});

test('without the blocks above it, a later block counts from 1 (the regression this fixes)', () => {
  assert.deepEqual(chips(citeAwareParser(SOURCES).parse('See the guidance [2].')), [[2, 1]]);
  assert.deepEqual(chips(citeAwareParser(SOURCES, [3, 1]).parse('See the guidance [2].')), [[2, 3]]);
});

test('citationOrder reads only real citations, after the ones given, and leaves the given list alone', () => {
  const given = [3];
  assert.deepEqual(citationOrder('Code `[4]` and a [link](https://x.org/[2]) and [1][3].', SOURCES, given), [3, 1]);
  assert.deepEqual(given, [3]);
});

test('each finished block is read once; the growing last block is not read at all', () => {
  const cache = new Map();
  const blocks = ['A [3].', 'B [1].', 'C [2'];
  assert.deepEqual(citedBeforeEach(blocks, SOURCES, cache), [[], [3], [3, 1]]);
  assert.equal(cache.size, 2);
  const again = citedBeforeEach([...blocks.slice(0, 2), 'C [2].', ''], SOURCES, cache);
  assert.deepEqual(again, [[], [3], [3, 1], [3, 1, 2]]);
  assert.equal(cache.size, 3);
});
