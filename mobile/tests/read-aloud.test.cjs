// Read aloud (src/lib/notekit/speech.ts): the server's voice when it can be
// had; the phone's own voice (expo-speech) when it can't — offline, read
// aloud not on for the account, the server failing — always with a notice
// saying so and why; and a second tap stops
// either. Never over a recording that is going (src/lib/mic.ts, the real
// one here): the person is told to finish or pause it, nothing is fetched
// or spoken and the audio mode is not touched. While a recording is paused
// either voice reads in that recording's own audio mode, so it can go on;
// and a recording starting, or going on again, stops either voice first —
// the phone's voice heard to stop before anything records.
require('./ts-hook.cjs');
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('react-native', { Platform: { OS: 'ios' } });

// expo-audio: the audio mode and the player, counted. A player's remove()
// only forgets it: on a phone it plays on until paused.
const audio = { modes: [], players: [], mode: {} };
stub('expo-audio', {
  setAudioModeAsync: async (mode) => { audio.modes.push(mode); audio.mode = mode; },
  createAudioPlayer: (uri) => {
    const listeners = [];
    const player = {
      uri, playing: false, removed: false, log: [],
      addListener: (_e, fn) => { listeners.push(fn); },
      play() { this.playing = true; this.log.push('play'); },
      pause() { this.playing = false; this.log.push('pause'); },
      remove() { this.removed = true; this.log.push('remove'); },
      finish() { this.playing = false; listeners.forEach((fn) => fn({ didJustFinish: true })); },
    };
    audio.players.push(player);
    return player;
  },
});
class File {
  constructor(where, name) { this.uri = name ? `${where.uri}${name}` : where; this.exists = true; }
  write() {}
  delete() { this.exists = false; }
}
stub('expo-file-system', { File, Paths: { cache: { uri: 'file:///app/Caches/' } } });

// expo-speech: what the phone's voice was asked to say, and a voice that
// starts (or fails) on the next tick, as the native one reports. Its stop is
// asynchronous, as on a phone: the voice goes quiet a tick after stop().
const phone = { spoken: [], stops: 0, fails: false, silentStart: false, pending: [], speaking: false };
stub('expo-speech', {
  __esModule: true,
  maxSpeechInputLength: 4000,
  speak: (text, opts) => {
    phone.spoken.push({ text, opts });
    phone.pending.push(opts);
    if (!phone.fails) phone.speaking = true;
    setImmediate(() => {
      if (phone.fails) opts.onError?.(new Error('No voice'));
      else if (!phone.silentStart) opts.onStart?.();
    });
  },
  stop: () => {
    phone.stops++;
    return new Promise((resolve) => setImmediate(() => {
      phone.speaking = false;
      const was = phone.pending.splice(0);
      was.forEach((o) => o.onStopped?.());
      resolve();
    }));
  },
});
const finishSpeaking = () => { phone.speaking = false; const was = phone.pending.splice(0); was.forEach((o) => o.onDone?.()); };
const voiceHeard = () => phone.speaking || audio.players.some((p) => p.playing);

let online = true;
stub(path.join(__dirname, '../src/lib/net.ts'), { isOnline: () => online });

const { configure } = require('../src/lib/api.ts');
configure('https://example.test', 'test-token', () => {});

// The server's /api/text-to-speech: an answer, or a hold until released.
let tts = { status: 200 };
let fetches = 0;
let hold = null;
global.fetch = async () => {
  fetches++;
  if (hold) await hold.promise;
  if (tts.throws) throw new TypeError('Network request failed');
  return {
    ok: tts.status < 400, status: tts.status,
    headers: { get: () => 'audio/mpeg' },
    arrayBuffer: async () => new ArrayBuffer(8),
    json: async () => (tts.error ? { error: tts.error } : {}),
  };
};
const holdServer = () => { let release; const promise = new Promise((r) => { release = r; }); hold = { promise, release }; return () => { hold = null; release(); }; };

const { startMic, resumeMic, recordWith, releaseMic, micHolders, RECORDING_GOING, registerMicNotice } = require('../src/lib/mic.ts');
const { readAloud, stopReading, speechParts, phoneVoiceLanguage } = require('../src/lib/notekit/speech.ts');
const tick = () => new Promise((resolve) => setImmediate(resolve));
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };

