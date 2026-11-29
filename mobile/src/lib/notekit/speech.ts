// Read aloud, as the website's Read button does: the server's voice for the
// text (POST /api/text-to-speech, the person's chosen voice), played here.
// When the server's voice can't be had — no connection, read aloud not on for
// the account, the server failing, its audio not playing — the phone's own
// voice (expo-speech) reads it instead, and the person is always told so and
// why (takeoverNotice). A second tap stops either.
//
// Never over a recording that is going (lib/mic.ts): the voice would be in
// the recording, and on an iPhone turning recording off to play it would
// stop the recording. Either voice plays in the audio mode lib/mic.ts gives
// it (a paused recording's own, so the recording can still go on), and a
// recording starting, or going on again, stops either voice first.
import { Platform } from "react-native";
import { createAudioPlayer, type AudioPlayer } from "expo-audio";
import { File, Paths } from "expo-file-system";

import { authHeaders, serverUrl } from "../api";
import { audioNotice, claimPlayback, endPlayback, playbackMode } from "../mic";
import { isOnline } from "../net";

// expo-speech is in build 6 and later only. It is loaded on first use, inside
// try: on a binary without its native module loading it throws, and Read aloud
// has the server's voice only (as build 5 does), never failing to start.
type SpeechApi = typeof import("expo-speech");
let speechApi: SpeechApi | null | undefined;
function phoneVoice(): SpeechApi | null {
  if (speechApi === undefined) {
    try { speechApi = require("expo-speech") as SpeechApi; } catch { speechApi = null; }
  }
  return speechApi;
}

type Reading = { by: "server"; player: AudioPlayer; file: File } | { by: "phone" };

let current: Reading | null = null;
// The latest Read: one stopped while its voice was still being fetched
// (Stop, another Read, or a recording starting) never plays, by either voice.
let asked = 0;
let interrupt: (() => Promise<unknown>) | null = null;
// The phone's voice stops asynchronously. A new reading waits for it, or the
// stop would land on the new reading instead of the old; so does a recording
// starting (lib/mic.ts), or the voice would go on into it.
let stopping: Promise<unknown> = Promise.resolve();

/** Stop whatever is being read. */
export function stopReading() {
  asked++;
  if (interrupt) { endPlayback(interrupt); interrupt = null; }
  const was = current;
  current = null;
  if (!was) return;
  if (was.by === "phone") {
    stopping = phoneVoice()?.stop().catch(() => {}) ?? Promise.resolve();
    return;
  }
  // Paused first: on a phone remove() only forgets the player, which would
  // go on playing (into a recording starting now, too).
  try { was.player.pause(); } catch { /* gone */ }
  try { was.player.remove(); } catch { /* gone */ }
  try { if (was.file.exists) was.file.delete(); } catch { /* gone */ }
}

/** Read the text aloud; resolves once it has started, calls onEnd when it
 * stops. Throws, saying why, while a recording is going, or when neither
 * voice can read it. */
export async function readAloud(text: string, onEnd: () => void): Promise<void> {
  stopReading();
  const mine = ++asked;
  // Called if a recording starts: the reading stops, and its button with it.
  // The recording waits for what this returns: the phone's voice stopped.
  const stopped = () => {
    if (mine === asked) { stopReading(); onEnd(); }
    return stopping;
  };
  const refused = await claimPlayback(stopped);
  if (refused) throw new Error(refused);
  // Stopped while it asked: its turn is given straight back.
  if (mine !== asked) { endPlayback(stopped); return; }
  interrupt = stopped;
  // The whole text, by either voice: the server reads a long one in parts
  // (src/utils/speechParts.js), the phone's voice in pieces (speechParts).
  // Both read the first 5,000 characters only until 2026-10-09.
  const words = text;

  let serverFailed: unknown;
  let audio: File | null = null;
  if (isOnline()) {
    try { audio = await fetchServerVoice(words); } catch (e) { serverFailed = e; }
  } else {
    serverFailed = new Error("You're offline — reading aloud needs a connection");
  }
  // Stopped (its Stop, another Read, a recording starting) while the server
  // was answering: neither voice reads.
  if (mine !== asked) { discard(audio); return; }

  if (audio) {
    try { await playServerVoice(audio, onEnd, mine); return; } catch (e) { discard(audio); serverFailed = e; }
  }
  try {
    await readOnPhone(words, onEnd, mine);
    // Whenever the phone's voice reads in place of the server's, the person
    // is told, and why: a different voice taking over unannounced is a
    // hidden fallback (it once was, for any failure without a sentence from
    // the server, offline included).
    if (mine === asked) audioNotice(takeoverNotice(serverFailed));
  } catch {
    // Neither voice: why the server's didn't work, as before; the reading
    // gives its turn back (lib/mic.ts) with it.
    if (mine === asked) stopReading();
    throw serverFailed instanceof Error ? serverFailed : new Error("Read aloud failed");
  }
}

/** What the person is told when the phone's voice reads instead of the
 * server's: the server's own sentence when it sent one (a service's cap, a
 * timeout), else what went wrong in plain words. */
export function takeoverNotice(serverFailed: unknown): string {
  const instead = "Reading with the phone's voice instead.";
  if (!isOnline()) return `You're offline. ${instead}`;
  const e = serverFailed as (Error & { fromServer?: boolean; status?: number }) | undefined;
  if (e instanceof Error && (e.fromServer || e.status)) return `${e.message.replace(/[.\s]+$/, "")}. ${instead}`;
  return `The server's voice couldn't be reached or played. ${instead}`;
}

