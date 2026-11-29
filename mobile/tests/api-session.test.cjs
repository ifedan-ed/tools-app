// When the server says this phone's session is over, the app signs out
// (src/lib/api.ts): a 401, and a 403 for a disabled account — an
// administrator's Disable reaches the phone too. Any other 403 is an error.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { api, configure, upload } = require('../src/lib/api.ts');

function answering(status, body) {
  global.fetch = async () => ({ status, ok: status < 400, text: async () => JSON.stringify(body), json: async () => body });
}

test('a 401 and a disabled account sign the phone out; another 403 does not', async () => {
  let signedOut = 0;
  configure('https://example.test', 'token', () => { signedOut += 1; });

  answering(403, { error: 'Account disabled. Contact administrator.', code: 'account_disabled' });
  await assert.rejects(api.get('/auth/me'), { status: 401 });
  assert.equal(signedOut, 1);

  answering(401, { error: 'Session revoked' });
  await assert.rejects(api.get('/auth/me'), { status: 401 });
  assert.equal(signedOut, 2);

  answering(403, { error: 'Admin access required' });
  await assert.rejects(api.get('/admin/users'), { status: 403, message: 'Admin access required' });
  assert.equal(signedOut, 2);
});

// A long recording is transcribed in parts, which takes minutes, and iOS gives
// up on a request silent for 60 s: the upload asks the server to keep the
// connection alive, and an error then comes as 200 with httpStatus in the body.
test('an upload asks for the keepalive, and reads httpStatus in the body as the status', async () => {
  configure('https://example.test', 'token', () => {});
  let sentHeaders = null;
  const answer = (status, body) => { global.fetch = async (url, init) => { sentHeaders = init.headers; return { status, ok: status < 400, json: async () => body }; }; };

  answer(200, { success: true, text: 'the whole visit', parts: 12 });
  assert.deepEqual(await upload('/transcribe', {}), { success: true, text: 'the whole visit', parts: 12 });
  assert.equal(sentHeaders['X-Keepalive-Body'], '1');

  answer(200, { success: false, httpStatus: 502, code: 'TRANSCRIPTION_PART_FAILED', error: 'Part 3 of 12 (minutes 20–30) could not be transcribed: …' });
  await assert.rejects(upload('/transcribe', {}), { status: 502, code: 'TRANSCRIPTION_PART_FAILED', message: /^Part 3 of 12 \(minutes 20–30\)/ });

  answer(200, { success: false, httpStatus: 429, code: 'RATE_LIMITED', error: 'The AI gateway is refusing requests…' });
  await assert.rejects(upload('/transcribe', {}), { status: 429 });

  answer(408, {});
  await assert.rejects(upload('/transcribe', {}), { status: 408, message: 'The upload took too long and was stopped; it will be sent again' });
});

// With the keepalive the 200 goes out before the transcript exists. When the
// connection is cut after it (the server restarted, a proxy reset it), the
// body is only spaces: that is an answer that never came, not "nothing was
// heard", so it is an error the recording queue sends again (5xx → waiting).
test('a keepalive 200 whose JSON never arrived is an error, never an empty transcript', async () => {
  configure('https://example.test', 'token', () => {});
  const cut = (body) => { global.fetch = async () => ({ status: 200, ok: true, json: async () => JSON.parse(body) }); };

  cut('   ');
  await assert.rejects(upload('/transcribe', {}), { status: 502, code: 'INCOMPLETE_ANSWER', message: 'The connection closed before the transcript arrived; it will be sent again' });
  cut('  {"success": tr');
  await assert.rejects(upload('/transcribe', {}), { status: 502, code: 'INCOMPLETE_ANSWER' });
  cut('{}');
  await assert.rejects(upload('/transcribe', {}), { status: 502, code: 'INCOMPLETE_ANSWER' });

  // A whole answer with no words is still a whole answer.
  cut('  {"success": true, "text": "", "backupId": 7}');
  assert.deepEqual(await upload('/transcribe', {}), { success: true, text: '', backupId: 7 });
});

// Scribe's upload reports its progress by XMLHttpRequest (upload's
// onProgress). That way up asks for the keepalive too, and reads its answer
// the same: httpStatus in a 200's body is the status, and a 200 whose JSON
// never arrived is INCOMPLETE_ANSWER, never an empty transcript.
test('the upload with progress (XMLHttpRequest) asks for the keepalive and reads its answer as fetch does', async () => {
  configure('https://example.test', 'token', () => {});
  let headers = {};
  let reply = { status: 200, text: '' };
  global.fetch = async () => { throw new Error('fetch is not used when XMLHttpRequest works'); };
  global.XMLHttpRequest = class {
    constructor() { this.upload = {}; }
    open() {}
    setRequestHeader(k, v) { headers[k] = v; }
    send() {
      this.upload.onprogress?.({ lengthComputable: true, loaded: 10, total: 10 });
      this.status = reply.status;
      this.responseText = reply.text;
      setImmediate(() => this.onload());
    }
  };
  try {
    const seen = [];
    reply = { status: 200, text: '   {"success": true, "text": "the whole visit"}' };
    assert.deepEqual(await upload('/transcribe', {}, { onProgress: (f) => seen.push(f) }), { success: true, text: 'the whole visit' });
    assert.equal(headers['X-Keepalive-Body'], '1');
    assert.deepEqual(seen, [1, 1]);

    reply = { status: 200, text: '  {"success": false, "httpStatus": 502, "code": "TRANSCRIPTION_PART_FAILED", "error": "Part 3 of 12 could not be transcribed", "backupId": 9}' };
    await assert.rejects(upload('/transcribe', {}, { onProgress: () => {} }), (e) => e.status === 502 && e.code === 'TRANSCRIPTION_PART_FAILED' && e.data.backupId === 9);

    reply = { status: 200, text: '     ' };
    await assert.rejects(upload('/transcribe', {}, { onProgress: () => {} }), { status: 502, code: 'INCOMPLETE_ANSWER' });
  } finally {
    delete global.XMLHttpRequest;
  }
});
