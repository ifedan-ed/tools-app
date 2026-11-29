// Generated images (made before Create image was retired; only read now):
// the app's reads of a job must match the website's
// (public/js/assistant/api.js's fetchAssistantImageJob/fetchAssistantImageJobs,
// run here for real), and the polling that follows
// — public/js/generatedImages.js's renderImageJobs — must keep its interval
// and stop conditions: once at once, every 2s while pending/running, every
// 2.5s after a failed check, stopping on done or error.
require('./ts-hook.cjs');
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
// expo-crypto reaches for a native module that does not exist off-device;
// what this test loads only ever calls randomUUID(), so that is all it gives.
stub('expo-crypto', { __esModule: true, randomUUID: () => 'aaaaaaaa-0000-4000-8000-000000000000' });

const { configure } = require('../src/lib/api.ts');
const imageJobs = require('../src/lib/imageJobs.ts');
configure('https://example.test', 'test-token', () => {});

let webApi;
async function website() {
  if (!webApi) {
    globalThis.window = globalThis.window || {};
    globalThis.window.getAuthHeaders = () => ({ Authorization: 'Bearer test-token' });
    const src = read('public/js/assistant/api.js');
    webApi = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src));
  }
  return webApi;
}

// The website reads a response with .json(); the app's lib/api.ts reads it
// with .text() (so a non-JSON error body still surfaces); both are served here.
const ok = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) });

/** Captures every fetch a block of code makes, and lets the test script the response. */
function withFetch(responder) {
  const sent = [];
  const prior = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const entry = { url: String(url), method: (opts && opts.method) || 'GET', body: opts && opts.body ? JSON.parse(opts.body) : null };
    sent.push(entry);
    return responder(entry, sent.length);
  };
  return { sent, restore: () => { globalThis.fetch = prior; } };
}
const pathOf = (url) => new URL(url, 'https://example.test').pathname;

describe('requests, matched against the website\'s own', () => {
  test('reading one job hits the path the website hits', async () => {
    const web = await website();
    const webJob = withFetch(() => ok({ success: true, jobId: 'abc-123', status: 'done' }));
    await web.fetchAssistantImageJob('abc-123');
    webJob.restore();
    const appJob = withFetch(() => ok({ jobId: 'abc-123', status: 'done' }));
    await imageJobs.fetchImageJob('abc-123');
    appJob.restore();
    assert.equal(pathOf(webJob.sent[0].url), '/api/clinical-assistant/image/jobs/abc-123');
    assert.equal(pathOf(appJob.sent[0].url), pathOf(webJob.sent[0].url));
    assert.equal(webJob.sent[0].method, 'GET');
    assert.equal(appJob.sent[0].method, 'GET');
    // The list (Images) is retired: the app has no way to ask for it.
    assert.equal(imageJobs.fetchImageJobHistory, undefined);
  });

  test('a job id that does not look like one is never polled — same guard as the website\'s', () => {
    const src = read('public/js/generatedImages.js');
    assert.ok(src.includes("/^[0-9a-f-]{36}$/.test(job.jobId || '')"), "the website's job-id guard moved; validJobId needs the same change");
    const cases = [
      ['aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', true],
      ['not-a-uuid', false],
      ['', false],
      [undefined, false],
      [null, false],
      [12345, false],
      ['aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeee', false], // 35 chars
    ];
    for (const [id, expected] of cases) assert.equal(imageJobs.validJobId(id), expected, JSON.stringify(id));
    assert.deepEqual(imageJobs.trustedJobs([{ jobId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }, { jobId: 'bad' }, {}, null]),
      [{ jobId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }]);
  });
});

