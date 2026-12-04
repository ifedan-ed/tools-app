// An answer's Copy gives its words (lib/answerPlain.ts; the owner, 2026-12-04:
// he "can't copy well" in the apps): no Markdown marks, citations as the
// numbers the chips show, the cited sources named at the end, pictures left
// out. Run on the app's own citation-aware parser, so these are the numbers
// the chat shows.
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const { answerPlainText, sourceText, SOURCES_HEADING } = require('../src/lib/answerPlain.ts');

const SOURCES = [{ number: 1, title: 'Nelson', page: 12 }, { number: 2, title: 'Red Book' }, { number: 3, title: 'Never cited' }];

describe('answerPlainText', () => {
  test('headings, paragraphs and emphasis as their words, a blank line between blocks', () => {
    assert.equal(answerPlainText('## Fever\n\nGive **paracetamol** and *fluids*.'), 'Fever\n\nGive paracetamol and fluids.');
  });

  test('citations as the chips number them (first cited is 1), the cited sources listed at the end', () => {
    const out = answerPlainText('Dose 15 mg/kg [2], watch [1][2].', SOURCES);
    assert.equal(out, `Dose 15 mg/kg [1], watch [1][2].\n\n${SOURCES_HEADING}\n[1] Red Book\n[2] Nelson, page 12`);
    assert.ok(!out.includes('Never cited'), 'an uncited source is not listed');
  });

  test('a bracket inside code is not a citation and keeps its words', () => {
    assert.equal(answerPlainText('Type `arr[1]` here.', SOURCES), 'Type arr[1] here.');
  });

  test('lists: bullets as "- ", numbers from the list\'s own start, nested items indented', () => {
    assert.equal(answerPlainText('- one\n- two\n  1. a\n  2. b'), '- one\n- two\n  1. a\n  2. b');
    assert.equal(answerPlainText('3. third\n4. fourth'), '3. third\n4. fourth');
  });

  test('a quote as "> ", a table as rows with " | " between cells', () => {
    assert.equal(answerPlainText('> careful'), '> careful');
    assert.equal(answerPlainText('| Drug | Dose |\n|---|---|\n| Amox | 45 mg/kg |'), 'Drug | Dose\nAmox | 45 mg/kg');
  });

  test('a link keeps its address after its words; a bare address is not doubled', () => {
    assert.equal(answerPlainText('See [the guide](https://example.org/g).'), 'See the guide (https://example.org/g).');
    assert.equal(answerPlainText('See <https://example.org/g>.'), 'See https://example.org/g.');
  });

  test('inline maths as readable text, code blocks as written, pictures left out', () => {
    assert.equal(answerPlainText('Area is $r^2$.'), 'Area is r².');
    assert.equal(answerPlainText('```\nx = [1]\n```'), 'x = [1]');
    assert.equal(answerPlainText('Before ![rash](data:image/png;base64,AAAA) after'), 'Before  after');
  });

  test('sourceText names a book with its pages and a PubMed paper by its reference', () => {
    assert.equal(sourceText({ title: 'Nelson', page: 12 }), 'Nelson, page 12');
    assert.match(sourceText({ source_type: 'pubmed', title: 'A trial', authors: ['Smith J'], journal: 'Lancet', pmid: '123' }), /PMID: 123\.$/);
  });
});
