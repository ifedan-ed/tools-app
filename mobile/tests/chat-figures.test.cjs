// Figures the assistant draws (draw_figure; lib/figures.ts,
// components/chat/FigureCard.tsx): the server sends each figure with two
// PNGs (light and dark) and its spec. The app shows the PNG for its colour
// scheme at the figure's aspect ratio, its alt text for a screen reader,
// and opens it in the zoomable viewer; the figures ride on the message
// through the stream's done event, the saved chat (sent as {spec} only,
// restored whole), the question's history ({type, title, alt} only) and the
// conversation budget (the server's "[figure shown: …]" line). An answer
// with an older picture job (imageJobs) is shown and saved exactly as before.
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
const path = require('path');
const stubFile = (file, exports) => {
  const full = path.join(__dirname, '..', 'src', file);
  require.cache[full] = { id: full, filename: full, loaded: true, exports };
};

// What the component is drawn with: plain elements, so the tree can be read.
let systemScheme = 'light';
const appConfig = { userInterfaceStyle: 'light' };
const el = (name) => { const C = () => null; C.displayName = name; return C; };
stub('react-native', {
  __esModule: true,
  Platform: { OS: 'web' },
  Image: el('Image'), Pressable: el('Pressable'), Text: el('Text'), View: el('View'),
  StyleSheet: { create: (s) => s, hairlineWidth: 0.5 },
  useColorScheme: () => systemScheme,
});
stub('expo-constants', { __esModule: true, default: { expoConfig: appConfig } });
stub('expo/fetch', { __esModule: true, fetch: () => { throw new Error('the web build uses globalThis.fetch'); } });
stub('expo-crypto', { __esModule: true, randomUUID: () => 'aaaaaaaa-0000-4000-8000-000000000000' });
const store = new Map();
stub('@react-native-async-storage/async-storage', { __esModule: true, default: {
  getItem: async (k) => store.get(k) ?? null, setItem: async (k, v) => { store.set(k, v); }, removeItem: async (k) => { store.delete(k); },
  getAllKeys: async () => [...store.keys()], multiRemove: async (keys) => keys.forEach((k) => store.delete(k)),
} });
let taps = 0;
stubFile('components/ui.tsx', { tap: () => { taps++; } });

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});
const figures = require('../src/lib/figures.ts');
const { chatBody, savedMessages, holdsPictures } = require('../src/lib/chats.ts');
const { conversationSize } = require('../src/components/chat/budget.ts');
const { ask } = require('../src/lib/stream.ts');
const streams = require('../src/lib/chatStreams.ts');
const { FigureCard, viewedFigure } = require('../src/components/chat/FigureCard.tsx');
const exporter = (() => {
  stub('expo-sharing', { __esModule: true, shareAsync: async () => {} });
  stub('expo-clipboard', { __esModule: true, setStringAsync: async () => {} });
  stub('expo-file-system', { __esModule: true, File: class {}, Paths: { cache: 'cache' } });
  stub('expo', { __esModule: true, requireOptionalNativeModule: () => null });
  return require('../src/lib/chatExport.ts');
})();

// A 1×1 PNG, and another (different bytes) for the dark scheme.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_DARK = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const JOB = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

/** A figure as the server sends it ("Shown"). */
const shown = (over = {}) => ({
  type: 'bar_chart', title: 'Fluid bolus by weight', alt: 'Bar chart of a 20 mL/kg bolus at 10, 20 and 30 kg.',
  width: 640, height: 400, form: 'svg', svg: '<svg/>', svg_dark: '<svg/>',
  spec: { type: 'bar_chart', title: 'Fluid bolus by weight', alt: 'Bar chart of a 20 mL/kg bolus at 10, 20 and 30 kg.', spec: { bars: [200, 400, 600] } },
  png: PNG, png_dark: PNG_DARK, ...over,
});
/** The same figure as the app keeps it. */
const kept = (over = {}) => {
  const { svg, svg_dark, ...rest } = shown(over);
  return rest;
};

beforeEach(() => { systemScheme = 'light'; appConfig.userInterfaceStyle = 'light'; taps = 0; store.clear(); streams.resetChatStreams(); });