// RecorderProvider's audio mode for a visit, on an iPhone.
const VISIT = { allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: true, interruptionMode: 'doNotMix' };

/** A recording holding the microphone through lib/mic.ts, as the app's
 * recorder or a Listen in does: `overVoice` if it started (or went on)
 * recording while a voice was still being heard. */
async function startRecording() {
  const rec = { live: false, overVoice: false, stopped: false };
  rec.holder = { use: 'recording', keeps: true, live: () => rec.live, stop: async () => { rec.live = false; rec.stopped = true; return true; } };
  const refused = await startMic(rec.holder, async () => {
    await recordWith(rec.holder, VISIT);
    rec.overVoice = rec.overVoice || voiceHeard();
    rec.live = true;
    return true;
  });
  assert.equal(refused, null);
  rec.pause = () => { rec.live = false; };
  rec.resume = () => resumeMic(rec.holder, () => { rec.overVoice = rec.overVoice || voiceHeard(); rec.live = true; });
  return rec;
}

beforeEach(async () => {
  stopReading();
  await settle();
  const held = micHolders();
  if (held.quick) await releaseMic(held.quick);
  if (held.recording) await releaseMic(held.recording);
  audio.modes.length = 0;
  audio.players.length = 0;
  audio.mode = {};
  phone.spoken.length = 0;
  phone.pending.length = 0;
  phone.stops = 0;
  phone.fails = false;
  phone.silentStart = false;
  phone.speaking = false;
  online = true;
  tts = { status: 200 };
  fetches = 0;
  hold = null;
});

