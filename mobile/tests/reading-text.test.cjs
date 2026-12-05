// Selectable reading text (the owner, 2026-12-04: he "can't copy well" in the
// apps). components/ReadingText.tsx draws a selectable paragraph with the
// app's own native text view on the phones (modules/rich-text) and as React
// Native's Text in the browser build; these pin
// (1) where each piece draws (lib/readingText.ts's readingRole), (2) which
// answer paragraphs stay plain Text because a picture or a drawn formula sits
// in their line (holdsView, run on the AST the markdown library really
// builds, through the app's own citation-aware parser), and (3) that each
// reading screen draws its reading text selectable and leaves its labels
// alone.
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const parser = require('@ronradtke/react-native-markdown-display/dist/lib/view/parser.js').default;
const { citeAwareParser } = require('../src/lib/citations.ts');
const ts = require('typescript');
const { readingRole, holdsView, blockStyle, inheritedTextStyle, inHeading, flatStyle, splitStyle } = require('../src/lib/readingText.ts');

const SRC = path.join(__dirname, '..', 'src');
const read = (file) => fs.readFileSync(path.join(SRC, file), 'utf8');

describe('readingRole: where a piece of reading text draws', () => {
  test('on the phones a selectable piece is a block (the native text view)', () => {
    assert.equal(readingRole('ios', true), 'block');
    assert.equal(readingRole('android', true), 'block');
  });
  test('an unselectable piece, and everything in the browser build, is ordinary Text', () => {
    for (const os of ['ios', 'android']) {
      assert.equal(readingRole(os, undefined), 'plain');
      assert.equal(readingRole(os, false), 'plain');
    }
    assert.equal(readingRole('web', true), 'plain');
  });
});

describe('splitStyle: the words of a block, and its box', () => {
  test('text keys to the paragraph, layout keys to the box, nothing for the box when there is none', () => {
    assert.deepEqual(splitStyle({ fontSize: 15, color: 'red', marginTop: 4, flex: 1 }), { text: { fontSize: 15, color: 'red' }, box: { marginTop: 4, flex: 1 } });
    assert.deepEqual(splitStyle({ fontSize: 15 }), { text: { fontSize: 15 }, box: undefined });
  });
});

describe('every run\'s size and colour (the native run\'s own default size is 0)', () => {
  test('blockStyle fills in a size and a colour where the caller gave none, and keeps what it gave', () => {
    assert.deepEqual(blockStyle(undefined), { fontSize: 14, color: '#000' });
    assert.deepEqual(blockStyle([{ fontSize: 15, lineHeight: 21 }, false, [{ color: 'red' }]]), { fontSize: 15, lineHeight: 21, color: 'red' });
    assert.deepEqual(blockStyle({ marginTop: 4 }, { fontSize: 14, color: '#111' }), { marginTop: 4, fontSize: 14, color: '#111' });
  });
  test('inheritedTextStyle: the text props of every block around a paragraph, the nearest winning, layout left out', () => {
    const styles = {
      body: { color: '#222', fontSize: 16, lineHeight: 26 },
      heading2: [{ fontSize: 18, lineHeight: 24, marginTop: 16 }, { fontWeight: '600' }],
      blockquote: { paddingLeft: 12 },
    };
    // Nearest first, as the library hands a rule its parents.
    assert.deepEqual(inheritedTextStyle([{ type: 'heading2' }, { type: 'body' }], styles), { color: '#222', fontSize: 18, lineHeight: 24, fontWeight: '600' });
    assert.deepEqual(inheritedTextStyle([{ type: 'paragraph' }, { type: 'blockquote' }, { type: 'body' }], styles), { color: '#222', fontSize: 16, lineHeight: 26 });
    assert.deepEqual(flatStyle(null), {});
  });
  test('inHeading: a paragraph is in a heading when heading1 to heading6 is among its parents', () => {
    assert.equal(inHeading([{ type: 'heading2' }, { type: 'body' }]), true);
    assert.equal(inHeading([{ type: 'heading6' }]), true);
    assert.equal(inHeading([{ type: 'paragraph' }, { type: 'blockquote' }, { type: 'body' }]), false);
    assert.equal(inHeading([{}]), false);
  });
});