// ── What is trusted from the server ──────────────────────────────────────
test('a figure from the server is kept without its SVGs; one missing a PNG, a size or its spec is left out; at most 4', () => {
  assert.deepEqual(figures.trustedFigures([shown()]), [kept()]);
  assert.deepEqual(figures.trustedFigures([shown({ png_dark: undefined })]), []);
  assert.deepEqual(figures.trustedFigures([shown({ png: 'not base64!' })]), []);
  assert.deepEqual(figures.trustedFigures([shown({ width: 0 })]), []);
  assert.deepEqual(figures.trustedFigures([shown({ height: 'tall' })]), []);
  assert.deepEqual(figures.trustedFigures([shown({ spec: undefined })]), []);
  assert.deepEqual(figures.trustedFigures([shown({ title: '' })]), []);
  assert.deepEqual(figures.trustedFigures([null, 'x', shown()]), [kept()]);
  assert.equal(figures.trustedFigures(Array.from({ length: 6 }, () => shown())).length, 4);
  assert.deepEqual(figures.trustedFigures(undefined), []);
  // An HTML or Mermaid figure has no SVG: shown the same way, from its PNGs.
  assert.deepEqual(figures.trustedFigures([shown({ form: 'png', svg: undefined, svg_dark: undefined, type: 'mermaid' })]), [kept({ form: 'png', type: 'mermaid' })]);
});

// ── The PNG, by colour scheme ────────────────────────────────────────────
test('the PNG follows the app\'s colour scheme: light while the app is light (its app.json), the phone\'s only when the app is automatic', () => {
  assert.equal(figures.figureScheme('light', 'dark'), 'light');
  assert.equal(figures.figureScheme(undefined, 'dark'), 'light');
  assert.equal(figures.figureScheme('dark', 'light'), 'dark');
  assert.equal(figures.figureScheme('automatic', 'dark'), 'dark');
  assert.equal(figures.figureScheme('automatic', 'light'), 'light');
  assert.equal(figures.figureScheme('automatic', null), 'light');
  const f = kept();
  assert.equal(figures.figureUri(f, 'light'), `data:image/png;base64,${PNG}`);
  assert.equal(figures.figureUri(f, 'dark'), `data:image/png;base64,${PNG_DARK}`);
});

test('the app.json this build ships says light, so every figure shows its light PNG', () => {
  const app = require('../app.json');
  assert.equal(app.expo.userInterfaceStyle, 'light');
});

test('the aspect ratio is the figure\'s own width over height', () => {
  assert.equal(figures.figureAspect({ width: 640, height: 400 }), 1.6);
  assert.equal(figures.figureAspect({ width: 640, height: 960 }), 640 / 960);
});

// ── The component ────────────────────────────────────────────────────────
/** Every element of a tree, depth first. */
function walk(node, out = []) {
  if (Array.isArray(node)) { node.forEach((n) => walk(n, out)); return out; }
  if (!node || typeof node !== 'object' || !node.props) return out;
  out.push(node);
  walk(node.props.children, out);
  return out;
}
const named = (tree, name) => walk(tree).filter((n) => n.type && n.type.displayName === name);
const flat = (style) => (Array.isArray(style) ? Object.assign({}, ...style.flat(5).filter(Boolean)) : style || {});

test('FigureCard: the light PNG at the figure\'s aspect ratio, read as an image button by its title and alt text, no caption repeating the title drawn in it', () => {
  const viewed = [];
  const tree = FigureCard({ figure: kept(), onView: (v) => viewed.push(v) });
  const [image] = named(tree, 'Image');
  assert.equal(image.props.source.uri, `data:image/png;base64,${PNG}`);
  assert.equal(flat(image.props.style).aspectRatio, 1.6);
  assert.equal(flat(image.props.style).width, '100%');
  const [press] = named(tree, 'Pressable');
  assert.equal(press.props.accessibilityRole, 'imagebutton');
  assert.equal(press.props.accessibilityLabel, `Fluid bolus by weight. ${kept().alt}`);
  assert.deepEqual(named(tree, 'Text'), []);
  assert.equal(figures.figureLabel({ title: 'Flow', alt: '  ' }), 'Flow');
  // A tap opens it in the viewer, zoomable, its alt text the viewer's label.
  press.props.onPress();
  assert.equal(taps, 1);
  assert.deepEqual(viewed, [{ uri: `data:image/png;base64,${PNG}`, zoom: true, label: `Fluid bolus by weight. ${kept().alt}`, closeLabel: 'Close figure' }]);
});

