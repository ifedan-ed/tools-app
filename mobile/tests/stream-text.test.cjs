// The answer as it streams in (lib/streamText.ts, components/chat/
// StreamingMarkdown.tsx): the website's own rules, synced unchanged, and the
// blocks the app draws from them.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const { liveBlocks, nextReveal, readyMarkdown } = require('../src/lib/streamText.ts');

test('src/shared/streamMarkdown.js and steadyReveal.js are the website\'s files, byte for byte', () => {
  for (const name of ['streamMarkdown.js', 'steadyReveal.js']) {
    const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', name), 'utf8');
    const web = fs.readFileSync(path.join(ROOT, 'public', 'js', 'assistant', name), 'utf8');
    assert.equal(app, web, `mobile/src/shared/${name} no longer matches public/js/assistant/${name} — run node mobile/scripts/sync-shared.js`);
  }
});

const ANSWER = '**Give nebulized epinephrine now.** Stridor at rest means moderate croup [1, 2].\n\n' +
  '| Drug | Dose |\n|---|---|\n| Racemic 2.25% | 0.05 mL/kg [2] |\n| L-epinephrine | 0.5 mL/kg |\n\n' +
  '- Observe 2–4 hours [1]\n\n- Discharge with no stridor at rest\n\n' +
  'Dexamethasone $0.6\\,mg/kg$, so for $w$ kg:\n\n$$\nd = 0.6 w\n$$\n\nAdmit after 2–3 doses [4].';

test('only finished markdown is drawn, at every step of the answer', () => {
  for (let i = 0; i <= ANSWER.length; i += 1) {
    const drawn = liveBlocks(ANSWER.slice(0, i)).join('\n\n');
    assert.equal((drawn.match(/\*\*/g) || []).length % 2, 0, `step ${i}: ** paired`);
    assert.equal((drawn.replace(/\$\$/g, '').match(/\$/g) || []).length % 2, 0, `step ${i}: $ paired`);
    assert.equal((drawn.match(/\$\$/g) || []).length % 2, 0, `step ${i}: $$ paired`);
    // A table only with its header, rule and a whole row.
    if (drawn.includes('| Drug |')) assert.match(drawn, /\| Drug \| Dose \|\n\|---\|---\|\n\| Racemic 2\.25% \| 0\.05 mL\/kg \[2\] \|/, `step ${i}`);
    assert.doesNotMatch(drawn, /\[\d[^\]]*$/, `step ${i}: no half citation`);
  }
});

test('a finished block never changes as the answer grows, so its drawing is kept', () => {
  let before = [];
  for (let i = 0; i <= ANSWER.length; i += 1) {
    const blocks = liveBlocks(ANSWER.slice(0, i));
    before.slice(0, -1).forEach((block, k) => assert.equal(blocks[k], block, `step ${i}: block ${k}`));
    before = blocks;
  }
  // The whole answer, block by block, is the answer.
  assert.equal(before.join('\n\n'), ANSWER);
  assert.equal(readyMarkdown(ANSWER, { maths: true }), ANSWER);
});

test('the reveal stops at the end of a word and catches up with a big buffer within about a second', () => {
  assert.equal(nextReveal('Croup is vir', 0, 0, 1000).shown, 'Croup is'.length);
  const big = 'Stridor at rest means moderate croup. '.repeat(80);
  let shown = 0, budget = 0, ms = 0;
  while (shown < big.length && ms < 5000) ({ shown, budget } = nextReveal(big, shown, budget, 16)), ms += 16;
  assert.ok(ms <= 1500, `caught up in ${ms} ms`);
});

test('the answer being written is drawn by StreamingMarkdown, not handed raw to Markdown', () => {
  const list = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'chat', 'MessageList.tsx'), 'utf8');
  assert.match(list, /<StreamingMarkdown text=\{live\.partial\} sources=\{live\.sources\} \/>/);
  assert.doesNotMatch(list, /<Markdown[^>]*>\{live\.partial\}<\/Markdown>/);
});

test('a block after a list is drawn in its own block from its first character', () => {
  // Waiting for its whole first line drew it inside the list's block, then
  // moved it into a block of its own, where it faded in a second time.
  assert.deepEqual(liveBlocks('1. Stridor\n2. Drooling\n\n> Nev'), ['1. Stridor\n2. Drooling', '> Nev']);
  assert.deepEqual(liveBlocks('- Viral\n\nAdmit'), ['- Viral', 'Admit']);
  // Still undecided: it may be the list's next item.
  assert.deepEqual(liveBlocks('1. Stridor\n\n2'), ['1. Stridor']);
});

test('text already drawn never moves from one block to another (it would fade in again)', () => {
  const text = 'Croup:\n\n1. Calm\n2. Score it **Westley** [1]\n3. Steroid\n\n> Never examine the throat.\n\n' +
    '- Viral\n\n  Usually parainfluenza.\n\n### Admit\n\nIf stridor at rest [2].\n\n    code\n\n    more\n\nDone.';
  const where = [];
  for (let i = 0; i <= text.length; i += 1) {
    let at = 0;
    liveBlocks(text.slice(0, i)).forEach((block, k) => {
      const start = text.indexOf(block, at);
      for (let c = 0; c < block.length; c += 1) {
        if (where[start + c] === undefined) where[start + c] = k;
        assert.equal(where[start + c], k, `step ${i}, character ${start + c}`);
      }
      at = start + block.length;
    });
  }
});
