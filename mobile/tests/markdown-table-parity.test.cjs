// Table rendering. the owner's final decision (2026-10-05, overriding the
// website's own unlimited-width table): scroll sideways like Open WebUI —
// one horizontal-scroll wrapper per table, natural column widths with a
// sensible minimum and maximum, a word never broken mid-word to stay under
// that maximum, column alignment respected, and a citation chip flowing
// inline at the end of the cell's text rather than landing on a line of its
// own. The app has no DOM to diff against, so this instead: (1) runs the
// *real* pipeline Markdown.tsx drives — lib/citations.ts's citeAwareParser
// (the website's own citations.js, installed on a real markdown-it instance)
// plus tokensToAST — on a table with a citation, to pin the exact AST shape
// lib/markdownTable.ts's walk assumes (a th/td's one child is its `inline`
// node; a citation inside it is one more sibling of the cell's own text, not
// a block of its own); and (2) exercises lib/markdownTable.ts's pure
// functions — cellRuns, cellPlainText, cellAlign, tableRows,
// estimateColumnWidths — against that real AST and against constructed
// fixtures for the width and alignment rules the owner asked for by name.
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const tokensToAST = require('@ronradtke/react-native-markdown-display/dist/lib/view/util/tokensToAST.js').default;
const { citeAwareParser } = require('../src/lib/citations.ts');
const { tableRows, cellRuns, cellPlainText, cellAlign, estimateColumnWidths, TABLE_COL_MIN, TABLE_COL_MAX } = require('../src/lib/markdownTable.ts');

// The website's own citations.js, run for real — same technique
// citation-parity.test.cjs uses — so the image cases below are checked
// against its actual renderAssistantMarkdown/safeImageUrl, not a
// restatement of what they're expected to do.
let webModule;
async function website() {
  if (!webModule) {
    globalThis.markdownit = require('markdown-it');
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'assistant', 'citations.js'), 'utf8');
    webModule = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));
  }
  return webModule;
}

/** The `table` AST node Markdown.tsx's own pipeline really produces for this
 * answer text: citeAwareParser(sources).parse(markdown), then tokensToAST —
 * the same two steps MarkdownView runs, just walked here instead of
 * rendered. */
function parseTable(markdown, sources) {
  const tokens = citeAwareParser(sources || []).parse(markdown);
  const ast = tokensToAST(tokens);
  const table = ast.find((n) => n.type === 'table');
  assert.ok(table, 'fixture markdown did not parse to a table');
  return table;
}

