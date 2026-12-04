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
    assert.equal(answerPlainText('Before ![rash](data:image/png;base64,AAAA) after'), 'Before after');
  });

  test('a picture left out leaves no space behind: none leading a paragraph or a line, none doubled, none before punctuation', () => {
    const pic = '![rash](data:image/png;base64,AAAA)';
    assert.equal(answerPlainText(`${pic} Look at the rash.`), 'Look at the rash.');
    assert.equal(answerPlainText(`First line\n${pic} second line`), 'First line\nsecond line');
    assert.equal(answerPlainText(`- ${pic} an item`), '- an item');
    assert.equal(answerPlainText(`A rash ${pic}.`), 'A rash.');
    // Code keeps its own spaces.
    assert.equal(answerPlainText(`${pic} \`  x\``), '  x');
  });

  test('two lists in a row keep a blank line between them, as on the screen', () => {
    assert.equal(answerPlainText('- one\n- two\n\n1. first\n2. second'), '- one\n- two\n\n1. first\n2. second');
    assert.equal(answerPlainText('- one\n- two\n\n* three'), '- one\n- two\n\n- three');
  });

  test('a loose list (items written with blank lines) keeps its blank lines; a tight one, nested lists too, does not', () => {
    assert.equal(answerPlainText('- one\n\n- two\n\n- three'), '- one\n\n- two\n\n- three');
    assert.equal(answerPlainText('1. one\n\n   more of one\n2. two'), '1. one\n\n   more of one\n\n2. two');
    assert.equal(answerPlainText('- one\n  - a\n  - b\n- two'), '- one\n  - a\n  - b\n- two');
    assert.equal(answerPlainText('Before\n\n- one\n- two\n\nAfter'), 'Before\n\n- one\n- two\n\nAfter');
  });

  test('a translation: numbered as the screen numbers it, the sources the translation dropped still listed', () => {
    const original = 'Give [2] then [1] and [3].';
    // The screen numbers by the answer as shown (Red Book 1, Nelson 2, Never cited 3), and the translation dropped [1] and [3].
    const out = answerPlainText('Donner [2].', SOURCES, { shown: original, original });
    assert.equal(out, `Donner [1].\n\n${SOURCES_HEADING}\n[1] Red Book\n[2] Nelson, page 12\n[3] Never cited`);
    // Nothing dropped: the cited ones only.
    assert.equal(answerPlainText('Donner [2] puis [1].', SOURCES, { shown: 'Give [2] then [1].', original: 'Give [2] then [1].' }),
      `Donner [1] puis [2].\n\n${SOURCES_HEADING}\n[1] Red Book\n[2] Nelson, page 12`);
  });

  test('sourceText names a book with its pages and a PubMed paper by its reference', () => {
    assert.equal(sourceText({ title: 'Nelson', page: 12 }), 'Nelson, page 12');
    assert.match(sourceText({ source_type: 'pubmed', title: 'A trial', authors: ['Smith J'], journal: 'Lancet', pmid: '123' }), /PMID: 123\.$/);
  });
});