test('FigureCard: the dark PNG when the app is dark (and in the viewer too), on the figure\'s own dark background', () => {
  appConfig.userInterfaceStyle = 'automatic';
  systemScheme = 'dark';
  const viewed = [];
  const tree = FigureCard({ figure: kept(), onView: (v) => viewed.push(v) });
  assert.equal(named(tree, 'Image')[0].props.source.uri, `data:image/png;base64,${PNG_DARK}`);
  const frame = flat(named(tree, 'Pressable')[0].props.style({ pressed: false }));
  assert.equal(frame.backgroundColor, '#16191e');
  named(tree, 'Pressable')[0].props.onPress();
  assert.equal(viewed[0].uri, `data:image/png;base64,${PNG_DARK}`);
  // The phone's dark mode alone changes nothing while the app is light.
  appConfig.userInterfaceStyle = 'light';
  assert.equal(named(FigureCard({ figure: kept(), onView() {} }), 'Image')[0].props.source.uri, `data:image/png;base64,${PNG}`);
  assert.equal(viewedFigure(kept(), 'dark').uri, `data:image/png;base64,${PNG_DARK}`);
});

// ── History and the budget ───────────────────────────────────────────────
test('history: a turn\'s figures go as {type, title, alt} only, at most 4, within the server\'s lengths; a turn without figures has no figures field', () => {
  const m = { role: 'assistant', content: 'See the chart.', figures: [kept()], imageJobs: [{ jobId: JOB }] };
  assert.deepEqual(figures.historyTurn(m), { role: 'assistant', content: 'See the chart.', figures: [{ type: 'bar_chart', title: 'Fluid bolus by weight', alt: kept().alt }] });
  assert.deepEqual(figures.historyTurn({ role: 'user', content: 'Hi', attachments: [{ dataBase64: 'x', mimeType: 'image/jpeg' }] }), { role: 'user', content: 'Hi' });
  assert.deepEqual(figures.historyTurn({ role: 'assistant', content: 'Old picture', imageJobs: [{ jobId: JOB }] }), { role: 'assistant', content: 'Old picture' });
  const long = kept({ type: 't'.repeat(80), title: 'T'.repeat(120), alt: 'a'.repeat(500) });
  const [h] = figures.historyFigures([long]);
  assert.equal(h.type.length, 64); assert.equal(h.title.length, 90); assert.equal(h.alt.length, 400);
  assert.equal(figures.historyFigures(Array.from({ length: 6 }, () => kept())).length, 4);
  for (const f of figures.historyFigures([kept()])) assert.deepEqual(Object.keys(f), ['type', 'title', 'alt']);
});

test('ChatScreen sends each turn of history through historyTurn (figures as {type, title, alt}, never their pictures)', () => {
  const src = require('fs').readFileSync(path.join(__dirname, '..', 'src/components/chat/ChatScreen.tsx'), 'utf8');
  assert.match(src, /history: before\.map\(historyTurn\),/);
});

test('the budget counts each figure as the server\'s "\\n[figure shown: <type>, "<title>": <alt>]" line, in UTF-16 code units', () => {
  const f = kept();
  const line = `\n[figure shown: bar_chart, "Fluid bolus by weight": ${f.alt}]`;
  assert.equal(figures.figureBudgetChars([f]), line.length);
  const messages = [{ role: 'user', content: 'Show the bolus' }, { role: 'assistant', content: 'Here 👶', figures: [f, f] }];
  assert.equal(conversationSize(messages), 'Show the bolus'.length + 'Here 👶'.length + 2 * line.length);
  assert.equal('Here 👶'.length, 7, 'an emoji is two code units, as the server counts');
  // An answer with an older picture, or none, counts its text only, as before.
  assert.equal(conversationSize([{ role: 'assistant', content: 'abc', imageJobs: [{ jobId: JOB }] }]), 3);
  assert.equal(figures.figureBudgetChars(Array.from({ length: 6 }, () => f)), 4 * line.length, 'only the 4 sent are counted');
});