describe('holdsView: a paragraph with a picture or a drawn formula in its line stays plain Text', () => {
  // The AST the library builds (its own parser: textgroup nodes and all) with the app's parser.
  const groups = (markdown) => {
    const out = [];
    const walk = (nodes) => nodes.forEach((n) => { if (n.type === 'textgroup') out.push(n); walk(n.children || []); });
    walk(parser(markdown, (x) => x, citeAwareParser([{ number: 1, title: 'Nelson' }])));
    return out;
  };

  test('words, bold, links and citations are selectable', () => {
    const all = groups('Give **paracetamol** [1], see [the guide](https://example.org).\n\n## A heading\n\n- an item');
    assert.equal(all.length, 3);
    assert.ok(all.every((g) => !holdsView(g)));
  });
  test('a picture, also inside a link, is lifted out of the words: they stay selectable, it stays tappable', () => {
    for (const md of ['Look: ![a rash](data:image/png;base64,AAAA) here', '[![a rash](data:image/png;base64,AAAA)](https://example.org) and text']) {
      const all = groups(md);
      assert.ok(all.length > 0);
      assert.ok(all.every((g) => !holdsView(g) && !JSON.stringify(g).includes('"image"')), md);
    }
  });
  test('display maths written inside a paragraph keeps it plain; inline maths does not', () => {
    assert.ok(holdsView(groups('The rate is \\[ \\frac{a}{b} \\] per hour')[0]));
    assert.equal(holdsView(groups('The rate is $x^2$ per hour')[0]), false);
  });
});