describe('polling a job (generatedImages.js renderImageJobs)', () => {
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const JOB = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

  test('polls at once, then every 2s while pending/running, and stops once done', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const steps = [{ status: 'pending' }, { status: 'running' }, { status: 'done', imageUrl: '/api/generated-images/x' }];
    const calls = withFetch((_, n) => ok(steps[Math.min(n - 1, steps.length - 1)]));
    const updates = [];
    imageJobs.pollImageJob(JOB, (job) => updates.push(job));

    await settle();
    assert.equal(calls.sent.length, 1, 'polls immediately, with no initial delay');
    assert.equal(updates[0].status, 'pending');

    t.mock.timers.tick(1999);
    await settle();
    assert.equal(calls.sent.length, 1, 'not yet — under 2s since the last check');

    t.mock.timers.tick(1);
    await settle();
    assert.equal(calls.sent.length, 2, 'exactly 2s after a pending/running check');
    assert.equal(updates[1].status, 'running');

    t.mock.timers.tick(2000);
    await settle();
    assert.equal(calls.sent.length, 3);
    assert.equal(updates[2].status, 'done');

    t.mock.timers.tick(10000);
    await settle();
    assert.equal(calls.sent.length, 3, 'a finished job is never polled again');
    calls.restore();
  });

  test('stops on error, without a further poll', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const calls = withFetch(() => ok({ status: 'error', error: 'Image generation failed' }));
    const updates = [];
    imageJobs.pollImageJob(JOB, (job) => updates.push(job));
    await settle();
    assert.equal(updates[0].status, 'error');
    t.mock.timers.tick(10000);
    await settle();
    assert.equal(calls.sent.length, 1);
    calls.restore();
  });

  test('a failed status check retries after 2.5s, not 2s, and does not report a stop', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const calls = withFetch((_, n) => { if (n === 2) throw new Error('network blip'); return ok({ status: n < 2 ? 'pending' : 'done', imageUrl: '/api/generated-images/x' }); });
    const updates = [];
    imageJobs.pollImageJob(JOB, (job) => updates.push(job));
    await settle();
    assert.equal(calls.sent.length, 1);
    assert.equal(updates.length, 1); // the pending status

    t.mock.timers.tick(2000); // the normal cadence — the retry is not due yet
    await settle();
    assert.equal(calls.sent.length, 2, 'the next check (which will fail) still happens on the normal cadence');
    assert.equal(updates.length, 1, 'a failed check reports nothing — the job itself has not changed');

    t.mock.timers.tick(2499);
    await settle();
    assert.equal(calls.sent.length, 2, 'not yet — under 2.5s since the failed check');

    t.mock.timers.tick(1);
    await settle();
    assert.equal(calls.sent.length, 3);
    assert.equal(updates[1].status, 'done');
    calls.restore();
  });

  test('stop() ends polling, even mid-cycle', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const calls = withFetch(() => ok({ status: 'pending' }));
    const stopPolling = imageJobs.pollImageJob(JOB, () => {});
    await settle();
    assert.equal(calls.sent.length, 1);
    stopPolling();
    t.mock.timers.tick(10000);
    await settle();
    assert.equal(calls.sent.length, 1, 'no poll fires once stopped');
    calls.restore();
  });

  test('a failed status check is retried for as long as the card is up, as the website\'s in-chat poller does', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const calls = withFetch(() => { throw new Error('status endpoint down'); });
    const updates = [];
    imageJobs.pollImageJob(JOB, (job) => updates.push(job));
    await settle();
    // 300 consecutive failures — well past the old universal 240-retry cap —
    // and it must still be ticking, exactly as generatedImages.js's own
    // catch branch (an unconditional setTimeout(poll, 2500), no counter at
    // all) never gives up either.
    for (let i = 0; i < 300; i++) {
      t.mock.timers.tick(2500);
      await settle();
    }
    assert.equal(calls.sent.length, 301, 'still retrying past 300 failed checks ');
    assert.equal(updates.length, 0, 'a failed check never reports an update — the job itself has not changed');
    calls.restore();
  });
});

describe('a reopened saved chat\'s image job ids are validated like the website\'s own', () => {
  test('generatedImages.js\'s UUID-shape guard is applied uniformly, saved-chat ids included', () => {
    const chatScreen = read(path.join('mobile', 'src', 'components', 'chat', 'ChatScreen.tsx'));
    const effect = chatScreen.slice(chatScreen.indexOf('useEffect(() => {\n    const ids = new Set'), chatScreen.indexOf('}, [shown]);'));
    assert.ok(effect.includes('validJobId('), 'the ids-collecting effect should guard every id with validJobId, not just ids fresh off the stream');
  });

  test('validJobId rejects exactly what the website\'s guard rejects — a saved chat can carry anything in its JSON', () => {
    const notUuidShaped = [{ jobId: 'not-a-uuid' }, { jobId: '' }, { jobId: 12345 }, {}, null, { jobId: null }];
    for (const j of notUuidShaped) assert.equal(imageJobs.validJobId(j && j.jobId), false, JSON.stringify(j));
  });
});

describe('a saved chat', () => {
  test('carries imageJobs the way the website\'s restoreSavedChat/autosave does — jobId only', async () => {
    stub('@react-native-async-storage/async-storage', { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } });
    const { saveChat } = require('../src/lib/chats.ts');
    const calls = withFetch(() => ok({ id: 7 }));
    await saveChat({
      messages: [
        { role: 'user', content: 'Draw it' },
        { role: 'assistant', content: 'Here it is.', imageJobs: [{ jobId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }] },
      ],
    });
    calls.restore();
    const body = calls.sent[0].body;
    assert.deepEqual(body.messages[1].imageJobs, [{ jobId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }]);
    assert.equal('imageJobs' in body.messages[0], false, 'a message with no job carries no key at all, as the website leaves it out too');
  });

  test('one opened from the removed Learn mode saves as an ordinary chat, its old follow-up suggestions left behind', async () => {
    stub('@react-native-async-storage/async-storage', { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } });
    const { saveChat } = require('../src/lib/chats.ts');
    const calls = withFetch(() => ok({ id: 8 }));
    await saveChat({
      id: 8,
      messages: [
        { role: 'user', content: 'Why does croup cause stridor?' },
        { role: 'assistant', content: 'Subglottic narrowing.', suggestions: ['What differs in epiglottitis?'] },
      ],
    });
    calls.restore();
    const body = calls.sent[0].body;
    assert.deepEqual(body.messages[1], { role: 'assistant', content: 'Subglottic narrowing.' });
    for (const key of ['learningMode', 'learningSeedTopic', 'learningSeedCategory']) assert.equal(key in body, false, key);
  });
});
