// Copy, Edit and Regenerate on the Assistant chat screen, matched to the
// website's own (public/js/clinicalAssistant.js). None of the three are
// exported functions there — msgCopy/msgEdit are inline branches of
// onAssistantDocumentClick (1365-1377, 3098-3100) and regenerateMessage is a
// standalone but non-exported function (2672-2700) — so, as
// takehome-translate-parity.test.cjs already does for this file's other
// inline behaviour, each is pinned by a source-text check on the website
// before the app's own (real, exported) equivalent is run on the same input.
/* global __dirname */
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const WEBSITE = read('public/js/clinicalAssistant.js');
// The chat is the Assistant tab's ChatScreen; its rows are drawn by MessageList.
const CHAT_SCREEN = read(path.join('mobile', 'src', 'components', 'chat', 'ChatScreen.tsx')) + '\n' +
  read(path.join('mobile', 'src', 'components', 'chat', 'MessageList.tsx'));

const { regenerateTarget, editText, citationNumbersIn, lostCitations } = require('../src/lib/chatActions.ts');

/**
 * Extracts a top-level `function name(...) { ... }` declaration from `src` by
 * brace-counting from its first open brace, and evals it. citationNumbersIn
 * is a standalone, non-exported function in clinicalAssistant.js (no closure
 * over any other inline state), so this runs the website's real code instead
 * of restating what it does — the same bar citation-parity.test.cjs holds
 * public/js/assistant/citations.js to, applied here to a function that
 * cannot be `import()`-ed because the module it lives in never exports it.
 */
function extractFunction(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start !== -1, `function ${name} was not found in the website source; recheck this test`);
  const bodyStart = src.indexOf('{', start);
  let depth = 0, i = bodyStart;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) break;
  }
  return new Function(`return ${src.slice(start, i + 1)};`)();
}
const webCitationNumbersIn = extractFunction(WEBSITE, 'citationNumbersIn');

describe('Copy — a question as typed, an answer as its words', () => {
  test('the website still copies the raw answer (the app departs from it on purpose)', () => {
    // the owner, 2026-12-04: the raw Markdown pasted badly ("can't copy well"),
    // so an answer's Copy now gives its words (lib/answerPlain.ts, tested in
    // answer-plain.test.cjs). This pins what the website does, so a change
    // there is noticed.
    assert.ok(WEBSITE.includes("bubble.assistantRawContent = String(content || '');"), 'the website stopped storing the raw content unmodified; recheck this test');
    assert.ok(
      WEBSITE.includes("copyQuietly(msgBubble && msgBubble.assistantRawContent !== undefined ? msgBubble.assistantRawContent : '', msgCopy, isAnswer ? 'Answer copied' : 'Question copied');"),
      'the website\'s message-copy handler moved; recheck this test',
    );
  });

  test('a question copies as typed; an answer copies its words as shown, translation included', () => {
    // withoutCitations is gone from lib/format.ts for good: citations stay, as the chips' numbers.
    const FORMAT = read(path.join('mobile', 'src', 'lib', 'format.ts'));
    assert.equal(FORMAT.includes('withoutCitations'), false, 'withoutCitations should stay removed from format.ts');
    const copyFn = CHAT_SCREEN.slice(CHAT_SCREEN.indexOf('const copy = async (m: ChatMessage)'), CHAT_SCREEN.indexOf('const edit = ('));
    assert.ok(copyFn.includes('Clipboard.setStringAsync(m.content)'), 'a question is copied as typed');
    assert.ok(copyFn.includes('const answer = messagePresentation(m).answer;'), 'an answer is copied as shown');
    assert.ok(copyFn.includes(': answerPlainText(answer, m.sources)'), 'an answer is copied as its words, as shown');
    // A translation: numbered by the answer as shown, the citations it dropped (from the translated text, m.content) still listed, as MessageList's Answer draws it.
    assert.ok(copyFn.includes('answerPlainText(translation.text, m.sources, { shown: answer, original: m.content })'), 'a translation is copied with its sources');
    const ANSWER_ROW = read(path.join('mobile', 'src', 'components', 'chat', 'MessageList.tsx'));
    assert.ok(ANSWER_ROW.includes('const ordered = orderSourcesByCitation(shown.answer, m.sources || []).sources;') && ANSWER_ROW.includes('lostCitations(m.content, translated.text)'),
      'the screen numbers and lists a translation\'s sources differently now; recheck the copy');
  });

  test('every row gets Copy, user and assistant alike — appendMessageNode builds data-assistant-msg-copy for both roles', () => {
    assert.ok(
      WEBSITE.includes("var html = '<button type=\"button\" data-assistant-msg-copy title=\"Copy\" aria-label=\"Copy ' + who + '\"><i class=\"fa-regular fa-copy\" aria-hidden=\"true\"></i></button>';"),
      'messageActions\' unconditional Copy button moved; recheck this test',
    );
    // A question's Copy is its long-press menu and its VoiceOver action; an answer's is its action row.
    const question = CHAT_SCREEN.slice(CHAT_SCREEN.indexOf('export const Question = memo('), CHAT_SCREEN.indexOf('// ── A picture an answer drew'));
    assert.ok(question.includes('if (name === "copy") on.copy(m);'), 'the question\'s Copy accessibility action copies it');
    assert.ok(CHAT_SCREEN.includes('onPress={() => { setQuestionMenu(null); copy(questionAt); }}'), 'the question\'s long-press menu has Copy');
    const answer = CHAT_SCREEN.slice(CHAT_SCREEN.indexOf('export const Answer = memo('), CHAT_SCREEN.indexOf('/** The answer being written'));
    assert.ok(answer.includes('onCopy={() => on.copy(m)}'), 'the answer\'s action row has Copy');
  });
});

