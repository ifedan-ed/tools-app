// Approving a computer's sign-in (src/lib/approveSignin.ts): which typed
// text or opened link is a code, read as the server reads it, and that the
// app asks as itself (its session's bearer) at the two addresses.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { codeFrom, shown, readRequest, answerRequest } = require('../src/lib/approveSignin.ts');
const { configure } = require('../src/lib/api.ts');

test('typed codes and the QR\'s link give the code; anything else is not one', () => {
  for (const [text, want] of [
    ['ABCD-2345', 'ABCD2345'], [' abcd 2345 ', 'ABCD2345'], ['abcd2345', 'ABCD2345'],
    ['0oil-1234', '0011' + '1234'], ['pedai://qr/XKX74N6F', 'XKX74N6F'], ['PEDAI://qr/xkx7-4n6f/', 'XKX74N6F'],
  ]) assert.equal(codeFrom(text), want, text);
  for (const text of ['', 'ABCD-234', 'ABCD-23456', 'ABCU2345', 'https://app.pedshub.com/qr#ABCD2345',
    'pedshub://qr/ABCD2345', 'pedai://record?start=1', 'pedai://qr/ABCD2345?x=1', 'javascript:alert(1)']) {
    assert.equal(codeFrom(text), null, text);
  }
  assert.equal(shown('ABCD2345'), 'ABCD-2345');
});

test('reading and answering go to the server with the app\'s own session', async () => {
  const calls = [];
  global.fetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, text: async () => JSON.stringify({ words: 'mint pine', status: 'approved' }) };
  };
  configure('https://tools.test', 'app-token', () => {});
  assert.equal((await readRequest('ABCD2345')).words, 'mint pine');
  await answerRequest('ABCD2345', true);
  assert.deepEqual(calls.map((c) => c.url), ['https://tools.test/api/auth/signin/qr/inspect', 'https://tools.test/api/auth/signin/qr/answer']);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer app-token');
  assert.deepEqual(JSON.parse(calls[1].init.body), { code: 'ABCD2345', approve: true });
});