describe('the real AST a table-with-citations parses to', () => {
  const SOURCES = [{ number: 4, title: 'S4' }];
  const RAW = '| Drug | Dose | Notes |\n|---|---|---|\n' +
    '| Amoxicillin | 40 mg/kg/day divided twice daily for ten full days [4] | Take with food |\n';

  test('every th/td has exactly one child: its own `inline` node — never multiple siblings to stack', () => {
    const table = parseTable(RAW, SOURCES);
    const { header, body } = tableRows(table);
    [...header, ...body.flat()].forEach((cell) => {
      assert.equal(cell.children.length, 1, `${cell.type} should have one inline child, found ${cell.children.length}`);
      assert.equal(cell.children[0].type, 'inline');
    });
  });

  test('a citation inside cell text is a real assistant_cite sibling of the text in the same `inline` node, not a block of its own', () => {
    const table = parseTable(RAW, SOURCES);
    const { body } = tableRows(table);
    const inline = body[0][1].children[0];
    assert.deepEqual(inline.children.map((c) => c.type), ['text', 'assistant_cite']);
    assert.deepEqual(inline.children[1].sourceMeta, { source: 4, display: 1 });
  });

  test('cellRuns flattens that into one run of plain text and one cite run, in reading order', () => {
    const table = parseTable(RAW, SOURCES);
    const { body } = tableRows(table);
    const runs = cellRuns(body[0][1]);
    assert.deepEqual(runs, [
      { text: '40 mg/kg/day divided twice daily for ten full days ' },
      { text: '1', cite: { identity: '4', display: '1' } },
    ]);
  });

  test('cellPlainText reads the whole cell, chip included, for width estimation', () => {
    const table = parseTable(RAW, SOURCES);
    const { header, body } = tableRows(table);
    assert.deepEqual(header.map(cellPlainText), ['Drug', 'Dose', 'Notes']);
    assert.equal(cellPlainText(body[0][1]), '40 mg/kg/day divided twice daily for ten full days 1');
  });

  test('a run of adjacent citations ("[1, 2]") in a cell still reads as ordinary sibling cite runs', () => {
    const sources = [{ number: 1, title: 'A' }, { number: 2, title: 'B' }];
    const table = parseTable('| Finding | Evidence |\n|---|---|\n| Improved [1, 2] | strong |\n', sources);
    const { body } = tableRows(table);
    const runs = cellRuns(body[0][0]);
    assert.deepEqual(runs.map((r) => r.cite), [undefined, { identity: '1', display: '1' }, { identity: '2', display: '2' }]);
  });

  test('bold/italic/code inside a cell carry their mark through cellRuns, same as prose', () => {
    const table = parseTable('| A | B |\n|---|---|\n| **strong** and `code` | *italic* |\n', []);
    const { body } = tableRows(table);
    assert.deepEqual(cellRuns(body[0][0]), [{ text: 'strong', bold: true }, { text: ' and ' }, { text: 'code', code: true }]);
    assert.deepEqual(cellRuns(body[0][1]), [{ text: 'italic', italic: true }]);
  });

  test('an unknown citation number stays plain text in a cell too — the per-bracket rule, not a table-only exception', () => {
    const table = parseTable('| Claim | Evidence |\n|---|---|\n| Unsupported [9] | none |\n', SOURCES);
    const { body } = tableRows(table);
    assert.deepEqual(cellRuns(body[0][0]), [{ text: 'Unsupported [9]' }]);
  });
});

describe('cellAlign — markdown-it\'s own :---:/---: column markup', () => {
  const RAW = '| Left | Center | Right | Default |\n|:---|:---:|---:|---|\n| a | b | c | d |\n';

  test('each column reports the alignment its delimiter row gave it', () => {
    const table = parseTable(RAW, []);
    const { header, body } = tableRows(table);
    assert.deepEqual(header.map(cellAlign), ['left', 'center', 'right', 'left']);
    // Every cell in a column carries the same alignment, header or body —
    // markdown-it's table rule sets the style attribute on both.
    assert.deepEqual(body[0].map(cellAlign), ['left', 'center', 'right', 'left']);
  });

  test('a cell with no attributes at all (a hand-built fixture, not a real parse) defaults to left', () => {
    assert.equal(cellAlign({ type: 'td' }), 'left');
    assert.equal(cellAlign(undefined), 'left');
  });
});

