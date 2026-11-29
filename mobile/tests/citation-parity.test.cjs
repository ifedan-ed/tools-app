// Citation parity. Part 1 of the app-more-tools citation rewrite: the app no
// longer has its own idea of what counts as a citation (that hand-written
// copy is what let a line starting "[3]:" count as a citation in the app but
// not on the website, among other drifts) — mobile/src/lib/citations.ts
// installs the website's own public/js/assistant/citations.js (synced
// unchanged by mobile/scripts/sync-shared.js; tests/citations-sync.test.cjs
// pins the copy) on a real markdown-it instance and hands it to
// Markdown.tsx as that component's `markdownit` prop.
//
// This test renders the same answers through two genuinely different
// pipelines and asserts they agree:
//   - the website's real renderer: markdown-it + citations.js's own
//     renderAssistantMarkdown, producing the HTML the browser shows, with
//     chips read back off its data-source-number/data-display-number
//     attributes, in document order;
//   - the app's real token pipeline: lib/citations.ts's citeAwareParser (the
//     exact function Markdown.tsx uses) feeding tokensToAST, with chips read
//     off the assistant_cite AST nodes it produces, in document order.
// Both come from the same citationRule, so a divergence here means the two
// markdown-it instances were configured differently, not that the citation
// logic itself forked again.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

globalThis.markdownit = require('markdown-it');

const tokensToAST = require('@ronradtke/react-native-markdown-display/dist/lib/view/util/tokensToAST.js').default;
const app = require('../src/lib/citations.ts');

let webModule;
async function website() {
  if (!webModule) {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'assistant', 'citations.js'), 'utf8');
    webModule = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));
  }
  return webModule;
}

// Chips in the order the website's real HTML renders them, as [identity, display] pairs.
function webChips(renderAssistantMarkdown, text, sources) {
  const html = renderAssistantMarkdown(text, sources, {});
  return [...html.matchAll(/data-source-number="(\d+)"[^>]*data-display-number="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

// Chips in the order the app's real token pipeline renders them (the same
// walk Markdown.tsx's `rules.assistant_cite` and lib/markdownTable.ts's
// `cellRuns` both read `sourceMeta` off), as [identity, display] pairs.
function appChips(text, sources) {
  const ast = tokensToAST(app.citeAwareParser(sources).parse(text));
  const chips = [];
  (function walk(nodes) {
    (nodes || []).forEach((n) => {
      if (n.type === 'assistant_cite') chips.push([Number(n.sourceMeta.source), Number(n.sourceMeta.display)]);
      if (n.children && n.children.length) walk(n.children);
    });
  })(ast);
  return chips;
}

// A source's place in the ordered list, stripped to what identifies it.
const summarize = (sources) => sources.map((s) => ({ number: s.number, sourceNumber: s.sourceNumber ?? null, uncited: !!s.uncited, title: s.title }));

const EIGHT = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ number: n, title: 'S' + n }));
const FOUR = [1, 2, 3, 4].map((n) => ({ number: n, title: 'S' + n }));
const ONE = [{ number: 1, title: 'S1' }];

