// Signing out by choice (or an account disabled) must
// discard whatever the app-wide recorder is doing before anything else is
// cleared. Left running, it would keep recording through the sign-in screen
// and the audio would land in whoever signs in next's list
// (src/lib/session.tsx's forget()).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('session.tsx imports discardRecording from the recorder', () => {
  const session = read('src/lib/session.tsx');
  assert.match(session, /import \{ discardRecording \} from "\.\/recorder";/);
});

test('forget() discards the recorder before the token is removed or any other cleanup runs', () => {
  const session = read('src/lib/session.tsx');
  const start = session.indexOf('const forget = useCallback(');
  const end = session.indexOf('})), []);', start);
  assert.ok(start > -1 && end > -1, 'forget() is found');
  const fn = session.slice(start, end);
  const discardAt = fn.indexOf('await discardRecording();');
  const removeAt = fn.indexOf('await remove("token");');
  const cleanupAt = fn.indexOf('await leave(false);');
  assert.ok(discardAt > -1, 'forget() discards the recorder');
  assert.ok(removeAt > -1 && cleanupAt > -1);
  assert.ok(discardAt < removeAt, 'before the token is forgotten');
  assert.ok(discardAt < cleanupAt, 'and before any other sign-out cleanup (recordings, outbox, cache) runs');
});

test('signOut ends in forget() — so it discards the recording', () => {
  const session = read('src/lib/session.tsx');
  const signOutStart = session.indexOf('const signOut = useCallback');
  const signOutFn = session.slice(signOutStart, session.indexOf('const value = useMemo'));
  assert.match(signOutFn, /await forget\(\);/);
});

test('a session the server ends keeps the recording going, unless the account is disabled', () => {
  const session = read('src/lib/session.tsx');
  const start = session.indexOf('const end = useCallback(');
  const fn = session.slice(start, session.indexOf('}, [forget]);', start));
  assert.doesNotMatch(fn, /discardRecording/);
  assert.match(fn, /why === "disabled" \|\| !id\) \{ forget\(\); return; \}/);
  assert.equal(session.split(', end);').length - 1, 2, 'both the startup read and setSignedIn wire the server\'s word into end()');
});

// A Scribe recording is noted on the phone while it records, so one lost to a
// kill can be found at the next launch (src/lib/liveRecording.ts). Signing out
// lets that note go too, and empties the folder Scribe records into, so
// nothing of the person's is left for the next one's launch to find.
test('sign-out lets the recording note go and empties the folder Scribe records into, after the queue', () => {
  const work = read('src/lib/handover.ts');
  const start = work.indexOf('export async function forgetWork()');
  const fn = work.slice(start, work.indexOf('\n}', start));
  assert.match(read('src/app/_layout.tsx'), /else await forgetWork\(\);/);
  const queueAt = fn.indexOf('await clearRecordings();');
  const liveAt = fn.indexOf('await clearLiveRecording();');
  assert.ok(queueAt > -1 && liveAt > queueAt);
});
