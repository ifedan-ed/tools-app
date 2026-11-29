// lib/busy.ts: what's in progress right now, so updateOnReturn (lib/updates.ts)
// never restarts the app out from under it. The recorder registers itself
// (lib/recorder.ts) the moment it leaves idle, with no screen having to ask
// it to; anything else does the same under its own key. The Assistant tab
// is the chat, at "/" (a page updateOnReturn treats as safe), so the chat
// sets five: chat-stream (an answer streaming or saving, in any chat — set
// by lib/chatStreams.ts), chat-draft (text or photos in the box), dictation
// (a spoken question recording or being written down), voice-conversation
// (Voice conversation open) and chat-overlay (a sheet or dialog open).
require('./ts-hook.cjs');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { isBusy, setBusy } = require('../src/lib/busy.ts');
const { pushRecorderState, registerController, resetRecorderState } = require('../src/lib/recorder.ts');

beforeEach(() => {
  registerController(null);
  resetRecorderState(); // also clears the recorder's own "recorder" flag
  setBusy('a', false);
  setBusy('b', false);
  for (const key of ['chat-draft', 'chat-stream', 'dictation', 'voice-conversation', 'chat-overlay']) setBusy(key, false);
});

test('nothing registered: not busy', () => {
  assert.equal(isBusy(), false);
});

test('one key set, then cleared: busy, then not', () => {
  setBusy('a', true);
  assert.equal(isBusy(), true);
  setBusy('a', false);
  assert.equal(isBusy(), false);
});

test('two keys set: both must clear before the app is not busy', () => {
  setBusy('a', true);
  setBusy('b', true);
  setBusy('a', false);
  assert.equal(isBusy(), true, 'b is still set');
  setBusy('b', false);
  assert.equal(isBusy(), false);
});

test('setting the same key busy twice, then clearing once: a set, not a counter', () => {
  setBusy('a', true);
  setBusy('a', true);
  setBusy('a', false);
  assert.equal(isBusy(), false);
});

test('clearing a key that was never set does nothing (idempotent)', () => {
  setBusy('a', false);
  assert.equal(isBusy(), false);
});

test('the recorder registers itself the moment it leaves idle, and clears itself on stop/discard', () => {
  assert.equal(isBusy(), false);
  pushRecorderState({ phase: 'recording', kind: 'encounter', durationMs: 0, level: 0, foregroundOnly: false });
  assert.equal(isBusy(), true);
  pushRecorderState({ phase: 'paused' });
  assert.equal(isBusy(), true, 'paused is still not idle — a restart would still lose it');
  resetRecorderState();
  assert.equal(isBusy(), false);
});

test('the recorder and another key are independent: one clearing does not clear the other', () => {
  setBusy('chat-draft', true);
  pushRecorderState({ phase: 'recording', kind: 'dictation', durationMs: 0, level: 0, foregroundOnly: false });
  resetRecorderState();
  assert.equal(isBusy(), true, 'chat-draft was set independently and is untouched by the recorder going idle');
  setBusy('chat-draft', false);
  assert.equal(isBusy(), false);
});

// Source checks: the chat registers each of its own keys, and clears it again.
const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('the chat registers unsent text or photos as chat-draft (once home-composer), and clears it when both are empty', () => {
  const screen = read('src/components/chat/ChatScreen.tsx');
  assert.match(screen, /import \{ setBusy \} from "@\/lib\/busy";/);
  assert.equal(screen.includes('home-composer'), false, 'the old key is gone');
  // Text: told by the box as it goes from empty to not (no redraw of the screen).
  const heard = screen.slice(screen.indexOf('const onHasText = useCallback('), screen.indexOf('}, [typed]);'));
  assert.match(heard, /setBusy\("chat-draft", has \|\| picturesRef\.current\.length > 0\);/);
  // Photos: as they change; and cleared on unmount.
  const effectStart = screen.indexOf('useEffect(() => {\n    setBusy("chat-draft"');
  assert.ok(effectStart > -1, 'the effect registering chat-draft exists');
  const marker = '}, [typed, pictures]);';
  const effect = screen.slice(effectStart, screen.indexOf(marker, effectStart) + marker.length);
  assert.match(effect, /setBusy\("chat-draft", typed\.get\(\) \|\| pictures\.length > 0\)/);
  assert.match(effect, /return \(\) => setBusy\("chat-draft", false\);/, 'cleared on unmount too');
  // The text itself stays in the Composer, so typing never redraws the page:
  // the page hears only whether there is any (trimmed), as it changes.
  assert.match(screen, /<Composer\s+ref=\{composer\}\s+onHasText=\{onHasText\}/);
  const composer = read('src/components/Composer.tsx');
  assert.ok(composer.includes('const hasText = !!value.trim();'));
  assert.ok(composer.includes('useEffect(() => { onHasText?.(hasText); }, [hasText, onHasText]);'), 'told on empty/non-empty changes, not per keystroke');
});

test('a sheet or dialog open over the chat is chat-overlay; Voice conversation is voice-conversation; a spoken question is dictation', () => {
  const screen = read('src/components/chat/ChatScreen.tsx');
  assert.match(screen, /setBusy\("chat-overlay", overlayOpen\);\n    return \(\) => setBusy\("chat-overlay", false\);/);
  assert.match(screen, /setBusy\("voice-conversation", voiceOpen\);\n    return \(\) => setBusy\("voice-conversation", false\);/);
  const composer = read('src/components/Composer.tsx');
  assert.match(composer, /setBusy\("dictation", dictation\.state !== "idle"\);\n    return \(\) => setBusy\("dictation", false\);/);
});

test('an answer streaming or being saved, in any chat, is chat-stream — set by the stream store, open or not', async () => {
  const streams = require('../src/lib/chatStreams.ts');
  streams.resetChatStreams();
  let finish;
  const run = () => new Promise((done) => { finish = done; });
  let saved;
  const save = () => new Promise((done) => { saved = done; });
  streams.startAnswer({ key: 'new:a', before: [], question: { role: 'user', content: 'Q' }, payload: {}, run, save });
  assert.equal(isBusy(), true, 'streaming');
  streams.setViewed({ key: 'chat:9', chatId: 9 }); // the screen moved on: still busy
  assert.equal(isBusy(), true);
  finish({ answer: 'A', sources: [], imageJobs: [] });
  await new Promise((r) => setImmediate(r));
  assert.equal(isBusy(), true, 'saving');
  saved({ id: 5 });
  await new Promise((r) => setImmediate(r));
  assert.equal(isBusy(), false, 'saved in the background: nothing left to lose');
  streams.resetChatStreams();
});