// ── Saved chats ──────────────────────────────────────────────────────────
test('a saved chat sends each figure as {spec} only; photos, sources and imageJobs as before', () => {
  const body = chatBody({ id: 5, messages: [
    { role: 'user', content: 'Show me', attachments: [{ dataBase64: PNG, mimeType: 'image/png' }] },
    { role: 'assistant', content: 'Here it is.', sources: [{ number: 1, title: 'Fluids' }], figures: [kept(), kept({ type: 'flowchart' })] },
    { role: 'assistant', content: 'An old picture.', imageJobs: [{ jobId: JOB }] },
  ] });
  assert.deepEqual(body.messages[1].figures, [{ spec: kept().spec }, { spec: kept({ type: 'flowchart' }).spec }]);
  assert.ok(!JSON.stringify(body).includes(PNG_DARK), 'no PNG is sent for a figure');
  assert.deepEqual(body.messages[2], { role: 'assistant', content: 'An old picture.', imageJobs: [{ jobId: JOB }] });
  assert.ok(!('figures' in body.messages[0]) && !('figures' in body.messages[2]));
  assert.deepEqual(body.messages[0].attachments, [{ dataBase64: PNG, mimeType: 'image/png' }]);
});

test('opening a saved chat restores each message\'s figures whole from GET; an older chat with imageJobs reads exactly as before', () => {
  const restored = savedMessages({ version: 2, messages: [
    { role: 'user', content: 'Show me' },
    { role: 'assistant', content: 'Here it is.', figures: [shown(), { spec: kept().spec }] },
    { role: 'assistant', content: 'An old picture.', imageJobs: [{ jobId: JOB }] },
  ] });
  assert.deepEqual(restored[1], { role: 'assistant', content: 'Here it is.', figures: [kept()] }, 'a figure sent without its PNGs is left out');
  assert.deepEqual(restored[2], { role: 'assistant', content: 'An old picture.', imageJobs: [{ jobId: JOB }] });
  assert.deepEqual(restored[0], { role: 'user', content: 'Show me' });
});

test('a chat holding figures stays out of the cache kept on the phone, as one with photos does', () => {
  assert.equal(holdsPictures({ payload: { messages: [{ role: 'assistant', content: 'x', figures: [kept()] }] } }), true);
  assert.equal(holdsPictures({ payload: { messages: [{ role: 'assistant', content: 'x', imageJobs: [{ jobId: JOB }] }] } }), false);
  assert.equal(holdsPictures({ payload: { messages: [{ role: 'assistant', content: 'x', figures: [] }] } }), false);
});