describe('Edit — any user turn\'s raw text, trimmed, back into the composer', () => {
  test('the website loads the bubble\'s raw content, trimmed, with no citation stripping', () => {
    assert.ok(
      WEBSITE.includes("var editText = String(editBubble.assistantRawContent !== undefined ? editBubble.assistantRawContent : editBubble.textContent).trim();"),
      'the website\'s edit handler moved; recheck it still loads the raw content, trimmed',
    );
    // The website's box stays editable while an answer is written, so Edit
    // puts the question ahead of a draft there rather than replacing it.
    assert.ok(WEBSITE.includes('input.value = restoredDraft(editText, input.value);'), 'the website\'s Edit keeps a draft typed in the box');
  });

  test('editText does the same: trims, keeps citation markers, for any message (not just the latest)', () => {
    assert.equal(editText({ role: 'user', content: '  What dose of amoxicillin for otitis media [3]?  ' }), 'What dose of amoxicillin for otitis media [3]?');
    assert.equal(editText({ role: 'user', content: 'No citations here' }), 'No citations here');
  });
});

describe('Regenerate — only the latest answer; drops it and its question; replays the question', () => {
  test('the website\'s own guards and truncation', () => {
    assert.ok(WEBSITE.includes('if (index !== lastAssistantIndex) {'), 'the website\'s latest-only guard moved');
    // Dropped in place (the same array, so a save in flight still knows its
    // chat): the answer AND its question; the question is replayed as the new message.
    assert.ok(WEBSITE.includes('messages.splice(index - 1);'), 'the website\'s regenerate truncation moved');
  });

  test('the app\'s regenerate button is guarded the same way before calling regenerateTarget', () => {
    const fn = CHAT_SCREEN.slice(CHAT_SCREEN.indexOf('const regenerate = (index: number)'), CHAT_SCREEN.indexOf('// Patient take home'));
    assert.ok(fn.includes('index !== lastAssistant'), 'regenerate() should refuse any answer that is not the latest, like the website');
    assert.ok(fn.includes('regenerateTarget('));
  });

  const history = [
    { role: 'user', content: 'What is croup?' },
    { role: 'assistant', content: 'Croup is a viral upper airway infection.' },
    { role: 'user', content: 'What dose of dexamethasone [1]?' },
    { role: 'assistant', content: '0.6 mg/kg once [1].' },
  ];

  test('regenerating the latest answer drops it and its question, and replays exactly that question', () => {
    const target = regenerateTarget(history, 3);
    assert.ok(target);
    assert.deepEqual(target.before, history.slice(0, 2));
    assert.equal(target.question.content, 'What dose of dexamethasone [1]?');
    // The resent history is the same shape the website recomputes from its
    // own truncated `messages` — role/content pairs, nothing from the
    // dropped turn.
    assert.deepEqual(target.before.map((m) => ({ role: m.role, content: m.content })), [
      { role: 'user', content: 'What is croup?' },
      { role: 'assistant', content: 'Croup is a viral upper airway infection.' },
    ]);
  });

  test('refuses an answer with no question before it (the website\'s second guard)', () => {
    assert.equal(regenerateTarget([{ role: 'assistant', content: 'Unprompted' }], 0), null);
  });

  test('refuses when the index before it is not a user turn', () => {
    assert.equal(regenerateTarget([{ role: 'assistant', content: 'A' }, { role: 'assistant', content: 'B' }], 1), null);
  });

  test('the website\'s regenerate never resends the original question\'s attachments — a replayed question carries none', () => {
    assert.ok(
      WEBSITE.includes('if (request.attachments.length) payload.images = assistantAttachmentPayload(request.attachments);'),
      'the request\'s image payload moved; recheck it still comes from the request\'s own attachments, not the replayed question',
    );
    assert.ok(
      WEBSITE.includes('request.attachments = fromBox ? attachments.slice() : [];'),
      'onAsk should take the composer\'s photos only for a question typed in the box, never for a replayed one',
    );
    assert.ok(
      WEBSITE.includes('onAsk(null, question.content);') && WEBSITE.includes('regenerateMode = true;'),
      'regenerateMessage should still only replay the question\'s text, never touch `attachments`',
    );
  });

  test('the app\'s regenerate() replays the question\'s attachments for display, but tells submit() not to put them on the wire', () => {
    const fn = CHAT_SCREEN.slice(CHAT_SCREEN.indexOf('const regenerate = (index: number)'), CHAT_SCREEN.indexOf('// Patient take home'));
    assert.ok(/submit\(target\.question\.content, target\.question\.attachments \|\| \[\], target\.before, false\)/.test(fn), 'regenerate() should call submit() with sendPictures=false');
  });

  test('submit() only puts pictures on the wire when told to', () => {
    const fn = CHAT_SCREEN.slice(CHAT_SCREEN.indexOf('const submit = ('), CHAT_SCREEN.indexOf('const stop = ()'));
    assert.ok(fn.includes('const wire = sendPictures ? pics : [];'), 'submit() should gate the request\'s images on sendPictures, independent of the bubble\'s own display attachments');
    assert.ok(fn.includes('wire.length ? { images: wire.map'), 'the request body should build `images` from `wire`, not straight from `pics`');
    // The displayed bubble (`mine`) must still carry the attachments
    // regardless of sendPictures — only the network body is gated.
    const bubble = fn.slice(fn.indexOf('const mine:'), fn.indexOf('composer.current?.setText("")'));
    assert.ok(bubble.includes('pics.length ? { attachments: pics }'), 'the displayed question bubble should keep its attachments even when sendPictures is false');
  });
});