describe('which voice reads', () => {
  test('the server answers: its voice plays, the phone\'s says nothing', async () => {
    let ended = 0;
    await readAloud('Well child, 4 years.', () => { ended++; });
    assert.equal(fetches, 1);
    assert.equal(audio.players.length, 1);
    assert.equal(audio.players[0].playing, true);
    assert.equal(phone.spoken.length, 0);
    assert.deepEqual(audio.mode, { playsInSilentMode: true, allowsRecording: false });
    audio.players[0].finish();
    assert.equal(ended, 1);
    assert.equal(micHolders().playing, false, 'finished, it no longer holds a turn');
  });

  for (const [why, setup] of [
    ['the server failing (500)', () => { tts = { status: 500 }; }],
    ['read aloud not on for the account (403)', () => { tts = { status: 403 }; }],
    ['the request not getting through', () => { tts = { throws: true }; }],
  ]) {
    test(`${why}: the phone's own voice reads the same text`, async () => {
      setup();
      let ended = 0;
      await readAloud('Febrile infant, 6 weeks.', () => { ended++; });
      assert.equal(audio.players.length, 0);
      assert.deepEqual(phone.spoken.map((s) => s.text), ['Febrile infant, 6 weeks.']);
      assert.deepEqual(audio.modes, [{ playsInSilentMode: true, allowsRecording: false }], 'heard with the ringer off, as the server voice is, in lib/mic.ts\'s playback mode');
      assert.equal(phone.spoken[0].opts.useApplicationAudioSession, true, 'iOS: through the app\'s own audio session, never a separate one');
      assert.equal(micHolders().playing, true);
      assert.equal(ended, 0);
      finishSpeaking();
      assert.equal(ended, 1);
      assert.equal(micHolders().playing, false, 'finished, it no longer holds a turn');
    });
  }

  test('the server\'s audio won\'t play: the phone\'s voice reads instead, and the player is let go', async () => {
    const expoAudio = require('expo-audio');
    const create = expoAudio.createAudioPlayer;
    let made = null;
    expoAudio.createAudioPlayer = (uri) => { made = create(uri); made.play = () => { throw new Error('Cannot play'); }; return made; };
    try {
      await readAloud('Unplayable.', () => {});
    } finally {
      expoAudio.createAudioPlayer = create;
    }
    assert.deepEqual(phone.spoken.map((s) => s.text), ['Unplayable.']);
    assert.equal(made.removed, true);
    assert.equal(made.playing, false);
  });

  test('offline: straight to the phone\'s voice, without waiting on the server', async () => {
    online = false;
    await readAloud('Offline note.', () => {});
    assert.equal(fetches, 0);
    assert.deepEqual(phone.spoken.map((s) => s.text), ['Offline note.']);
  });

  test('neither voice: the reason the server\'s didn\'t work, as the toast said before, and the turn is given back', async () => {
    tts = { status: 500 };
    phone.fails = true;
    await assert.rejects(readAloud('Nothing reads this.', () => {}), /Read aloud failed \(500\)/);
    assert.equal(micHolders().playing, false);
    tts = { status: 403 };
    await assert.rejects(readAloud('Nor this.', () => {}), /Read aloud isn't on for this account/);
    assert.equal(micHolders().playing, false);
    online = false;
    await assert.rejects(readAloud('Nor offline.', () => {}), /You're offline/);
    assert.equal(micHolders().playing, false);
  });

  test('a phone voice that never reports starting still counts as reading', async () => {
    tts = { status: 500 };
    phone.silentStart = true;
    const t = Date.now();
    await readAloud('Quiet engine.', () => {});
    assert.ok(Date.now() - t >= 1500, 'waited briefly for it');
    assert.equal(phone.spoken.length, 1);
  });
});

describe('a second tap stops it', () => {
  test('the phone\'s voice stops on the second tap', async () => {
    tts = { status: 500 };
    let ended = 0;
    await readAloud('Long assessment.', () => { ended++; });
    stopReading();
    await tick();
    assert.equal(phone.stops, 1);
    assert.equal(phone.speaking, false);
    // The button's own state is already off: it isn't ended a second time.
    assert.equal(ended, 0);
    assert.equal(micHolders().playing, false);
  });

  test('the server\'s voice stops on the second tap: paused, then let go', async () => {
    await readAloud('Server reads this.', () => {});
    stopReading();
    assert.equal(audio.players[0].playing, false);
    assert.deepEqual(audio.players[0].log, ['play', 'pause', 'remove'], 'paused before remove(), which alone would leave it playing');
    assert.equal(micHolders().playing, false);
  });

  test('stopped while the server was still answering: nothing plays afterwards', async () => {
    const release = holdServer();
    let ended = 0;
    const reading = readAloud('Too late.', () => { ended++; });
    await tick();
    stopReading();
    release();
    await reading;
    assert.equal(audio.players.length, 0);
    assert.equal(phone.spoken.length, 0);
    assert.equal(ended, 0);
  });

  test('stopped while the server was answering with a failure: the phone\'s voice doesn\'t take over', async () => {
    tts = { status: 500 };
    const release = holdServer();
    const reading = readAloud('Too late.', () => {});
    await tick();
    stopReading();
    release();
    await reading;
    assert.equal(phone.spoken.length, 0);
  });

  test('Read again on another note: the first stops and the new one reads', async () => {
    tts = { status: 500 };
    await readAloud('First.', () => {});
    await readAloud('Second.', () => {});
    assert.equal(phone.stops, 1);
    assert.deepEqual(phone.spoken.map((s) => s.text), ['First.', 'Second.']);
    assert.equal(phone.speaking, true, 'the stop landed on the first, not the second');
  });
});

describe('never over a recording that is going (lib/mic.ts)', () => {
  for (const [voice, setup] of [
    ['the server\'s voice', () => {}],
    ['the phone\'s voice, the server failing', () => { tts = { status: 500 }; }],
    ['the phone\'s voice, offline', () => { online = false; }],
  ]) {
    test(`${voice}: told to finish or pause it first; nothing fetched or spoken, the audio mode not touched`, async () => {
      setup();
      const rec = await startRecording();
      const modes = audio.modes.length;
      await assert.rejects(readAloud('Not now.', () => {}), { message: RECORDING_GOING });
      assert.equal(RECORDING_GOING, 'Finish or pause the recording first');
      assert.equal(fetches, 0);
      assert.equal(audio.modes.length, modes);
      assert.equal(audio.players.length, 0);
      assert.equal(phone.spoken.length, 0);
      assert.equal(rec.live, true);
      assert.equal(rec.stopped, false);
      assert.equal(micHolders().playing, false);
    });
  }

  for (const [voice, setup] of [
    ['the server\'s voice', () => {}],
    ['the phone\'s voice', () => { tts = { status: 500 }; }],
  ]) {
    test(`paused: ${voice} reads in the recording's own audio mode, so it can go on`, async () => {
      setup();
      const rec = await startRecording();
      rec.pause();
      const modes = audio.modes.length;
      await readAloud('While paused.', () => {});
      assert.equal(voiceHeard(), true);
      assert.deepEqual(audio.modes.slice(modes), [VISIT], 'recording stays allowed: nothing turns it off');
      assert.equal(rec.stopped, false);
    });
  }

  for (const [voice, setup] of [
    ['the server\'s voice', () => {}],
    ['the phone\'s voice', () => { tts = { status: 500 }; }],
  ]) {
    test(`a recording starting while the server is answering: ${voice} never plays, and the button goes back`, async () => {
      setup();
      const release = holdServer();
      let ended = 0;
      const reading = readAloud('Started meanwhile.', () => { ended++; });
      await tick();
      const modes = audio.modes.length;
      const rec = await startRecording();
      assert.equal(ended, 1);
      release();
      await reading;
      await settle();
      assert.equal(audio.players.length, 0);
      assert.equal(phone.spoken.length, 0);
      assert.deepEqual(audio.modes.slice(modes), [VISIT], 'only the recording\'s mode: the reading set none after it');
      assert.equal(rec.overVoice, false);
      assert.equal(ended, 1);
    });
  }

  test('a recording starting while the server\'s voice plays: paused before anything records', async () => {
    let ended = 0;
    await readAloud('Server voice.', () => { ended++; });
    const rec = await startRecording();
    assert.equal(rec.overVoice, false);
    assert.deepEqual(audio.players[0].log, ['play', 'pause', 'remove']);
    assert.equal(ended, 1, 'its button goes back to Read');
  });

  test('a recording starting while the phone\'s voice reads: Speech.stop(), and the voice quiet before anything records', async () => {
    tts = { status: 500 };
    let ended = 0;
    await readAloud('Phone voice.', () => { ended++; });
    assert.equal(phone.speaking, true);
    const rec = await startRecording();
    assert.equal(phone.stops, 1);
    assert.equal(rec.overVoice, false, 'the recording waited for the voice to stop');
    assert.equal(rec.live, true);
    assert.equal(ended, 1, 'its button goes back to Read, once');
    await settle();
    assert.equal(ended, 1);
    assert.equal(micHolders().playing, false);
  });

  test('a long note read in pieces: a recording starting stops every piece left', async () => {
    tts = { status: 500 };
    const note = 'The child is well appearing and interactive. '.repeat(110).trim();
    await readAloud(note, () => {});
    assert.ok(phone.pending.length >= 2);
    const rec = await startRecording();
    assert.equal(phone.pending.length, 0);
    assert.equal(rec.overVoice, false);
  });

  test('Resume while the phone\'s voice reads in the pause: the voice stops before the recording goes on', async () => {
    tts = { status: 500 };
    const rec = await startRecording();
    rec.pause();
    let ended = 0;
    await readAloud('Read in the pause.', () => { ended++; });
    assert.equal(phone.speaking, true);
    await rec.resume();
    assert.equal(phone.stops, 1);
    assert.equal(rec.live, true);
    assert.equal(rec.overVoice, false);
    assert.equal(ended, 1);
  });
});

describe('long notes and the phone\'s language', () => {
  test('a note longer than Android takes at once is read in pieces, ended only after the last', async () => {
    tts = { status: 500 };
    const sentence = 'The child is well appearing and interactive. ';
    const note = sentence.repeat(110).trim(); // ~4,900 characters
    let ended = 0;
    await readAloud(note, () => { ended++; });
    assert.ok(phone.spoken.length >= 2);
    assert.ok(phone.spoken.every((s) => s.text.length <= 4000));
    assert.equal(phone.spoken.map((s) => s.text).join(' '), note);
    // Only the last piece ends the reading.
    phone.pending.slice(0, -1).forEach((o) => o.onDone?.());
    assert.equal(ended, 0);
    phone.pending.at(-1).onDone();
    assert.equal(ended, 1);
  });

  test('a piece failing part way: the pieces left are stopped too, so nothing reads on once the button says Read', async () => {
    tts = { status: 500 };
    const note = 'The child is well appearing and interactive. '.repeat(110).trim();
    let ended = 0;
    await readAloud(note, () => { ended++; });
    assert.ok(phone.pending.length >= 2);
    phone.pending[0].onError(new Error('Engine stopped'));
    assert.equal(ended, 1);
    await tick();
    assert.equal(phone.stops, 1);
    assert.equal(phone.pending.length, 0);
    assert.equal(phone.speaking, false);
    assert.equal(micHolders().playing, false);
    assert.equal(ended, 1);
  });

  test('a long note is read whole by the phone\'s voice too, in pieces: nothing is cut (it stopped at 5,000 until 2026-10-09)', async () => {
    tts = { status: 500 };
    const note = 'x '.repeat(4000).trim(); // 7,999 characters
    await readAloud(note, () => {});
    assert.equal(phone.spoken.map((s) => s.text).join(' '), note);
    assert.ok(phone.spoken.length >= 2, 'in pieces');
  });

  test('the phone\'s voice never takes over unannounced: the server\'s reason, its status, a request that failed, offline', async () => {
    const notices = [];
    registerMicNotice((m) => notices.push(m));
    const instead = 'Reading with the phone\'s voice instead.';
    try {
      tts = { status: 429, error: 'The voice service is refusing requests for now (RATE_LIMITED).' };
      await readAloud('Mild fever since Monday.', () => {});
      assert.equal(phone.spoken.map((s) => s.text).join(' '), 'Mild fever since Monday.');
      assert.deepEqual(notices, [`The voice service is refusing requests for now (RATE_LIMITED). ${instead}`]);
      stopReading();
      await tick();
      tts = { status: 500 };
      await readAloud('Eating well.', () => {});
      assert.equal(notices[1], `Read aloud failed (500). ${instead}`, 'no sentence from the server: its status is said');
      stopReading();
      await tick();
      tts = { throws: true };
      await readAloud('No rash.', () => {});
      assert.equal(notices[2], `The server's voice couldn't be reached or played. ${instead}`);
      stopReading();
      await tick();
      online = false;
      await readAloud('Offline note.', () => {});
      assert.equal(notices[3], `You're offline. ${instead}`);
      assert.equal(notices.length, 4);
    } finally {
      stopReading();
      registerMicNotice(null);
    }
  });

  test('the server\'s voice playing says nothing', async () => {
    const notices = [];
    registerMicNotice((m) => notices.push(m));
    try {
      await readAloud('Well child.', () => {});
      assert.equal(audio.players.length, 1);
      assert.deepEqual(notices, []);
    } finally {
      stopReading();
      registerMicNotice(null);
    }
  });

  test('pieces break at a sentence or a line, never mid-word', () => {
    const parts = speechParts('Mild fever since Monday. Eating well. No rash.\nLungs clear on exam today, ears normal bilaterally.', 40);
    assert.deepEqual(parts, ['Mild fever since Monday. Eating well.', 'No rash.\nLungs clear on exam today,', 'ears normal bilaterally.']);
    assert.deepEqual(speechParts('Supercalifragilistic', 8), ['Supercal', 'ifragili', 'stic'], 'a word longer than a piece is the only thing cut');
    assert.deepEqual(speechParts('Short.', 4000), ['Short.']);
    assert.deepEqual(speechParts('No limit at all.', Number.MAX_VALUE), ['No limit at all.']);
    assert.deepEqual(speechParts('   ', 4000), []);
  });

  test('an English phone uses its own voice; any other language is asked for English', () => {
    assert.equal(phoneVoiceLanguage('en-GB', 'ios'), undefined);
    assert.equal(phoneVoiceLanguage('en-US', 'android'), undefined);
    assert.equal(phoneVoiceLanguage('fr-FR', 'ios'), 'en-US');
    assert.equal(phoneVoiceLanguage('es-MX', 'android'), 'en');
    assert.equal(phoneVoiceLanguage('', 'ios'), 'en-US');
  });
});
