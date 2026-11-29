// The answer as it streams in (components/chat/StreamingMarkdown.tsx): fed a
// few characters at a time by a real streaming server, the screen never shows
// raw markdown (pipes, asterisks, dollar signs, half links or citations), a
// block or table row already on the screen is never put up again, and the
// answer drawn at the end of the stream reads as the answer kept.
//
// SHOTS_DIR=… keeps a screenshot of the answer every STEP_MS while it is
// written, and of the answer kept.
const http = require('http');
const path = require('path');
const { test, expect } = require('./fixtures');

const SOURCES = [
  { number: 1, title: 'Croup — Emergency Department Pathway', page: 3, passages: [{}] },
  { number: 2, title: 'Pediatric Emergency Medicine Handbook', page: 212, passages: [{}] },
];

const ANSWER = [
  '#### Croup or epiglottitis?',
  '',
  'Croup is a **viral** illness of the *subglottis* [1]; epiglottitis is uncommon since Hib vaccination [2].',
  '',
  '| Feature | Croup | Epiglottitis |',
  '|---|---|---|',
  '| Onset | Days [1] | Hours |',
  '| Cough | **Barking** | Absent |',
  '| Drooling | No | Yes |',
  '',
  '1. Give dexamethasone $0.15\\,\\text{mg/kg}$ orally once.',
  '',
  '2. See the [NICE guidance](https://example.org/croup) for severe croup.',
  '',
  'The rate doubles, \\(k \\times 2\\), and nebulised adrenaline acts within ~10 minutes.',
  '',
  '> Keep the child calm and upright.',
].join('\n');

const STEP_MS = 250;

/** A server that streams the answer as /clinical-assistant/chat/stream does,
 * a few characters every `everyMs`; its done event waits for `finish()`, so
 * the screen can be read before the answer kept takes its place. */
function streamServer(everyMs) {
  let finish = () => {};
  const released = new Promise((resolve) => { finish = resolve; });
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    send('status', { message: 'Generating answer...' });
    send('sources', { sources: SOURCES });
    let at = 0;
    const timer = setInterval(() => {
      if (at >= ANSWER.length) {
        clearInterval(timer);
        released.then(() => { send('done', { answer: ANSWER, sources: SOURCES }); res.end(); });
        return;
      }
      const next = Math.min(ANSWER.length, at + 2 + (at % 5));
      send('token', { token: ANSWER.slice(at, next) });
      at = next;
    }, everyMs);
    req.on('close', () => clearInterval(timer));
  });
  server.finish = () => finish();
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Every animation frame: raw markdown in what the streaming answer shows,
// and how many of its nodes were put up again (an element seen in an
// earlier frame that has left the page while the answer still has text).
function watchFrames() {
  window.__stream = { frames: 0, raw: [], replaced: 0, texts: [] };
  const seen = new Set();
  const frame = () => {
    const el = document.querySelector('[data-testid="streaming-text"]');
    if (el) {
      const s = window.__stream;
      s.frames += 1;
      const text = el.innerText;
      const m = /\||\*\*|\*\S|~~|\]\(|\$|```|\\\(|\\\)|\\\[|(^|\n)\s*#{1,6}\s|\[\d[\d, ]*$/.exec(text);
      if (m) s.raw.push(text.slice(Math.max(0, m.index - 20), m.index + 20));
      if (s.texts[s.texts.length - 1] !== text) s.texts.push(text);
      for (const kid of el.children) seen.add(kid);
      for (const kid of seen) if (!kid.isConnected) { s.replaced += 1; seen.delete(kid); }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

test('the answer appears steadily, with no raw markdown at any frame, and ends as the answer kept', async ({ page, api }) => {
  test.setTimeout(120_000);
  const shots = process.env.SHOTS_DIR;
  // Slower when photographed, so the photographs catch more of the steps.
  const server = await streamServer(shots ? 90 : 25);
  try {
    api.on('/clinical-assistant/status', { success: true, chatModel: 'model-a', allowedChatModels: ['model-a'] });
    api.on('/clinical-assistant/chats', { success: true, id: 501 }, 'POST');
    await page.route('**/api/clinical-assistant/chat/stream', (route) =>
      route.continue({ url: `http://127.0.0.1:${server.address().port}/stream` }));
    await page.addInitScript(watchFrames);
    await page.goto('/');
    await page.getByLabel('Question', { exact: true }).last().fill('Croup or epiglottitis?');
    await page.getByLabel('Send').last().click();

    const live = page.getByTestId('streaming-text');
    await expect(live).toBeVisible();
    let n = 0;
    // Photographed while it is written, until its last word is on the screen.
    for (;;) {
      if (shots) await live.screenshot({ path: path.join(shots, `tools-app-step-${String(++n).padStart(2, '0')}.png`) });
      if (/upright\./.test(await live.innerText())) break;
      await page.waitForTimeout(STEP_MS);
    }
    const streamed = await live.innerText();
    if (shots) await live.screenshot({ path: path.join(shots, 'tools-app-final-live.png') });
    const report = await page.evaluate(() => window.__stream);
    expect(report.raw, 'raw markdown on the screen').toEqual([]);
    expect(report.frames).toBeGreaterThan(30);
    // Steady: the text grew in many small steps, not a few lumps.
    expect(report.texts.length).toBeGreaterThan(25);
    console.log(`frames ${report.frames}, paints ${report.texts.length}, replaced ${report.replaced}`);
    // A block already on the screen is never put up again while it is written.
    expect(report.replaced).toBe(0);

    // The answer kept, once the stream is done: the same words, drawn whole.
    server.finish();
    await expect(live).toHaveCount(0, { timeout: 10_000 });
    const kept = page.getByText('Keep the child calm and upright.', { exact: false }).last();
    await expect(kept).toBeVisible();
    const flat = (t) => t.replace(/\s+/g, ' ').trim();
    expect(flat(await page.getByTestId('answer').last().innerText())).toContain(flat(streamed));
    if (shots) await page.getByTestId('answer').last().screenshot({ path: path.join(shots, 'tools-app-kept.png') });
  } finally {
    server.close();
  }
});
