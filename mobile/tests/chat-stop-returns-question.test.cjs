// Stop: the answer is abandoned, the question and its photos go back in the
// box — ahead of anything typed since, a blank line between — and nothing
// is saved for the turn (the app's rule, now the website's too). The screen
// doing so is held by chat-redesign.spec.js's Stop test in the browser build.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const streams = require('../src/lib/chatStreams.ts');

const photo = { dataBase64: 'AAAA', mimeType: 'image/jpeg' };
const later = { dataBase64: 'BBBB', mimeType: 'image/png' };

test('the store: Stop aborts, forgets the turn, hands the question back, and nothing is saved', async () => {
  streams.resetChatStreams();
  let aborted = false;
  let saved = 0;
  const run = (_p, _h, signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); }));
  streams.startAnswer({ key: 'chat:8', chatId: 8, before: [{ role: 'user', content: 'Earlier' }, { role: 'assistant', content: 'A' }],
    question: { role: 'user', content: 'Rash?', attachments: [photo] }, payload: {}, run, save: async () => { saved++; return { id: 8 }; } });
  const back = streams.stopAnswer('chat:8');
  await new Promise((r) => setImmediate(r));
  assert.equal(aborted, true);
  assert.equal(saved, 0);
  assert.equal(streams.liveFor('chat:8'), null, 'the conversation is as it was before the question');
  assert.deepEqual(back.question, { role: 'user', content: 'Rash?', attachments: [photo] });
  assert.equal(streams.stopAnswer('chat:8'), null, 'nothing left to stop');
});

test('the box: the question first, then what was typed since; its photos ahead of any added since', () => {
  const q = { content: 'Rash?', attachments: [photo] };
  assert.deepEqual(streams.questionBack(q, 'and the dose', [later]), { text: 'Rash?\n\nand the dose', pictures: [photo, later] });
  assert.deepEqual(streams.questionBack(q, '', []), { text: 'Rash?', pictures: [photo] });
  assert.deepEqual(streams.questionBack({ content: 'Plain' }, ' \n ', []), { text: 'Plain', pictures: [] });
});
