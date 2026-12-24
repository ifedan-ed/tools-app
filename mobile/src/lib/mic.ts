// The one owner of the microphone, and of the phone's audio mode with it.
// Only one thing ever records: the app-wide recorder (a visit or a dictation
// started on Scribe), a form's Listen in, a Dictate button, or the
// Assistant's spoken question. Each starts through here and says so when it
// stops; nothing else in the app calls setAudioModeAsync.
//
// It has to be one place because the audio mode is one setting for the whole
// app: on an iPhone, turning recording off once a spoken question is done
// stops every recorder the app has, the visit's too (expo-audio's
// setAudioMode, ios/AudioModule.swift), and Android hands the microphone to
// whichever recorder started last. So:
//  - a new recording (Scribe's Record, Listen in, Dictate) stops the one
//    going and saves it exactly as its own Stop would, then starts: the
//    app-wide recorder's is kept on the phone until it is transcribed, a
//    Listen in or Dictate is sent to be written down;
//  - a quick microphone (the Assistant's spoken question, My Notes'
//    dictation) or Read aloud is refused while a recording is going
//    ("Finish or pause the recording first", RECORDING_GOING) —
//    it never cuts one — and may go while it is paused, in that recording's
//    audio mode;
//  - starting to record stops anything being read aloud, by either voice
//    (the server's, or the phone's own), and records once it has stopped.
// And every recording records the same way, through recordingMode(): it goes
// on with the screen locked or another app in front, Listen in and Dictate
// as much as Scribe's Record.
import { Platform } from "react-native";
import { requestNotificationPermissionsAsync, setAudioModeAsync, type AudioMode } from "expo-audio";

import { setBusy } from "./busy";

export type MicUse = "recording" | "quick";

/** Something that records through the microphone. */
export type MicHolder = {
  /** "recording": a visit or a dictation — a newer one stops and saves it.
   * "quick": a spoken question — it never stops a recording. */
  use: MicUse;
  /** Its Stop keeps the audio on the phone until it is transcribed (the
   * app-wide recorder); a dictation's is sent once, as its Stop sends it. */
  keeps: boolean;
  /** Capturing this moment (a paused recording is not). */
  live(): boolean;
  /** Its own Stop: stops, saves (or transcribes) what it has, and gives the
   * microphone back. False if it couldn't be saved (the person was told). */
  stop(): Promise<boolean>;
};

// What a refused quick microphone or Read aloud is told; the rules are in
// docs/mobile-app.md, "One recording at a time".
export const RECORDING_GOING = "Finish or pause the recording first";
export const SAVED_EARLIER = "Saved the earlier recording; it's being transcribed";
export const SENT_EARLIER = "Stopped the earlier recording; it's being transcribed";

type Held = { holder: MicHolder; mode: Partial<AudioMode> | null };

// A recording (going, or paused) and a spoken question can both be held —
// the question only while the recording is paused — but never both live.
let recording: Held | null = null;
let quick: Held | null = null;
let stopPlayback: (() => unknown) | null = null;
let notice: (message: string) => void = () => {};

// One at a time, from asking to recording: a second tap while the first is
// still saving the recording before it waits for that, rather than racing it.
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  const run = turn.then(fn, fn);
  turn = run.catch(() => {});
  return run;
}

function busy() {
  setBusy("mic", !!(recording || quick));
}

/** RecorderProvider hands over its toast once, on mount, for the one notice
 * that isn't any screen's own: the earlier recording was saved, or sent. */
export function registerMicNotice(show: ((message: string) => void) | null) {
  notice = show ?? (() => {});
}

/** The same toast, for a word from audio that isn't any screen's own: Read
 * aloud telling why the phone's voice took over from the server's. */
export function audioNotice(message: string) {
  notice(message);
}

/** Starts recording: whatever has the microphone is dealt with first (the
 * recording going is stopped and saved, a spoken question finished, reading
 * aloud stopped), then `begin` starts this holder's own recorder — false if
 * it couldn't (it has told the person). Null once recording; otherwise why
 * not, to show the person ("" when they have already been told). */
export function startMic(holder: MicHolder, begin: () => Promise<boolean>): Promise<string | null> {
  return inTurn(async () => {
    if (holder.use === "quick" && recording?.holder.live()) return RECORDING_GOING;
    await stopPlayback?.();
    stopPlayback = null;
    if (quick) {
      await quick.holder.stop();
      quick = null;
    }
    if (holder.use === "recording" && recording) {
      // The same recorder starting again too: its last recording is saved first.
      const earlier = recording.holder;
      if (!(await earlier.stop())) { busy(); return ""; }
      recording = null;
      notice(earlier.keeps ? SAVED_EARLIER : SENT_EARLIER);
    }
    const mine: Held = { holder, mode: null };
    if (holder.use === "recording") recording = mine;
    else quick = mine;
    busy();
    if (await begin().catch(() => false)) return null;
    await releaseMic(holder);
    return "";
  });
}

