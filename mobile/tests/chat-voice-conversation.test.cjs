// Voice conversation (lib/voiceConversation.ts): what is read aloud is the
// website's speakableText (no markdown, tables, code or citation markers —
// clusters too); the state words are the website's; a 403 from
// /text-to-speech means spoken answers are off for the account.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const v = require('../src/lib/voiceConversation.ts');

test('read aloud without markdown, tables, code or citation markers', () => {
  const out = v.spokenAnswer('## Dose\n**Give 0.6 mg/kg** of dexamethasone [1, 4].\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\ncode\n```\nObserve 2–4 hours [2].');
  assert.equal(/[#*|[\]`]/.test(out), false, out);
  assert.match(out, /Give 0\.6 mg\/kg of dexamethasone\./);
  assert.match(out, /Observe 2–4 hours\./);
});

test('the website\'s words for each state', () => {
  assert.deepEqual(v.VOICE_WORDS, {
    idle: 'Tap to speak', listening: 'Listening…', transcribing: 'Transcribing…', asking: 'Asking…', speaking: 'Speaking…',
    failed: 'Answer failed — tap to speak', unavailable: 'Microphone unavailable', noVoice: 'Voice reply unavailable — tap to speak',
  });
  assert.equal(v.VOICE_SUB.listening, 'Tap the circle when you\'re done');
  assert.equal(v.VOICE_SUB.speaking, 'Tap to interrupt');
  assert.equal(v.SPOKEN_OFF, 'Spoken answers are off for this account — answers appear in the chat.');
});

test('a 403 from /text-to-speech (speech.ts\'s own words) is "spoken answers are off"', () => {
  assert.equal(v.readAloudOff('Read aloud isn\'t on for this account'), true);
  assert.equal(v.readAloudOff('Read aloud failed (500)'), false);
  const speech = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'notekit', 'speech.ts'), 'utf8');
  assert.ok(speech.includes('res.status === 403 ? "Read aloud isn\'t on for this account"'), 'speech.ts\'s 403 message moved; readAloudOff must follow');
});

test('a tap on the circle: start, finish, interrupt, or nothing while it works', () => {
  assert.equal(v.circleTap('idle'), 'start');
  assert.equal(v.circleTap('failed'), 'start');
  assert.equal(v.circleTap('listening'), 'finish');
  assert.equal(v.circleTap('speaking'), 'interrupt');
  assert.equal(v.circleTap('transcribing'), 'none');
  assert.equal(v.circleTap('asking'), 'none');
});

test('it speaks with speech.ts\'s readAloud and a quick mic (useDictation), never its own audio', () => {
  const view = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'chat', 'VoiceConversation.tsx'), 'utf8');
  assert.ok(view.includes('import { readAloud, stopReading } from "@/lib/notekit/speech";'));
  assert.ok(view.includes('await readAloud(spokenAnswer(answer),'));
  assert.ok(view.includes('const dictation = useDictation('));
  assert.equal(/expo-audio|expo-speech/.test(view), false);
});
