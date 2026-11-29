// lib/chatStreams.ts: answers outlive the chat screen. An answer keeps
// streaming when another chat (or a new one) is opened, and is saved into
// its own chat, never the one on screen; the drawer reads which chats are
// still being written; deleting a chat stops its answer; Stop takes the
// question back and saves nothing.
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const streams = require('../src/lib/chatStreams.ts');
const { isBusy } = require('../src/lib/busy.ts');

const tick = () => new Promise((r) => setImmediate(r));

/** A request the test finishes by hand, with the handlers and signal it was given. */
function scriptedRun() {
  const calls = [];
  const run = (payload, handlers, signal) => new Promise((resolve, reject) => {
    calls.push({ payload, handlers, signal, resolve, reject });
    signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  return { run, calls };
}

/** A save the test sees and answers. */
function scriptedSave() {
  const saves = [];
  const save = (messages, chatId) => new Promise((resolve, reject) => saves.push({ messages, chatId, resolve, reject }));
  return { save, saves };
}

const Q = (content, extra = {}) => ({ role: 'user', content, ...extra });

beforeEach(() => streams.resetChatStreams());

test('an answer keeps streaming after another chat is opened, and is saved into its own chat', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  const before = [Q('Earlier'), { role: 'assistant', content: 'Earlier answer' }];
  streams.setViewed({ key: 'chat:5', chatId: 5 });
  streams.startAnswer({ key: 'chat:5', chatId: 5, before, question: Q('Croup dose?'), payload: { message: 'Croup dose?' }, run, save });
  assert.equal(streams.liveFor('chat:5').phase, 'streaming');

  // The person opens chat 9: chat 5's answer goes on, and says so when it is opened again.
  streams.setViewed({ key: 'chat:9', chatId: 9 });
  assert.equal(calls[0].signal.aborted, false);
  assert.equal(streams.liveFor(null, 5).detached, true, 'left while it was being written');

  calls[0].handlers.onSources([{ number: 1, title: 'Nelson' }]);
  calls[0].handlers.onText('Dexamethasone');
  calls[0].resolve({ answer: 'Dexamethasone 0.6 mg/kg [1].', sources: [{ number: 1, title: 'Nelson' }], imageJobs: [] });
  await tick();
  assert.equal(saves.length, 1);
  assert.equal(saves[0].chatId, 5, 'saved into its own chat');
  assert.deepEqual(saves[0].messages.map((m) => m.content), ['Earlier', 'Earlier answer', 'Croup dose?', 'Dexamethasone 0.6 mg/kg [1].']);
  assert.deepEqual(saves[0].messages[3].sources, [{ number: 1, title: 'Nelson' }], 'each answer keeps its own sources');
  saves[0].resolve({ id: 5, title: 'Croup' });
  await tick();
  assert.equal(streams.liveFor('chat:5'), null, 'saved out of sight: let go (the query cache has it)');
});

test('a new chat\'s first answer, left for another chat, is saved as a new chat and gets its id', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  streams.setViewed({ key: 'new:a' });
  streams.startAnswer({ key: 'new:a', before: [], question: Q('First question'), payload: {}, run, save });
  streams.setViewed({ key: 'new:b' }); // ✎ New chat
  // The drawer lists it, with a spinner, though it has no saved row yet.
  const pending = streams.liveAnswers().filter((a) => streams.isAnswering(a) && !a.chatId);
  assert.deepEqual(pending.map((a) => a.question.content), ['First question']);
  calls[0].resolve({ answer: 'Answer', sources: [], imageJobs: [] });
  await tick();
  assert.equal(saves[0].chatId, undefined, 'a new chat: no id to save into yet');
  saves[0].resolve({ id: 41, title: 'First question' });
  await tick();
  assert.equal(streams.liveAnswers().length, 0);
});

test('the drawer\'s spinner: a chat whose answer is streaming or saving, by id', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  streams.startAnswer({ key: 'chat:7', chatId: 7, before: [], question: Q('Q'), payload: {}, run, save });
  const spinning = () => streams.liveAnswers().filter(streams.isAnswering).map((a) => a.chatId);
  assert.deepEqual(spinning(), [7]);
  calls[0].resolve({ answer: 'A', sources: [], imageJobs: [] });
  await tick();
  assert.equal(streams.liveFor(null, 7).phase, 'saving');
  assert.deepEqual(spinning(), [7], 'still spinning while it is saved');
  saves[0].resolve({ id: 7 });
  await tick();
  assert.deepEqual(spinning(), []);
});