/** The session has ended and the screens are about to go: a dictation or a spoken question going is
 * stopped and kept, as its own Stop would. The app-wide recorder's recording goes on. */
export function finishDictations(): Promise<void> {
  return inTurn(async () => {
    if (quick) await quick.holder.stop();
    if (recording && !recording.holder.keeps) await recording.holder.stop();
  });
}

/** The audio mode every recorder records in — Scribe's Record, a form's
 * Listen in and Dictate, My Notes' dictation, the Assistant's spoken
 * question: recording allowed, heard with the ringer off, other apps' sound
 * stopped, and kept going with the screen locked or another app in front
 * (background recording, set up in app.json's expo-audio plugin). Without it
 * expo-audio pauses a recorder as the app leaves the screen and records again
 * on return (ios/AudioModule.swift OnAppEntersBackground, Android's
 * AudioModule.kt OnActivityEntersBackground), so what was said meanwhile was
 * never heard. On Android a background recording runs as a service with a
 * notification, which Android 13 and later allow only with notification
 * permission: asked here; refused, the recording still records but pauses
 * outside the app (`foregroundOnly`, for the recorder to say so). */
export async function recordingMode(): Promise<{ mode: Partial<AudioMode>; foregroundOnly: boolean }> {
  let background = true;
  if (Platform.OS === "android") {
    const n = await requestNotificationPermissionsAsync().catch(() => ({ granted: false }));
    background = n.granted;
  }
  return {
    mode: { allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: background, interruptionMode: "doNotMix" },
    foregroundOnly: !background,
  };
}

/** What a recorder says when it can only record with the app in front. */
export const FOREGROUND_ONLY = "Notifications are off for PedsHub Tools, so this recording pauses while the phone is locked or another app is open — keep the app on screen, or allow notifications in Settings";

/** The holder's own audio mode, set as it starts and kept: a paused
 * recording gets it back once a question asked in the pause is done. That
 * question records in the paused recording's mode, not its own: without
 * background recording, expo-audio pauses every recorder as the app leaves
 * the screen and records again on every one not recording as it comes back,
 * the visit the person paused too (ios/AudioModule.swift, AudioModule.kt). */
export async function recordWith(holder: MicHolder, next: Partial<AudioMode>): Promise<void> {
  const mine = recording?.holder === holder ? recording : quick?.holder === holder ? quick : null;
  const mode = mine && mine === quick && recording?.mode ? recording.mode : next;
  if (mine) mine.mode = mode;
  await setAudioModeAsync(mode);
}

/** A paused recording going on again: a question asked in the pause is
 * finished first, and the recording's own audio mode comes back before
 * `begin` records. */
export function resumeMic(holder: MicHolder, begin: () => void): Promise<void> {
  return inTurn(async () => {
    await stopPlayback?.();
    stopPlayback = null;
    if (quick) {
      await quick.holder.stop();
      quick = null;
    }
    if (recording && recording.holder !== holder) return;
    if (!recording) { recording = { holder, mode: null }; busy(); }
    if (recording.mode) await setAudioModeAsync(recording.mode);
    begin();
  });
}

/** Gives the microphone back once the holder has stopped recording. A
 * recording still paused keeps its audio mode (on an iPhone, turning
 * recording off would leave it unable to go on); with nothing left,
 * recording is turned off. */
export async function releaseMic(holder: MicHolder): Promise<void> {
  if (recording?.holder === holder) recording = null;
  else if (quick?.holder === holder) quick = null;
  else return;
  busy();
  try {
    await setAudioModeAsync(recording?.mode ?? quick?.mode ?? { allowsRecording: false, allowsBackgroundRecording: false });
  } catch { /* the next start sets its own */ }
}

/** Read aloud asks before it plays: never over a recording that is going
 * (the voice would be recorded with the visit, and on an iPhone its audio
 * mode would stop it). `stop` is called if a recording starts while it reads;
 * the recording waits for the promise it returns (the phone's own voice
 * stops asynchronously), so no voice goes on into it. */
export function claimPlayback(stop: () => unknown): Promise<string | null> {
  return inTurn(async () => {
    if (recording?.holder.live()) return RECORDING_GOING;
    if (quick) {
      await quick.holder.stop();
      quick = null;
      busy();
    }
    stopPlayback = stop;
    return null;
  });
}

/** The audio mode to play in: a paused recording's own, so it can still go
 * on; otherwise playback only, heard with the ringer off. */
export async function playbackMode(): Promise<void> {
  await setAudioModeAsync(recording?.mode ?? { playsInSilentMode: true, allowsRecording: false });
}

/** Reading aloud ended by itself, or by its own Stop. */
export function endPlayback(stop: () => unknown) {
  if (stopPlayback === stop) stopPlayback = null;
}

/** A plain read, for tests: who has the microphone. */
export function micHolders(): { recording: MicHolder | null; quick: MicHolder | null; playing: boolean } {
  return { recording: recording?.holder ?? null, quick: quick?.holder ?? null, playing: !!stopPlayback };
}
