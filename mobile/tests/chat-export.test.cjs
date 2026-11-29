// Export PDF (lib/chatExport.ts, lib/print.ts): a chat's PDF is typeset by
// the server (POST /api/clinical-assistant/export/pdf) and handed to the
// share sheet, on any build. A take home's is made on the phone: expo-print
// is reached only as an optional native module ("ExpoPrint"), and without it
// the caller offers Share as text. Download transcript writes the website's
// clinical-chat.json.
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
let binaryModule = null;
const shared = [];
const written = [];
const textShares = [];
const copied = [];
stub('expo', { __esModule: true, requireOptionalNativeModule: (name) => (name === 'ExpoPrint' ? binaryModule : null) });
stub('expo-sharing', { __esModule: true, shareAsync: async (uri, options) => { shared.push({ uri, options }); } });
stub('expo-clipboard', { __esModule: true, setStringAsync: async (text) => { copied.push(text); } });
class FakeFile {
  constructor(dir, name) { this.uri = `file:///cache/${name}`; this.exists = false; }
  write(text) { written.push({ uri: this.uri, text }); }
  delete() {}
}
stub('expo-file-system', { __esModule: true, File: FakeFile, Paths: { cache: 'cache' } });
stub('react-native', { __esModule: true, Platform: { OS: 'ios' }, Share: { share: async (content) => { textShares.push(content); } } });
// lib/chats.ts (the legacy answer's presentation) is loaded for real; its
// storage and ids are not reached by the export.
stub('expo-crypto', { __esModule: true, randomUUID: () => 'aaaaaaaa-0000-4000-8000-000000000000' });
stub('@react-native-async-storage/async-storage', { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } });

const { configure } = require('../src/lib/api.ts');
let signedOut = 0;
configure('https://example.test', 'test-token', () => { signedOut++; });
const print = require('../src/lib/print.ts');
const exporter = require('../src/lib/chatExport.ts');

const JOB = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CHAT = {
  title: 'Croup: nebulized epinephrine',
  messages: [
    { role: 'user', content: 'When should I give nebulized epinephrine?' },
    { role: 'assistant', content: '**Give it now** for stridor at rest [1].\n\n| Dose | Max |\n|---|---|\n| 0.05 mL/kg | 0.5 mL |', sources: [{ number: 1, title: 'Croup pathway', page: 3 }], imageJobs: [{ jobId: JOB }] },
  ],
};

beforeEach(() => {
  shared.length = 0; written.length = 0; textShares.length = 0; copied.length = 0; signedOut = 0;
  print.setPrintModuleForTests(undefined);
  binaryModule = null;
  globalThis.fetch = async () => ({ ok: false, status: 404, headers: { get: () => null } });
});

test('expo-print is never imported by name: only lib/print.ts asks for the optional module', () => {
  const src = path.join(__dirname, '..', 'src');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of walk(src).filter((f) => /\.(ts|tsx|js)$/.test(f))) {
    const text = fs.readFileSync(file, 'utf8');
    for (const pkg of ['expo-print', 'expo-speech', 'expo-document-picker', 'expo-notifications']) {
      assert.equal(new RegExp(`from ["']${pkg}["']`).test(text), false, `${path.relative(src, file)} imports ${pkg}`);
      // A require is allowed only as the try-import (build 6's native-build
      // code): loaded on first use inside try, so a build-5 binary, which
      // lacks the native module, catches the throw and goes on without it.
      const bare = text.replace(new RegExp(`try \\{ \\w+ = require\\(["']${pkg}["']\\)(?: as \\w+)?; \\} catch \\{ \\w+ = null; \\}`, 'g'), '');
      assert.equal(new RegExp(`require\\(["']${pkg}["']\\)`).test(bare), false, `${path.relative(src, file)} requires ${pkg} outside a try`);
    }
  }
  const printSrc = fs.readFileSync(path.join(src, 'lib', 'print.ts'), 'utf8');
  assert.ok(printSrc.includes('requireOptionalNativeModule<ExpoPrintModule>("ExpoPrint")'));
  assert.ok(printSrc.includes('import { requireOptionalNativeModule } from "expo";'));
});