const FIXTURES = [
  // ── Ordinary citations: numbering, order, repetition ──────────────────
  { name: 'a single citation', text: 'Fever reduces with antipyretics [1].', sources: ONE },
  { name: 'out-of-order first citations (4 5 6, then 8)', text: 'Evidence shows improvement [4, 5, 6]. Additional detail [8].', sources: EIGHT },
  { name: 'a citation repeated later in the answer keeps its first display number', text: '[3] is discussed first. Later, [1] is raised again. Finally [3] once more.', sources: FOUR },
  { name: 'adjacent runs read in ascending order, including a mid-run comma list', text: 'First claim [1]. Second claim [2][1]. Third [3, 2].', sources: FOUR },
  { name: 'a reversed adjacent run ("[3][1]") sorts to read 1 then the new number', text: 'As above [1]. Also true [3][1].', sources: FOUR },
  { name: 'three single-bracket clusters back to back', text: 'Supported broadly [1][2][3].', sources: FOUR },
  { name: 'comma list with extra internal whitespace', text: 'Multiple sources agree [1,   3,4].', sources: FOUR },
  { name: 'a citation at the very start of the answer', text: '[2] This is the first sentence.', sources: FOUR },
  { name: 'a citation at the very end with no trailing punctuation', text: 'The dose is 10 mg/kg [2]', sources: FOUR },
  { name: 'an escaped citation, \\[3\\], is still recognised', text: 'Noted in guidance \\[3\\].', sources: FOUR },

  // ── Invalid / non-citation brackets ─────────────────────────────────────
  { name: 'an answer with no citations at all', text: 'This answer cites nothing and stands on its own.', sources: FOUR },
  { name: 'citations in the text but no sources were retrieved', text: 'Claim [1] and claim [2].', sources: [] },
  { name: 'a citation to a source number that was not retrieved', text: 'Supported by evidence [1]. Invented claim [9]. Also supported [2].', sources: FOUR },
  { name: 'zero is never a valid citation number', text: 'See reference [0] for background.', sources: FOUR },
  { name: 'a decimal is not a citation number', text: 'Dosed at [1.5] mg/kg.', sources: FOUR },
  { name: 'a bracketed word is never a citation', text: 'See the [Appendix] for the full table.', sources: FOUR },

  // ── "[n]:" reference-definition lines ───────────────────────────────────
  { name: 'a bare "[3]:" reference-definition line is never a citation', text: '[3]: Not a citation, a reference-style definition line.', sources: FOUR },
  {
    name: 'a "[3]:" definition line followed by a real citation elsewhere',
    text: '[3]: https://example.test/page "Reference"\n\nThe finding is well supported [3].',
    sources: FOUR,
  },
  { name: 'a "[1]:" line between two paragraphs that do cite normally', text: 'First [1].\n\n[1]: not a citation either\n\nSecond [2].', sources: FOUR },

  // ── [n] inside inline code, fences, HTML, link destinations ─────────────
  { name: '[n] inside inline code is never a citation', text: 'The literal text `[3]` is not a citation, but this is [3].', sources: FOUR },
  { name: '[n] inside a fenced code block is never a citation', text: 'Example:\n\n```\nconst note = "[3]";\n```\n\nReal citation [3] though.', sources: FOUR },
  { name: '[n] inside an HTML attribute is never a citation', text: 'See <span data-note="[3]">this</span> for details, confirmed [3].', sources: FOUR },
  { name: '[n] inside an HTML comment is never a citation', text: '<!-- internal note [3] -->\n\nVisible claim [3].', sources: FOUR },
  { name: '[n] inside a Markdown link\'s destination is never a citation', text: 'Read the [full guideline](https://example.test/page-3-ref-[3].html) for more, cited here [3].', sources: FOUR },
  { name: '[n] immediately followed by "(" parses as a real link, not a citation', text: 'See [3](https://example.test/three) for the source, and also [3] cited plainly.', sources: FOUR },

  // ── Adjacent runs and comma lists, stress cases ─────────────────────────
  { name: 'a long comma list', text: 'Broad consensus [1, 2, 3, 4].', sources: FOUR },
  { name: 'two separate comma-list clusters, not adjacent', text: 'Early findings [1, 2] were later confirmed [3, 4].', sources: FOUR },
  { name: 'an invalid bracket splits what would otherwise be one adjacent run', text: 'Claim one [1][Appendix][2] claim two.', sources: FOUR },

  // ── Headings, lists, blockquotes, tables ────────────────────────────────
  { name: 'a citation in a heading', text: '## Treatment overview [1]\n\nMore detail follows [2].', sources: FOUR },
  { name: 'citations inside a bulleted list', text: '- Point one [1]\n- Point two [2][1]\n- Point three, unsupported [Appendix]', sources: FOUR },
  { name: 'citations inside an ordered list', text: '1. First step [2]\n2. Second step [1]\n3. Third step, no citation', sources: FOUR },
  { name: 'a citation inside a blockquote', text: '> Guideline language, quoted directly [3].\n\nSummary [1].', sources: FOUR },
  { name: 'citations inside a table, across header and body', text: '- Point one [1]\n- Point two [2][1]\n\n| Step | Source |\n|---|---|\n| Fluids | [3] |\n| Review | [2] |\n', sources: FOUR },
  { name: 'a right-aligned table column with a citation', text: '| Drug | Dose |\n|---|---:|\n| Amoxicillin | 40 mg/kg/day [1] |\n', sources: FOUR },

  // ── Streaming: a half-written trailing cluster ──────────────────────────
  {
    name: 'streaming: a trailing cluster missing its last closing bracket, directly after complete ones, is repaired',
    text: 'Evidence shows improvement [1][4][2][3',
    sources: FOUR,
  },
  {
    name: 'streaming: a lone unclosed bracket NOT preceded by a complete cluster is left exactly as written',
    text: 'The answer is still being written, see reference [3',
    sources: FOUR,
  },
  {
    name: 'streaming: a dangling open bracket with no digits yet is left exactly as written',
    text: 'Supported by the evidence [1] and also by [',
    sources: FOUR,
  },
  {
    name: 'streaming: a half-written comma list mid-cluster is left exactly as written (no closing bracket yet)',
    text: 'Broad consensus among [1, 2, 3',
    sources: FOUR,
  },
];

test(`the app's token pipeline and the website's HTML renderer agree on every fixture (${FIXTURES.length} cases)`, async () => {
  assert.ok(FIXTURES.length >= 30, 'the fuzz set should cover at least 30 cases');
  const web = await website();
  for (const f of FIXTURES) {
    const web_ = webChips(web.renderAssistantMarkdown, f.text, f.sources);
    const app_ = appChips(f.text, f.sources);
    assert.deepEqual(app_, web_, `${f.name}: chip [identity, display] pairs, in render order`);

    const webOrdered = web.orderSourcesByCitation(f.text, f.sources);
    const appOrdered = app.orderSourcesByCitation(f.text, f.sources);
    assert.deepEqual(summarize(appOrdered.sources), summarize(webOrdered.sources), `${f.name}: source order`);
    assert.equal(appOrdered.text, f.text, `${f.name}: the stored answer text is never rewritten`);
  }
});

test('the old hand-written citation module is gone — citations.ts only wires in the website\'s own', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'citations.ts'), 'utf8');
  for (const name of ['validClusters', 'runsOf', 'sourceByNumber', 'citationChips', 'linkCitations', 'CITE_RE', 'displayFor']) {
    assert.equal(src.includes(name), false, `${name} was the hand-written reimplementation; it should not exist any more`);
  }
});