describe('estimateColumnWidths — natural width, a floor, a ceiling to wrap within, and a word that must never break', () => {
  test('a short column never goes under the minimum, even with no content at all', () => {
    assert.deepEqual(estimateColumnWidths([['', ''], ['X', '']]), [TABLE_COL_MIN, TABLE_COL_MIN]);
  });

  test('a long cell with ordinary (space-separated) words caps its column at the maximum, since it can wrap at a space', () => {
    const [w] = estimateColumnWidths([[Array(80).fill('word').join(' ')]]);
    assert.equal(w, TABLE_COL_MAX);
  });

  test('a single unbreakable word longer than the maximum grows the column instead of wrapping mid-word', () => {
    const longWord = 'x'.repeat(500); // one word, no spaces to wrap at
    const [w] = estimateColumnWidths([[longWord]]);
    assert.ok(w > TABLE_COL_MAX, `expected the column to grow past the ${TABLE_COL_MAX}px cap to fit one unbreakable word, got ${w}`);
  });

  test('a cell mixing a long unbreakable token with ordinary prose still grows to fit that one word, not just the cell\'s average length', () => {
    // 60 chars of prose plus one 60-char unbroken token — natural length
    // alone would cap at TABLE_COL_MAX, but the token still needs room.
    const prose = 'See the full chemical name here: ';
    const token = 'a'.repeat(60);
    const [w] = estimateColumnWidths([[prose + token]], { max: 150 });
    assert.ok(w >= Math.ceil(60 * 6.6), `the column must fit the 60-char unbreakable token even under a 150px cap, got ${w}`);
  });

  test('a column\'s width tracks its own longest cell, independently of other columns', () => {
    const widths = estimateColumnWidths([
      ['Drug', 'A very long evidence note that should push this column wide and is many words long'],
      ['Amoxicillin', 'ok'],
    ]);
    assert.ok(widths[0] < widths[1], 'the short "Drug" column should stay narrower than the long notes column');
    assert.ok(widths[0] >= TABLE_COL_MIN && widths[0] <= TABLE_COL_MAX);
    assert.ok(widths[1] >= TABLE_COL_MIN && widths[1] <= TABLE_COL_MAX);
  });

  test('a header wider than every body cell still holds its column open', () => {
    const widths = estimateColumnWidths([['A reasonably long header'], ['x']]);
    assert.ok(widths[0] > TABLE_COL_MIN);
  });

  test('rows of uneven length only widen the columns they actually have', () => {
    const widths = estimateColumnWidths([['A', 'B', 'C'], ['x']]);
    assert.equal(widths.length, 3);
    assert.equal(widths[1], TABLE_COL_MIN);
    assert.equal(widths[2], TABLE_COL_MIN);
  });
});

describe('an image inside a table cell, matched to citations.js\'s own image renderer override', () => {
  const SOURCES = [{ number: 1, title: 'S1' }, { number: 2, title: 'S2' }];
  // The disallowed image's alt text contains a "[1]" that genuinely is a
  // valid citation (SOURCES has a source numbered 1) — the point of the
  // fixture is that it must never become a chip, because the website's
  // image override never looks inside it once safeImageUrl rejects the src.
  const RAW = '| Finding | Picture |\n|---|---|\n' +
    '| real cite [2] | ![alt [1] text](https://example.test/img.png) |\n';

  test('the website never turns the [1] in a disallowed image\'s alt text into a citation, but does link the real [2]', async () => {
    const web = await website();
    const html = web.renderAssistantMarkdown(RAW, SOURCES, {});
    assert.ok(html.includes('alt [1] text'), 'the disallowed image should fall back to its literal, unescaped alt text');
    assert.ok(!html.includes('<img'), 'a disallowed src should never reach an actual <img> tag');
    assert.equal((html.match(/data-source-number="1"/g) || []).length, 0, 'source 1 (inside the alt text) should never become a chip');
    assert.ok(html.includes('data-source-number="2"'), 'source 2 (the real citation, outside the image) should still link');
  });

  test('cellRuns agrees: the image cell is plain alt text with no cite run, the other cell still cites source 2', () => {
    const table = parseTable(RAW, SOURCES);
    const { body } = tableRows(table);
    const pictureCell = cellRuns(body[0][1]);
    assert.deepEqual(pictureCell, [{ text: 'alt [1] text' }], 'a disallowed image should read as its own raw alt text, no cite field, not a recursion into its parsed children');
    assert.deepEqual(cellRuns(body[0][0]), [{ text: 'real cite ' }, { text: '1', cite: { identity: '2', display: '1' } }]);
  });

  test('an allowed image (citations.js\'s own data:image allowlist) renders instead of falling back', async () => {
    const dataUri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
    const raw = `| Finding | Picture |\n|---|---|\n| normal | ![a chart](${dataUri}) |\n`;
    const web = await website();
    const html = web.renderAssistantMarkdown(raw, SOURCES, {});
    assert.ok(html.includes(`<img src="${dataUri}"`), 'an allowed src should render as a real <img>, matched against the website\'s own output');

    const table = parseTable(raw, SOURCES);
    const { body } = tableRows(table);
    assert.deepEqual(cellRuns(body[0][1]), [{ text: '', image: { uri: dataUri, alt: 'a chart' } }]);
  });
});