test('an answer finished on screen waits for the screen to take it', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  streams.setViewed({ key: 'new:x' });
  streams.startAnswer({ key: 'new:x', before: [], question: Q('Q'), payload: {}, run, save });
  calls[0].resolve({ answer: 'A', sources: [], imageJobs: [{ jobId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' }] });
  await tick();
  saves[0].resolve({ id: 12, title: 'Q' });
  await tick();
  const done = streams.liveFor('new:x');
  assert.equal(done.phase, 'saved');
  assert.equal(done.chatId, 12);
  assert.deepEqual(done.messages[1].imageJobs, [{ jobId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' }]);
  streams.dismissAnswer('new:x');
  assert.equal(streams.liveFor('new:x'), null);
});

test('deleting a chat whose answer is streaming stops it first, and nothing is saved', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  streams.startAnswer({ key: 'chat:3', chatId: 3, before: [], question: Q('Q'), payload: {}, run, save });
  streams.discardChat({ chatId: 3 });
  assert.equal(calls[0].signal.aborted, true, 'the request is aborted');
  assert.equal(streams.liveFor(null, 3), null);
  await tick();
  assert.equal(saves.length, 0);
  assert.equal(isBusy(), false);
});

test('a new chat deleted while its first answer is being saved is deleted once the save lands', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  streams.startAnswer({ key: 'new:z', before: [], question: Q('Q'), payload: {}, run, save });
  calls[0].resolve({ answer: 'A', sources: [], imageJobs: [] });
  await tick();
  const undone = [];
  streams.discardChat({ key: 'new:z' }, (id) => undone.push(id));
  saves[0].resolve({ id: 88 });
  await tick();
  assert.deepEqual(undone, [88]);
  assert.equal(streams.liveFor('new:z'), null);
});

test('Stop: the answer is abandoned and its question comes back, with its photos; nothing is saved', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  const photo = { dataBase64: 'AAAA', mimeType: 'image/jpeg' };
  streams.startAnswer({ key: 'chat:2', chatId: 2, before: [], question: Q('What rash is this?', { attachments: [photo] }), payload: {}, run, save });
  const back = streams.stopAnswer('chat:2');
  assert.equal(back.question.content, 'What rash is this?');
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(streams.liveFor('chat:2'), null);
  await tick();
  assert.equal(saves.length, 0, 'nothing saved for the turn');
  // Into the box: the question first, then anything typed since; its photos ahead of any added since.
  const other = { dataBase64: 'BBBB', mimeType: 'image/png' };
  assert.deepEqual(streams.questionBack(back.question, 'and the dose?', [other]), { text: 'What rash is this?\n\nand the dose?', pictures: [photo, other] });
  assert.deepEqual(streams.questionBack(back.question, '  ', []), { text: 'What rash is this?', pictures: [photo] });
});

test('a failed answer waits for its chat to be shown again, then gives the question back', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  streams.startAnswer({ key: 'chat:4', chatId: 4, before: [], question: Q('Q'), payload: {}, run, save });
  calls[0].reject(new Error('Conversation limit exceeded'));
  await tick();
  const failed = streams.liveFor(null, 4);
  assert.equal(failed.phase, 'failed');
  assert.equal(failed.error, 'Conversation limit exceeded');
  assert.equal(saves.length, 0);
});

test('a save that fails keeps the answer, marked unsaved, with the server\'s reason', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  streams.setViewed({ key: 'chat:6', chatId: 6 });
  streams.startAnswer({ key: 'chat:6', chatId: 6, before: [], question: Q('Q'), payload: {}, run, save });
  calls[0].resolve({ answer: 'A', sources: [], imageJobs: [] });
  await tick();
  saves[0].reject(new Error('Maximum 100 saved chats per user'));
  await tick();
  const kept = streams.liveFor(null, 6);
  assert.equal(kept.phase, 'unsaved');
  assert.equal(kept.messages.length, 2);
  assert.equal(kept.error, 'Maximum 100 saved chats per user');
});

test('the status line: the client\'s words, then the server\'s verbatim; the steps tick as the website\'s do', () => {
  const { run, calls } = scriptedRun();
  streams.startAnswer({ key: 'chat:1', chatId: 1, before: [], question: Q('Q'), payload: {}, run, save: async () => ({ id: 1 }) });
  const now = () => streams.liveFor('chat:1');
  assert.equal(now().status, 'Searching the clinical library…');
  assert.deepEqual(now().steps.map((s) => [s.label, s.state]), [['Analyzing the question', 'active'], ['Searching the clinical library', 'active']]);
  calls[0].handlers.onStatus('Sources checked; preparing answer...');
  assert.equal(now().status, 'Sources checked; preparing answer...');
  calls[0].handlers.onSources([{}, {}, {}, {}]);
  assert.equal(now().status, 'Found 4 sources');
  assert.equal(now().sources.length, 4, 'the sources pill can show at once');
  calls[0].handlers.onStatus('Generating answer...');
  assert.deepEqual(now().steps.map((s) => [s.label, s.state]), [
    ['Analyzing the question', 'done'], ['Searching the clinical library · Found 4 sources', 'done'], ['Writing the answer', 'active'],
  ]);
  calls[0].handlers.onStatus('Generating image…');
  assert.deepEqual(now().steps.slice(-2).map((s) => [s.label, s.state]), [['Writing the answer', 'done'], ['Generating image…', 'active']]);
  calls[0].handlers.onStatus('Connection dropped — finishing the answer…');
  assert.equal(now().status, 'Connection dropped — finishing the answer…');
  assert.equal(streams.foundSources(1), 'Found 1 source');
  streams.stopAnswer('chat:1');
});

test('an answer held out of sight (not saved, or failed) keeps an update waiting until its chat takes it', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  streams.setViewed({ key: 'chat:9', chatId: 9 });
  streams.startAnswer({ key: 'new:held', before: [], question: Q('Amoxicillin dose?'), payload: {}, run, save });
  streams.startAnswer({ key: 'new:fail', before: [], question: Q('Croup dose?'), payload: {}, run, save });
  calls[0].resolve({ answer: 'A', sources: [], imageJobs: [] });
  calls[1].reject(new Error('Request failed'));
  await tick();
  saves[0].reject(new Error('Maximum 100 saved chats per user'));
  await tick();
  assert.equal(streams.liveFor('new:held').phase, 'unsaved');
  assert.equal(streams.liveFor('new:fail').phase, 'failed');
  assert.equal(streams.isHeld(streams.liveFor('new:held')), true);
  assert.equal(streams.isHeld(streams.liveFor('new:fail')), true);
  assert.equal(isBusy(), true, 'a restart would lose them: the update waits');
  streams.dismissAnswer('new:held');
  assert.equal(isBusy(), true);
  streams.dismissAnswer('new:fail');
  assert.equal(isBusy(), false);
});

