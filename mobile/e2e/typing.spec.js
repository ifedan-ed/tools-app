// Typing in the Assistant: a keystroke redraws the question box, not the
// page around it. A saved chat of 30 long, cited answers is opened (and a
// new chat), a question is typed a key at a time,
// and React's own devtools hook counts the components each keystroke
// rendered; the time each keystroke took (keydown to the end of its input
// event's work) is printed alongside, under a 4x slower CPU (CPU_RATE), for
// comparison.
const { test, expect } = require('./fixtures');

const CPU_RATE = Number(process.env.CPU_RATE || 4);

// A trace snapshots the page after every key, inside the time being measured.
test.use({ trace: 'off' });

const TYPED = 'fever and a rash for three days in a 4 yo';

const SOURCES = [1, 2, 3, 4, 5].map((n) => ({ number: n, title: `Nelson Textbook of Pediatrics, ch. ${n}`, page: 100 + n, excerpt: 'Excerpt '.repeat(20) }));

function answer(i) {
  return [
    `## Approach ${i + 1}`,
    'Most children with **fever and rash** have a self-limited viral illness [1], but a few need treatment the same day [2, 3].',
    '',
    '### Red flags',
    '- Petechiae or purpura that do not blanch [2]',
    '- Ill appearance, poor perfusion or altered mental status [3]',
    '- Mucosal involvement, *desquamation* or target lesions [4]',
    '- Fever beyond five days, which raises Kawasaki disease [5]',
    '',
    '| Finding | Think of | Next step |',
    '|---|---|---|',
    '| Non-blanching petechiae | Meningococcemia [2] | Blood culture, ceftriaxone |',
    '| Strawberry tongue, conjunctivitis | Kawasaki disease [5] | Echo, IVIG |',
    '| Sandpaper rash, pharyngitis | Scarlet fever [1] | Rapid strep test |',
    '',
    '1. Check vital signs and perfusion first [3].',
    '2. Look at the mucosa, palms and soles [4].',
    '3. Ask about sick contacts, travel and immunizations [1].',
    '',
    'Reassess within 24–48 hours if the child is well appearing [1, 2].',
  ].join('\n');
}

const MESSAGES = Array.from({ length: 15 }, (_, i) => [
  { role: 'user', content: `Question ${i + 1}: a 4 year old with fever and rash, what should I look for?` },
  { role: 'assistant', content: answer(i), sources: SOURCES },
]).flat();

// Every commit React makes, with the number of components (function, class,
// memo and forwardRef fibers) that rendered in it. A subtree React left
// untouched keeps its old child fibers, so it is skipped rather than counted.
function countRenders() {
  const commits = [];
  const COMPONENT = new Set([0, 1, 11, 14, 15]);
  const PERFORMED_WORK = 1;
  const walk = (fiber) => {
    let n = 0;
    for (let f = fiber; f; f = f.sibling) {
      if (COMPONENT.has(f.tag) && f.flags & PERFORMED_WORK) n++;
      if (f.child && !(f.alternate && f.alternate.child === f.child)) n += walk(f.child);
    }
    return n;
  };
  const renderers = new Map();
  window.__commits = commits;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers, supportsFiber: true, isDisabled: false,
    inject(r) { const id = renderers.size + 1; renderers.set(id, r); return id; },
    onCommitFiberRoot(_id, root) { commits.push(walk(root.current.child)); },
    onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, onScheduleFiberRoot() {}, checkDCE() {},
  };
  // Keydown to the end of its input event: React renders a typed character
  // before the event reaches the window, so the window's own (last) input
  // listener runs once that render and its effects are done. The renders are
  // counted a task later, to include anything that render set off.
  window.__keys = [];
  let start = 0;
  let from = 0;
  window.addEventListener('keydown', () => { start = performance.now(); from = commits.length; }, true);
  window.addEventListener('input', () => {
    const ms = performance.now() - start;
    const f = from;
    setTimeout(() => { window.__keys.push({ ms, renders: commits.slice(f).reduce((a, b) => a + b, 0) }); }, 0);
  });
}