async function fetchServerVoice(text: string): Promise<File> {
  const res = await fetch(`${serverUrl()}/api/text-to-speech`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    // The whole text: the server reads a long one in parts (src/utils/speechParts.js).
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    // The server's own sentence when it sent one (a service's cap, a timeout).
    const said = await Promise.resolve().then(() => res.json()).then((d: { error?: string }) => d?.error, () => undefined);
    throw Object.assign(new Error(res.status === 403 ? "Read aloud isn't on for this account" : said || `Read aloud failed (${res.status})`),
      // status: an answer from the server, so its message names what
      // happened ("Read aloud failed (500)"), unlike a request that never
      // got through.
      { fromServer: res.status !== 403 && !!said, status: res.status });
  }
  const type = res.headers.get("content-type") || "";
  const ext = /wav/.test(type) ? "wav" : /ogg|opus/.test(type) ? "ogg" : /aac|mp4|m4a/.test(type) ? "m4a" : "mp3";
  const bytes = new Uint8Array(await res.arrayBuffer());
  const file = new File(Paths.cache, `read-${Date.now()}.${ext}`);
  file.write(bytes);
  return file;
}

async function playServerVoice(file: File, onEnd: () => void, mine: number) {
  await playbackMode();
  if (mine !== asked) { discard(file); return; }
  // keepAudioSessionActive: on iOS a player that pauses or finishes switches
  // the app's audio session off 0.1 s later, checking only players, never
  // recorders (expo-audio AudioModule.swift deactivateSession). Without it,
  // a recording started right after Read aloud stops could be cut at once.
  const player = createAudioPlayer(file.uri, { keepAudioSessionActive: true });
  try {
    player.addListener("playbackStatusUpdate", (s) => {
      if (s.didJustFinish && mine === asked) { stopReading(); onEnd(); }
    });
    player.play();
  } catch (e) {
    // Its audio won't play: the phone's voice is tried instead.
    try { player.pause(); } catch { /* gone */ }
    try { player.remove(); } catch { /* gone */ }
    throw e;
  }
  current = { by: "server", player, file };
}

function discard(file: File | null) {
  try { if (file?.exists) file.delete(); } catch { /* gone */ }
}

// --- the phone's own voice ----------------------------------------------------

/** How long to wait for the phone's voice to report that it has started
 * before taking it as started (not every Android speech engine reports). */
const START_WAIT = 2000;

async function readOnPhone(text: string, onEnd: () => void, mine: number) {
  const Speech = phoneVoice();
  if (!Speech) throw new Error("No phone voice in this build");
  const parts = speechParts(text, Speech.maxSpeechInputLength);
  if (!parts.length) throw new Error("Nothing to read");
  await stopping;
  if (mine !== asked) return;
  // The server's voice's audio mode (lib/mic.ts): a paused recording's own,
  // or playback heard with the ringer off. expo-speech never sets the audio
  // session itself; on an iPhone it speaks through the app's (below).
  await playbackMode();
  if (mine !== asked) return;

  const reading: Reading = { by: "phone" };
  current = reading;
  let ended = false;
  // Finished, or failed part way: whatever is left of it is stopped, it
  // gives its turn back, and its button goes back to Read. Stopped by
  // stopReading — its Stop, another Read, a recording starting — whoever
  // stopped it has seen to the button.
  const end = () => {
    if (ended) return;
    ended = true;
    if (current !== reading || mine !== asked) return;
    stopReading();
    onEnd();
  };
  const language = phoneVoiceLanguage(undefined, Platform.OS);

  await new Promise<void>((resolve, reject) => {
    let started = false;
    const begin = () => { if (!started) { started = true; resolve(); } };
    const timer = setTimeout(begin, START_WAIT);
    parts.forEach((part, i) => {
      Speech.speak(part, {
        ...(language ? { language } : {}),
        // iOS: the app's own audio session, in the mode lib/mic.ts set, not
        // a separate one the system manages outside it (were that to
        // interrupt the app's session, expo-audio records again, as the
        // interruption ends, on a recording that is paused).
        useApplicationAudioSession: true,
        onStart: () => { clearTimeout(timer); begin(); },
        onDone: i === parts.length - 1 ? end : undefined,
        onStopped: () => { clearTimeout(timer); begin(); end(); },
        onError: (e) => {
          if (started) { end(); return; }
          // It never got going (no voice on this phone): say why the server's
          // voice didn't work instead.
          clearTimeout(timer);
          ended = true;
          if (current === reading) current = null;
          stopping = Speech.stop().catch(() => {});
          reject(e);
        },
      });
    });
  });
}

/** The text in pieces the phone's voice takes (Android's caps one at
 * Speech.maxSpeechInputLength, 4000 characters): split at the last line break
 * or sentence end that keeps a piece at least half full, else between words. */
export function speechParts(text: string, longest: number): string[] {
  const max = Number.isFinite(longest) && longest > 0 ? Math.floor(longest) : Infinity;
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const sentence = Math.max(window.lastIndexOf("\n"), ...[". ", "! ", "? ", "; "].map((p) => { const i = window.lastIndexOf(p); return i < 0 ? -1 : i + 1; }));
    const space = window.lastIndexOf(" ");
    const cut = sentence > max / 2 ? sentence : space > 0 ? space : max;
    const piece = rest.slice(0, cut).trim();
    if (piece) parts.push(piece);
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** Notes are in English. A phone set to English reads them in its own voice
 * (British on a British phone); a phone set to any other language is asked
 * for English — "en" on Android, whose speech engine takes a bare language,
 * "en-US" elsewhere — rather than a French voice reading English. */
export function phoneVoiceLanguage(locale: string | undefined, os: string): string | undefined {
  let tag = locale;
  if (tag === undefined) {
    try { tag = Intl.DateTimeFormat().resolvedOptions().locale; } catch { tag = ""; }
  }
  if (/^en(-|_|$)/i.test(tag || "")) return undefined;
  return os === "android" ? "en" : "en-US";
}