describe('Translate — a translated assistant message keeps tappable citations', () => {
  test('the website always re-links "[n]" markers after translation, html mode and the text-mode fallback alike', () => {
    assert.ok(
      WEBSITE.includes('var html = wrapTables(linkCitationsInHtml(sanitize(String(translated || \'\')), sources, {}));'),
      'requestMessageTranslation\'s showTranslation moved; recheck it still re-links citations before showing the translated bubble',
    );
  });

  test('the app passes the same sources and onCite to the translated branch as the original', () => {
    const answerBlock = CHAT_SCREEN.slice(CHAT_SCREEN.indexOf('<View style={a.wrap} testID="answer">'), CHAT_SCREEN.indexOf('{(m.imageJobs || []).map'));
    const translatedBranch = answerBlock.slice(answerBlock.indexOf('{translated ? ('), answerBlock.indexOf(') : ('));
    assert.ok(translatedBranch.includes('sources={ordered}'), 'the translated Markdown should still get the ordered sources, not render with none');
    assert.ok(translatedBranch.includes('onCite={(n) => openSources(n)}'), 'the translated Markdown should still open the sources sheet on tap, same as the original');
    assert.ok(CHAT_SCREEN.includes('const openSources = (focus?: string) => on.setSheet({ sources: ordered, focus, question });'), 'one way to the sheet, with this answer\'s sources');
    // The original (or an ask-back's question in its place) resolves against the same sources.
    assert.ok(answerBlock.includes('<Markdown variant="chat" sources={ordered} onCite={(n) => openSources(n)} onImage={viewPicture}>{askBack ? askBack.question : shown.answer}</Markdown>'), 'the original resolves against the same sources');
  });
});