describe('the reading screens draw their reading text selectable', () => {
  // file → the reading text that must be selectable; and what must stay plain (labels, titles).
  const SCREENS = {
    'components/calc.tsx': { selectable: ['st.verdictText', 'st.verdictSub', 'st.v, strong', 'st.sub', 'st.source'], plain: ['st.label', 'st.k', 'st.choiceText', 'st.panelTitle'] },
    'app/(app)/tools/exam.tsx': { selectable: ['st.overview', 'st.method', 'st.normal', 'st.pearlText', 'st.scaleText'], plain: ['st.title', 'st.stepLabel', 'st.grade'] },
    'app/(app)/tools/milestones.tsx': { selectable: ['st.item'], plain: ['st.title', 'st.age'] },
    // st.min sits in the card's header, a button: plain (a long press there would open or close the card).
    'app/(app)/tools/catchup.tsx': { selectable: ['st.note', 'st.bullet'], plain: ['st.name', 'st.doseTitle', 'st.min'] },
    'app/(app)/tools/vaccines.tsx': { selectable: ['st.notes'], plain: ['st.name', 'st.h2'] },
    'app/(app)/tools/vitals.tsx': { selectable: ['st.note'], plain: ['st.title', 'st.k'] },
    'app/(app)/tools/calc/resus.tsx': { selectable: ['st.dose', 'st.ind'], plain: ['st.name, { color }'] },
    'app/(app)/tools/calc/asthma.tsx': { selectable: ['st.tileTitle', 'st.actionTitle', 'st.cite'], plain: ['st.qText', 'st.h2'] },
    // st.excerpt is selectable once whole (selectable={!cut}; tests/reading-text-render.test.cjs draws it).
    'components/SourcesSheet.tsx': { selectable: ['st.paper'], plain: ['st.h1', 'st.meta'] },
    'components/scribe/NoteCard.tsx': { selectable: ['st.point', 'st.why', 'st.checksItem'], plain: ['sc.title', 'st.checksTitle'] },
  };
  for (const [file, { selectable, plain }] of Object.entries(SCREENS)) {
    test(file, () => {
      const src = read(file);
      for (const style of selectable) {
        assert.match(src, new RegExp(`<ReadingText (key=\\{[^>]*?\\} )?selectable style=\\{\\[?${style.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), `${style} should be selectable`);
      }
      for (const style of plain) {
        assert.ok(!new RegExp(`<ReadingText[^>]*style=\\{\\[?${style.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(src), `${style} is a label and should stay plain Text`);
      }
    });
  }

  test('an answer\'s paragraphs: every run drawn with ReadingText, each group of runs a selectable block', () => {
    const md = read('components/Markdown.tsx');
    assert.ok(md.includes('textcomponent={ReadingText}'));
    assert.ok(md.includes('<ReadingText key={node.key} style={style} selectable accessibilityRole={role}>{children}</ReadingText>'));
    // The block carries the text style its words inherit, so no run is left with no size (tests/reading-text-render.test.cjs).
    assert.ok(md.includes('const style = [inheritedTextStyle(parent, st), st.textgroup];'));
    // A citation inside a block is a run of words, never a view among the text view's runs.
    assert.ok(md.includes('return inBlock ? citeRun(node.key, display, () => onCite?.(identity))'));
  });
});

// A long press that selects also fires the onPress of anything around it when
// the finger lifts (React Native's Pressability, with no onLongPress to take
// it), so selectable text must never sit inside something tapped. The render
// test checks the screens it draws; this checks every file, following
// components across files: any component that draws selectable text (or
// draws one that does) must not be used inside an element with onPress or
// onLongPress.
describe('no selectable text inside something tapped, in any file', () => {
  const files = [];
  (function walk(dir) {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.tsx')) files.push(p);
    }
  })(SRC);
  const parsed = files.map((f) => ({ f, sf: ts.createSourceFile(f, fs.readFileSync(f, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX) }));
  const isJsx = (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n);
  const opening = (n) => (ts.isJsxElement(n) ? n.openingElement : n);
  const tag = (n) => opening(n).tagName.getText();
  // A prop that is set, and not set to {false}.
  const has = (n, name) => opening(n).attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText() === name && a.initializer?.getText() !== '{false}');

  // Each component (a capitalised function or const) → the tags it draws, and whether it draws selectable text itself.
  const components = new Map();
  for (const { sf } of parsed) {
    const visit = (n, owner) => {
      if ((ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n)) && n.name && /^[A-Z]/.test(n.name.getText())) owner = n.name.getText();
      if (owner && isJsx(n)) {
        if (!components.has(owner)) components.set(owner, { tags: new Set(), selectable: false });
        components.get(owner).tags.add(tag(n));
        if (has(n, 'selectable')) components.get(owner).selectable = true;
      }
      ts.forEachChild(n, (c) => visit(c, owner));
    };
    visit(sf, null);
  }
  // ReadingText itself only passes `selectable` on; its callers decide.
  const drawsSelectable = new Set([...components].filter(([name, c]) => c.selectable && name !== 'ReadingText').map(([name]) => name));
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, c] of components) {
      if (!drawsSelectable.has(name) && [...c.tags].some((t) => drawsSelectable.has(t))) { drawsSelectable.add(name); grew = true; }
    }
  }

  test('the walk finds the components that draw selectable text', () => {
    for (const name of ['Markdown', 'Verdict', 'Paper', 'NoteCard']) assert.ok(drawsSelectable.has(name), name);
  });

  test('none is used inside an element with onPress or onLongPress', () => {
    const found = [];
    for (const { f, sf } of parsed) {
      const visit = (n, around) => {
        if (isJsx(n)) {
          if (has(n, 'selectable') || drawsSelectable.has(tag(n))) {
            const tapped = around.find((a) => has(a, 'onPress') || has(a, 'onLongPress'));
            if (tapped) found.push(`${path.relative(SRC, f)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} <${tag(n)}> inside <${tag(tapped)}>`);
          }
          around = [...around, n];
        }
        ts.forEachChild(n, (c) => visit(c, around));
      };
      visit(sf, []);
    }
    assert.deepEqual(found, []);
  });
});