// ── The stream ───────────────────────────────────────────────────────────
const sse = (events) => events.map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`).join('');

test('the stream: "Drawing a figure…", then the follow-up after "\\n\\n"; done\'s answer and figures are final', async () => {
  const statuses = [];
  const texts = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://example.test/api/clinical-assistant/chat/stream');
    return new Response(sse([
      ['status', { message: 'Generating answer...' }],
      ['token', { token: 'A bolus is 20 mL/kg.' }],
      ['status', { message: 'Drawing a figure…' }],
      ['token', { token: '\n\n' }],
      ['token', { token: 'The chart shows it by weight.' }],
      ['done', { answer: 'A bolus is 20 mL/kg.\n\nThe chart shows it by weight.', sources: [], imageJobs: [], figures: [shown(), shown({ png: undefined })] }],
    ]), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  const got = await ask({ message: 'q', idempotencyKey: 'k', history: [], includeContext: true }, { onStatus: (s) => statuses.push(s), onText: (t) => texts.push(t) });
  assert.deepEqual(statuses, ['Generating answer...', 'Drawing a figure…']);
  assert.equal(texts.at(-1), 'A bolus is 20 mL/kg.\n\nThe chart shows it by weight.');
  assert.equal(got.answer, 'A bolus is 20 mL/kg.\n\nThe chart shows it by weight.');
  assert.deepEqual(got.figures, [kept()]);
  assert.deepEqual(got.imageJobs, []);
});

test('an older server\'s done (imageJobs, no figures) still gives its pictures and no figures', async () => {
  globalThis.fetch = async () => new Response(sse([['done', { answer: 'Drawn.', sources: [], imageJobs: [{ jobId: JOB }] }]]), { status: 200 });
  const got = await ask({ message: 'q', idempotencyKey: 'k', history: [], includeContext: true }, {});
  assert.deepEqual(got.imageJobs, [{ jobId: JOB }]);
  assert.deepEqual(got.figures, []);
});

test('"Drawing a figure…" is a step of its own in the status line', () => {
  const steps = streams.stepsAfterStatus(streams.stepsAfterStatus(streams.firstSteps(), 'Generating answer...'), 'Drawing a figure…');
  assert.deepEqual(steps.at(-1), { key: 'Drawing a figure…', label: 'Drawing a figure…', state: 'active' });
});

/** Runs one answer through the store; resolves with what it saved. */
function answerWith(got) {
  return new Promise((resolve, reject) => {
    streams.startAnswer({
      key: 'new:1', before: [], question: { role: 'user', content: 'Show the bolus' }, payload: {},
      run: async () => got,
      save: async (messages) => { resolve(messages); return { id: 9 }; },
    });
    setTimeout(() => reject(new Error('never saved')), 2000);
  });
}

test('the answer\'s figures are on its message when it is saved; an answer with imageJobs is saved as before', async () => {
  const withFigures = await answerWith({ answer: 'Here.', sources: [], imageJobs: [], figures: [kept()] });
  assert.deepEqual(withFigures[1], { role: 'assistant', content: 'Here.', sources: [], figures: [kept()] });
  streams.resetChatStreams();
  const old = await answerWith({ answer: 'Drawn.', sources: [], imageJobs: [{ jobId: JOB }] });
  assert.deepEqual(old[1], { role: 'assistant', content: 'Drawn.', sources: [], imageJobs: [{ jobId: JOB }] });
});

// ── Export ───────────────────────────────────────────────────────────────
test('Export PDF sends each figure as its light PNG and alt text (the drawing carries its title); Share as text names it; older pictures as before', () => {
  const chat = { title: 'Fluids', messages: [
    { role: 'user', content: 'Show the bolus' },
    { role: 'assistant', content: 'Here.', figures: [kept({ alt: 'Bars <3 "kg"' })], imageJobs: [{ jobId: JOB }] },
  ] };
  const [answer] = exporter.exportRequest(chat, {}).answers;
  assert.deepEqual(answer.pictures, [{ data: `data:image/png;base64,${PNG}`, title: '', alt: 'Bars <3 "kg"' }]);
  assert.ok(!JSON.stringify(answer).includes(PNG_DARK));
  assert.equal(answer.notice, '(1 generated image not included)', 'the picture job that could not be fetched is still noted');
  const text = exporter.chatAsText(chat);
  assert.ok(text.includes('Answer:\nHere.\n\nFigure: Fluid bolus by weight'));
  assert.ok(text.endsWith('(1 generated image not included)'));
});

// ── Zoom in the viewer (lib/zoom.ts, components/ZoomableImage.tsx) ─────────
const zoom = require('../src/lib/zoom.ts');
const SIZE = { width: 400, height: 800 };

test('pinch: twice the fingers\' spread is twice the size, kept between 1x and 4x, the point under the fingers staying under them', () => {
  const v = zoom.pinch({ scale: 1, x: 0, y: 0 }, { x: -50, y: 0 }, { x: 50, y: 0 }, { x: -100, y: 0 }, { x: 100, y: 0 }, SIZE);
  assert.deepEqual(v, { scale: 2, x: 0, y: 0 });
  // About a point off centre: that point stays put.
  const off = zoom.pinch({ scale: 1, x: 0, y: 0 }, { x: 50, y: 100 }, { x: 150, y: 100 }, { x: 0, y: 100 }, { x: 200, y: 100 }, SIZE);
  assert.equal(off.scale, 2);
  assert.equal(off.x + 100 * off.scale, 100, 'the content point at x=100 is still under the fingers');
  assert.equal(zoom.pinch({ scale: 3, x: 0, y: 0 }, { x: -10, y: 0 }, { x: 10, y: 0 }, { x: -100, y: 0 }, { x: 100, y: 0 }, SIZE).scale, 4);
  assert.equal(zoom.pinch({ scale: 1, x: 0, y: 0 }, { x: -100, y: 0 }, { x: 100, y: 0 }, { x: -10, y: 0 }, { x: 10, y: 0 }, SIZE).scale, 1);
});

test('drag: a zoomed picture moves no further than its own edges; at 1x it stays centred', () => {
  assert.deepEqual(zoom.drag({ scale: 2, x: 0, y: 0 }, 1000, -1000, SIZE), { scale: 2, x: 200, y: -400 });
  assert.deepEqual(zoom.drag({ scale: 2, x: 0, y: 0 }, 30, 40, SIZE), { scale: 2, x: 30, y: 40 });
  assert.deepEqual(zoom.drag({ scale: 1, x: 0, y: 0 }, 30, 40, SIZE), { scale: 1, x: 0, y: 0 });
});

test('double tap: 2.5x about where it fell, and again back to 1x; a pinch back to about 1x settles centred', () => {
  const v = zoom.doubleTap({ scale: 1, x: 0, y: 0 }, { x: 40, y: -20 }, SIZE);
  assert.equal(v.scale, 2.5);
  assert.equal(v.x + 40 * v.scale, 40);
  assert.equal(v.y + -20 * v.scale, -20);
  assert.deepEqual(zoom.doubleTap(v, { x: 0, y: 0 }, SIZE), { scale: 1, x: 0, y: 0 });
  assert.deepEqual(zoom.settle({ scale: 1.005, x: 3, y: 4 }), { scale: 1, x: 0, y: 0 });
  const zoomed = { scale: 2, x: 3, y: 4 };
  assert.equal(zoom.settle(zoomed), zoomed);
});

test('the stage ("+") pinches to 8x where the viewer stops at 4x', () => {
  const far = [{ x: -10, y: 0 }, { x: 10, y: 0 }, { x: -200, y: 0 }, { x: 200, y: 0 }];
  assert.equal(zoom.pinch({ scale: 1, x: 0, y: 0 }, ...far, SIZE).scale, 4);
  assert.equal(zoom.pinch({ scale: 1, x: 0, y: 0 }, ...far, SIZE, zoom.STAGE_MAX_SCALE).scale, 8);
});

test('wheel: up zooms in about the pointer, down by the same amount undoes it, and it stays between 1x and the limit', () => {
  const at = { x: 60, y: -30 };
  const v = zoom.wheel({ scale: 1, x: 0, y: 0 }, at, -200, SIZE, 8);
  assert.ok(v.scale > 1.3 && v.scale < 1.4);
  // The content point under the pointer is still under it.
  assert.ok(Math.abs((at.x - v.x) / v.scale - at.x) < 1e-9);
  assert.deepEqual(zoom.wheel(v, at, 200, SIZE, 8), { scale: 1, x: 0, y: 0 });
  assert.equal(zoom.wheel({ scale: 7, x: 0, y: 0 }, { x: 0, y: 0 }, -5000, SIZE, 8).scale, 8);
  assert.deepEqual(zoom.wheel({ scale: 1, x: 0, y: 0 }, at, 300, SIZE, 8), { scale: 1, x: 0, y: 0 });
});

test('a wide picture on a tall screen: a drag stops at the picture\'s own edges, not the empty bands around it', () => {
  const fit = zoom.fitIn(SIZE, { width: 1200, height: 800 });
  assert.equal(fit.width, 400);
  assert.ok(Math.abs(fit.height - 800 / 3) < 1e-9);
  const size = { ...SIZE, fit };
  // At 2x the picture is 800 x 533: 200 to spare sideways, none up or down (it is still shorter than the screen).
  assert.deepEqual(zoom.drag({ scale: 2, x: 0, y: 0 }, 1000, 1000, size), { scale: 2, x: 200, y: 0 });
  // At 8x it is 2133 tall: its top may come down to the screen's top and no further.
  const v = zoom.drag({ scale: 8, x: 0, y: 0 }, 0, 99999, size);
  assert.ok(Math.abs(v.y - (8 * 800 / 3 - 800) / 2) < 1e-9);
  // Not yet loaded (no fit): the box, as before.
  assert.deepEqual(zoom.drag({ scale: 2, x: 0, y: 0 }, 1000, -1000, SIZE), { scale: 2, x: 200, y: -400 });
});