describe('Translate — citations the translation dropped ("Sources not carried into the translation")', () => {
  test('citationNumbersIn (lib/chatActions.ts) agrees with the website\'s own citationNumbersIn, run for real, on every fixture', () => {
    const fixtures = [
      'Claim [1]. Also [2, 3] and [1] again.',
      'No citations at all here.',
      'Starts with [4] then [4][4] repeats.',
      '[0] is never valid, neither is [1.5].',
      '',
      'Out of order: [3] first, then [1], then [2].',
    ];
    for (const text of fixtures) assert.deepEqual(citationNumbersIn(text), webCitationNumbersIn(text), text);
  });

  test('the website only appends the block when citationNumbersIn finds fewer citations in the translation than in the original, in first-cited order', () => {
    assert.ok(WEBSITE.includes('var expected = citationNumbersIn(raw);'), 'requestMessageTranslation\'s expected-citations capture moved; recheck this test');
    assert.ok(
      WEBSITE.includes("var lost = expected.filter(function(n) { return citationNumbersIn(translated).indexOf(n) === -1; });"),
      'showTranslation\'s lost-citations check moved; recheck this test',
    );
    assert.ok(WEBSITE.includes("escapeHtml('Sources not carried into the translation')"), 'the block\'s wording moved; recheck this test matches it exactly');
  });

  test('lostCitations (lib/chatActions.ts) is that same check — citations in the original the translation lost, in first-cited order', () => {
    assert.deepEqual(lostCitations('Evidence shows improvement [1][4][2][3].', 'Evidence shows improvement [2].'), [1, 4, 3]);
    assert.deepEqual(lostCitations('Fully preserved [1][2].', 'Zabban [1][2] gant.'), []);
    assert.deepEqual(lostCitations('No citations here.', 'Keine Zitate hier.'), []);
    // A translation can gain a bracket that only looks like a citation
    // (e.g. a footnote the service itself inserts) — lostCitations only
    // ever reports numbers the ORIGINAL cited, never invents one.
    assert.deepEqual(lostCitations('One citation [1].', 'Translated [1] with an extra [9].'), []);
  });

  test('the app renders the website\'s exact wording right after the translated content, with tappable chips that open the same sources sheet', () => {
    const answerBlock = CHAT_SCREEN.slice(CHAT_SCREEN.indexOf('<View style={a.wrap} testID="answer">'), CHAT_SCREEN.indexOf('{(m.imageJobs || []).map'));
    assert.ok(CHAT_SCREEN.includes('const lost = translated ? lostCitations(m.content, translated.text) : [];'), 'the lost-citations block should be computed from the same check lib/chatActions.ts exports');
    const translatedBranch = answerBlock.slice(answerBlock.indexOf('{translated ? ('), answerBlock.indexOf(') : ('));
    assert.ok(translatedBranch.includes('Sources not carried into the translation'), 'the block\'s title should match the website\'s wording exactly');
    assert.ok(/lost\.length \? \(/.test(translatedBranch), 'the block should only show when lostCitations found something, like the website\'s `if (lost.length)`');
    // Each lost number is a citation pill, numbered as the rest of the answer numbers it, opening the same sheet at that source.
    assert.ok(translatedBranch.includes('lost.map((n) => {'), 'one pill per lost number, in the order first cited');
    assert.ok(translatedBranch.includes('const source = ordered.find((s) => String(s.sourceNumber ?? s.number) === String(n));'), 'resolved against the same sources as the rest of the answer');
    assert.ok(translatedBranch.includes('onPress={() => openSources(String(n))}'), 'the lost pills open the same sources sheet as the rest of the answer');
  });
});