// The PDF the server typesets: a stand-in server records what it was sent
// and answers a PDF, or refuses; a picture's download answers `picture`.
function server(answer) {
  const asked = [];
  globalThis.fetch = async (url, opts = {}) => {
    asked.push({ url, method: opts.method || 'GET', auth: opts.headers && opts.headers.Authorization, type: opts.headers && opts.headers['Content-Type'], body: opts.body ? JSON.parse(opts.body) : null });
    if (url.endsWith('/download')) return answer.picture || { ok: false, status: 404, headers: { get: () => null } };
    return answer.pdf;
  };
  return asked;
}
const PDF = { ok: true, status: 200, headers: { get: (h) => (h === 'content-disposition' ? 'attachment; filename="croup.pdf"' : 'application/pdf') },
  arrayBuffer: async () => new TextEncoder().encode('%PDF-1.7 chat').buffer };
const posted = (asked) => asked.find((a) => a.method === 'POST');

test('Export PDF: the server typesets the chat, on any build (no ExpoPrint), and the share sheet gets the file', async () => {
  binaryModule = null;
  const asked = server({ pdf: PDF });
  await exporter.exportChatPdf(CHAT);
  const post = posted(asked);
  assert.equal(post.url, 'https://example.test/api/clinical-assistant/export/pdf');
  assert.equal(post.auth, 'Bearer test-token');
  assert.equal(post.type, 'application/json');
  assert.equal(post.body.title, 'Croup: nebulized epinephrine');
  assert.equal(typeof post.body.offsetMinutes, 'number');
  const [a] = post.body.answers;
  assert.deepEqual(Object.keys(a).sort(), ['notice', 'pictures', 'question', 'sources', 'text'], 'exactly the fields ExportPDF reads');
  assert.equal(a.question, 'When should I give nebulized epinephrine?');
  assert.equal(a.text, CHAT.messages[1].content, 'the Markdown as written: the server typesets it');
  assert.deepEqual(a.sources, [{ shown: 1, written: 1, text: 'Croup pathway, page 3.', url: '', cited: true }]);
  assert.deepEqual(a.pictures, []);
  assert.equal(a.notice, '(1 generated image not included)', 'a picture that could not be fetched is said to be missing');
  assert.equal(written.length, 1);
  assert.equal(written[0].uri, 'file:///cache/croup.pdf', 'named as the server names it');
  assert.equal(new TextDecoder().decode(written[0].text), '%PDF-1.7 chat');
  assert.deepEqual(shared, [{ uri: 'file:///cache/croup.pdf', options: { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Croup: nebulized epinephrine' } }]);
});

test('Export PDF: a picture that can be fetched goes in, with this phone\'s session', async () => {
  const asked = server({ pdf: PDF, picture: { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer } });
  await exporter.exportChatPdf(CHAT);
  assert.equal(asked[0].url, `https://example.test/api/clinical-assistant/image/jobs/${JOB}/download`);
  assert.equal(asked[0].auth, 'Bearer test-token');
  const [a] = posted(asked).body.answers;
  assert.deepEqual(a.pictures, [{ data: 'data:image/png;base64,iVBORw==', title: '', alt: 'Generated image' }]);
  assert.equal(a.notice, '');
});

test('Export PDF: a refusal is the server\'s sentence, and nothing is shared', async () => {
  server({ pdf: { ok: false, status: 400, headers: { get: () => null }, json: async () => ({ error: 'This chat cannot be exported: too long.' }) } });
  await assert.rejects(exporter.exportChatPdf(CHAT), /This chat cannot be exported: too long\./);
  server({ pdf: { ok: false, status: 503, headers: { get: () => null }, json: async () => { throw new SyntaxError('not json'); } } });
  await assert.rejects(exporter.exportChatPdf(CHAT), /Something went wrong \(503\)/);
  globalThis.fetch = async () => { throw new TypeError('Network request failed'); };
  await assert.rejects(exporter.exportChatPdf(CHAT), /No connection/);
  assert.equal(shared.length, 0);
  assert.equal(written.length, 0);
  assert.equal(signedOut, 0);
});

test('Export PDF: an ended session signs out, as every other call does', async () => {
  server({ pdf: { ok: false, status: 401, headers: { get: () => null }, json: async () => ({ error: 'Not signed in' }) } });
  await assert.rejects(exporter.exportChatPdf(CHAT), /Signed out/);
  assert.equal(signedOut, 1);
  assert.equal(shared.length, 0);
});

test('Share as text: the chat as plain text, what is left out said', async () => {
  const text = exporter.chatAsText(CHAT);
  assert.equal(text.split('\n')[0], 'Croup: nebulized epinephrine');
  assert.ok(text.includes('Question:\nWhen should I give nebulized epinephrine?'));
  assert.ok(text.includes('Answer:\n**Give it now** for stridor at rest [1].'));
  assert.ok(text.includes('Sources:\n[1] Croup pathway, page 3'));
  assert.ok(text.endsWith('(1 generated image not included)'));
  assert.equal(await exporter.shareText(text, CHAT.title), 'shared');
  assert.deepEqual(textShares, [{ message: text, title: CHAT.title }]);
});

test('the images left out are counted, a chat\'s own Create image picture (made before it was retired) too', () => {
  assert.equal(exporter.imagesLeftOut(0), '');
  assert.equal(exporter.imagesLeftOut(1), '(1 generated image not included)');
  assert.equal(exporter.imagesLeftOut(3), '(3 generated images not included)');
  const more = { ...CHAT, generatedImageJobs: [{ jobId: 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee' }] };
  assert.ok(exporter.chatAsText(more).endsWith('(2 generated images not included)'));
  assert.equal(exporter.chatAsText({ title: 'T', messages: [{ role: 'user', content: 'Q' }, { role: 'assistant', content: 'A' }] }).includes('not included'), false);
});

test('an answer\'s own Export PDF: that answer and the question before it, nothing else', async () => {
  const chat = [
    { role: 'user', content: 'Q1' }, { role: 'assistant', content: 'A1 [1].', sources: [{ number: 1, title: 'S1' }] },
    { role: 'user', content: 'Q2' }, { role: 'assistant', content: 'A2.' },
  ];
  assert.deepEqual(exporter.singleAnswerMessages(chat, 1).map((m) => m.content), ['Q1', 'A1 [1].']);
  assert.deepEqual(exporter.singleAnswerMessages(chat, 3).map((m) => m.content), ['Q2', 'A2.']);
  assert.equal(exporter.singleAnswerMessages(chat, 2), null, 'a question is not an answer');
  assert.equal(exporter.singleAnswerMessages(chat, 9), null);
  const body = exporter.exportRequest({ title: 'Chat', messages: exporter.singleAnswerMessages(chat, 1) });
  assert.equal(body.answers.length, 1);
  assert.equal(body.answers[0].question, 'Q1');
  assert.equal(body.answers[0].text, 'A1 [1].');
  assert.deepEqual(body.answers[0].sources.map((x) => x.text), ['S1.'], 'with its own sources');
  assert.doesNotMatch(JSON.stringify(body), /Q2|A2/);
});

test('a take home\'s PDF goes the same way', async () => {
  const printed = [];
  print.setPrintModuleForTests({ printToFileAsync: async (options) => { printed.push(options); return { uri: 'file:///tmp/t.pdf' }; } });
  assert.equal(await exporter.exportTakeHomePdf('Keep your child **hydrated**.'), 'shared');
  assert.match(printed[0].html, /Patient take home/);
  assert.match(printed[0].html, /<strong>hydrated<\/strong>/);
  print.setPrintModuleForTests(null);
  assert.equal(await exporter.exportTakeHomePdf('x'), 'unavailable');
});

test('Download transcript: the website\'s clinical-chat.json, through the share sheet', async () => {
  await exporter.downloadTranscript(CHAT);
  assert.equal(written.length, 1);
  assert.equal(written[0].uri, 'file:///cache/clinical-chat.json');
  const json = JSON.parse(written[0].text);
  assert.equal(json.version, 2);
  assert.equal(json.title, CHAT.title);
  assert.equal(json.messages.length, 2);
  assert.deepEqual(json.sources, [{ number: 1, title: 'Croup pathway', page: 3 }]);
  assert.equal(json.lastAnswer, CHAT.messages[1].content);
  assert.ok(json.savedAt);
  assert.deepEqual(shared[0].options.mimeType, 'application/json');
});

// A PubMed abstract the assistant searched is cited as a paper: its Vancouver
// reference with DOI ("et al." after six authors) and "PMID: n", the PMID
// linking to PubMed in the PDF. A library source reads as before.
test('a PubMed source is cited in Vancouver style with its PMID', () => {
  const paper = { number: 2, source_type: 'pubmed', pmid: '29570569', title: 'Validation of the POSI.', journal: 'Pediatrics', year: '2018',
    volume: '141', issue: '4', pages: 'e20173000', doi: '10.1542/peds.2017-3000', url: 'https://pubmed.ncbi.nlm.nih.gov/29570569/',
    authors: ['Smith JA', 'Jones B', 'Brown C', 'Green D', 'White E', 'Black F', 'Gray G'] };
  const chat = { title: 'POSI', messages: [{ role: 'user', content: 'How is the POSI scored?' },
    { role: 'assistant', content: 'Positive at 3 or more [2].', sources: [{ number: 1, title: 'Screening handbook', page: 40 }, paper] }] };
  const line = '[2] Smith JA, Jones B, Brown C, Green D, White E, Black F, et al. Validation of the POSI. Pediatrics. 2018;141(4):e20173000. doi: 10.1542/peds.2017-3000. PMID: 29570569.';
  const text = exporter.chatAsText(chat);
  assert.ok(text.includes('Sources:\n[1] Screening handbook, page 40\n' + line), text);
  // In the PDF: the same reference, the PMID's page as its link, and the
  // chips' numbers (the answer cites [2] first, so it is chip 1, written 2;
  // the uncited handbook follows as chip 2, cited false).
  const [answer] = exporter.exportRequest(chat).answers;
  assert.deepEqual(answer.sources, [
    { shown: 1, written: 2, text: line.slice(4), url: 'https://pubmed.ncbi.nlm.nih.gov/29570569/', cited: true },
    { shown: 2, written: 1, text: 'Screening handbook, page 40.', url: '', cited: false },
  ]);
});

// What the chat shows is what the PDF holds: an answer's figures as their
// light PNG (no caption: the drawing has its title), a Create image picture
// with the last answer, and an old clipped answer as its retained full text
// with the website's notice.
test('figures, the chat\'s own picture and a clipped answer go in as the chat shows them', () => {
  const png = 'iVBORw0KGgo=';
  const figure = { type: 'growth', title: 'Weight for age', alt: 'Curve at the 50th centile', width: 1000, height: 600, spec: {}, png, png_dark: 'ZGFyaw==' };
  const own = 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const chat = { title: 'Growth', generatedImageJobs: [{ jobId: own }], messages: [
    { role: 'user', content: 'Plot it' }, { role: 'assistant', content: 'Here it is.', figures: [figure] },
    { role: 'user', content: 'And now?' }, { role: 'assistant', content: 'Still fine.' },
  ] };
  const body = exporter.exportRequest(chat, { [own]: 'data:image/png;base64,AAAA' });
  assert.deepEqual(body.answers[0].pictures, [{ data: `data:image/png;base64,${png}`, title: '', alt: 'Curve at the 50th centile' }]);
  assert.deepEqual(body.answers[1].pictures, [{ data: 'data:image/png;base64,AAAA', title: '', alt: 'Generated image' }]);
  assert.equal(exporter.exportRequest(chat).answers[1].notice, '(1 generated image not included)');
  const clipped = { role: 'assistant', content: 'The whole', legacyClipped: true, retainedAnswer: 'The whole answer.' };
  const [a] = exporter.exportRequest({ title: 'Old', messages: [{ role: 'user', content: 'Q' }, clipped] }).answers;
  assert.equal(a.text, 'The whole answer.');
  assert.match(a.notice, /^Showing the retained lastAnswer/);
});