test('signing out stops every answer, saves none, and keeps nothing for the next person', async () => {
  const { run, calls } = scriptedRun();
  const { save, saves } = scriptedSave();
  streams.setViewed({ key: 'chat:9', chatId: 9 });
  streams.startAnswer({ key: 'new:a', before: [], question: Q('Patient A: amoxicillin dose?'), payload: {}, run, save });
  streams.startAnswer({ key: 'chat:5', chatId: 5, before: [], question: Q('Patient A: croup?'), payload: {}, run, save });
  // chat 5's answer is in and its save is on its way when the person signs out.
  calls[1].resolve({ answer: 'Dexamethasone', sources: [], imageJobs: [] });
  await tick();
  assert.equal(saves.length, 1);
  const before = streams.answersEpoch();

  streams.forgetAllAnswers();
  assert.equal(calls[0].signal.aborted, true, 'the running request is aborted');
  assert.deepEqual(streams.liveAnswers(), [], 'nothing left for the drawer');
  assert.equal(isBusy(), false);
  assert.notEqual(streams.answersEpoch(), before, 'a save landing now leaves the caches alone');

  // The aborted run settles, and the save already on its way lands: neither comes back.
  calls[0].resolve({ answer: 'late', sources: [], imageJobs: [] });
  saves[0].resolve({ id: 5, title: 'Croup' });
  await tick();
  assert.equal(saves.length, 1, 'no save is started after signing out');
  assert.deepEqual(streams.liveAnswers(), []);
});