async function typeAndMeasure(page, box) {
  await box.click();
  await page.evaluate(() => { window.__keys.length = 0; });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_RATE });
  for (const ch of TYPED) {
    await page.keyboard.type(ch);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0))));
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await expect(box).toHaveValue(TYPED);
  const keys = await page.evaluate(() => window.__keys.slice());
  const sorted = (xs) => xs.slice().sort((a, b) => a - b);
  const ms = sorted(keys.map((k) => k.ms));
  const renders = keys.map((k) => k.renders);
  return {
    keys: keys.length,
    msMedian: Math.round(ms[ms.length >> 1] * 10) / 10,
    msP90: Math.round(ms[Math.floor(ms.length * 0.9)] * 10) / 10,
    rendersMedian: sorted(renders)[renders.length >> 1],
    renders,
  };
}

test.beforeEach(async ({ context, api }) => {
  await context.addInitScript(countRenders);
  api.on('/clinical-assistant/status', { success: true, chatModel: 'model-a', allowedChatModels: ['model-a'] });
  api.on('/clinical-assistant/chats', {
    success: true,
    chats: Array.from({ length: 8 }, (_, i) => ({ id: 700 + i, title: `Chat ${i + 1}`, created_at: '2026-10-01T10:00:00Z', updated_at: '2026-10-01T10:00:00Z', pinned: false })),
  }, 'GET');
  api.on('/clinical-assistant/chats/777', { success: true, chat: { id: 777, title: 'Fever and rash', payload: { messages: MESSAGES } } }, 'GET');
});

test('typing in a long chat redraws the question box, not the 30 answers above it', async ({ page }) => {
  await page.goto('/chat/777');
  await expect(page.getByText('Approach 15', { exact: true })).toBeVisible();
  const result = await typeAndMeasure(page, page.getByLabel('Question', { exact: true }));
  console.log('chat, 30 messages:', JSON.stringify(result));
  expect(result.keys).toBe(TYPED.length);
  // The box itself, its buttons and the send arrow appearing: a few dozen.
  // Every answer's Markdown redrawn would be thousands.
  expect(Math.max(...result.renders)).toBeLessThan(100);
});

test('typing in a new chat redraws the question box, not the page around it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('empty-state')).toBeVisible();
  const result = await typeAndMeasure(page, page.getByLabel('Question', { exact: true }));
  console.log('new chat:', JSON.stringify(result));
  expect(result.keys).toBe(TYPED.length);
  // The first letter is the one the page itself hears (the box is no longer
  // empty, so an update waits — lib/busy.ts); every one after it is the box's own.
  expect(Math.max(...result.renders.slice(1))).toBeLessThan(100);
});

test('an image still generating, polled every 2 seconds, redraws its own answer, not the other 29', async ({ page, api }) => {
  const jobId = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
  const messages = MESSAGES.map((m, i) => (i === MESSAGES.length - 1 ? { ...m, imageJobs: [{ jobId }] } : m));
  api.on('/clinical-assistant/chats/778', { success: true, chat: { id: 778, title: 'Fever and rash', payload: { messages } } }, 'GET');
  api.on('/clinical-assistant/image/jobs/', { jobId, status: 'running' });
  await page.goto('/chat/778');
  await expect(page.getByText('Generating image…', { exact: true })).toBeVisible();
  const from = await page.evaluate(() => window.__commits.length);
  await expect.poll(() => api.calls('/clinical-assistant/image/jobs/').length, { timeout: 8000 }).toBeGreaterThanOrEqual(3);
  await page.waitForTimeout(300);
  const commits = await page.evaluate((f) => window.__commits.slice(f), from);
  console.log('image poll commits:', JSON.stringify(commits));
  expect(commits.length).toBeGreaterThan(0);
  // One answer's Markdown and the screen around it: a few hundred. All 30
  // rows redrawn would be thousands.
  expect(Math.max(...commits)).toBeLessThan(600);
});
