// Dictation: record, then the server's transcription, as the website's
// microphones do (/transcribe with the module that asked). The microphone is
// lent out by lib/mic.ts: a dictation (a form's Listen in, Dictate) stops and
// saves the recording going before it starts; a spoken question (or My Notes'
// dictation) is refused while that recording is going ("Finish or pause the
// recording first") and never cuts it. Every one records in mic.ts's
// recordingMode(), as Scribe's Record does: it goes on with the screen locked
// or another app in front.
//
// A dictation asked to survive a kill (`survives`: a form's Dictate and
// Listen in, My Notes' dictation) records on a phone as Scribe does: ADTS in
// the app's documents folder (lib/voice.ts SCRIBE_VOICE, prepareToSurvive),
// noted on the phone before its first sound (lib/liveRecording.ts). Cut off
// by the app being swiped away, killed or crashing — or the phone
// restarting — it is found at the next launch and goes into Scribe's list,
// as a dictation that could not be sent does (its form or unsaved note is
// gone by then). Its note goes once its words are back, or once it is in
// Scribe's list on the phone (lib/dictation.ts transcribeClip). The quick
// microphones (the Assistant's spoken question and Voice conversation,
// Refine's instructions) don't ask for it: a kill still loses theirs.
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { requestRecordingPermissionsAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";

import { newKey } from "@/lib/chats";
import { clipKind, transcribeClip } from "@/lib/dictation";
import {
  clearLive, deleteRecordingFile, excludeLiveFolder, isNotedFile, lengthOf, liveRecordingLost, recoveryDone, saveLive, type LiveRecording,
} from "@/lib/liveRecording";
import { FOREGROUND_ONLY, recordingMode, recordWith, releaseMic, startMic, type MicHolder, type MicUse } from "@/lib/mic";
import { isOnline } from "@/lib/net";
import { prepareToSurvive, VOICE } from "@/lib/voice";

// A dictation recording into the folder that survives a kill: its id, its
// file, and its note on the phone (none: the note could not be written, and
// a kill would lose it, as before).
type Kept = { id: string; uri: string; note: LiveRecording | null };
// What a Stop that stopped the recorder has: the file to send, its length,
// and the dictation's own file and note, for that Stop alone to deal with.
type Stopped = { uri: string | null; ms: number; mine: Kept | null };

/** Records speech, then hands back the server's text. It records until its
 * own Stop (or a newer recording): there is no length cap — it used to stop
 * by itself after 3 minutes (a spoken question), 10 (My Notes' dictation), 15
 * (a form's Dictate) or 30 (Listen in). The server sends a long recording in
 * parts (src/utils/audioParts.js).
 * `use` is "recording" for a visit or a dictation, "quick" for a question
 * (My Notes' dictation leaves it at "quick"). `survives`: a swipe, a kill or
 * a crash doesn't lose it (above). docs/mobile-app.md. */
export function useDictation(onText: (text: string) => void, onError: (message: string) => void,
  { module = "assistant", what = "speaking a question", use = "quick", survives = false }: { module?: string; what?: string; use?: MicUse; survives?: boolean } = {}) {
  const recorder = useAudioRecorder(VOICE);
  const status = useAudioRecorderState(recorder, 250);
  const [state, setState] = useState<"idle" | "recording" | "transcribing">("idle");
  const live = useRef(false);
  const kept = useRef<Kept | null>(null);
  const starting = useRef(false);
  const stopping = useRef<Promise<Stopped> | null>(null);
  const handlers = useRef({ onText, onError });
  useEffect(() => { handlers.current = { onText, onError }; }, [onText, onError]);
  // Stopped by a newer recording starting: what was said is still written
  // down, sent as this one's own Stop sends it (kept on the phone, in
  // Scribe's list, only when that send fails: lib/dictation.ts).
  const handOff = useRef(async () => true);
  const [mic] = useState<MicHolder>(() => ({ use, keeps: false, live: () => live.current, stop: () => handOff.current() }));
  // Going away while it listens. A screen closed in the app (Back): the
  // dictation is dropped, as it always was — and its file deleted, its note
  // let go. Taken down with the app not in front (Android, after a swipe,
  // while its recording service keeps the app alive): the note stays, and the
  // next mount of the app-wide recorder, or the next launch, finds the file
  // as after a kill (components/RecorderProvider.tsx).
  useEffect(() => () => {
    if (live.current) {
      live.current = false;
      const mine = kept.current;
      kept.current = null;
      let stopped: Promise<unknown> = Promise.resolve();
      try { stopped = recorder.stop().catch(() => {}); } catch { /* let go already */ }
      if (mine && AppState.currentState !== "active") liveRecordingLost(mine.id);
      else if (mine) stopped.then(() => { deleteRecordingFile(mine.uri); return clearLive(mine.id); }).catch(() => {});
    }
    releaseMic(mic);
  }, [recorder, mic]);

  const start = async () => {
    if (state !== "idle" || starting.current) return;
    if (!isOnline()) { handlers.current.onError(`You're offline — ${what} needs a connection`); return; }
    starting.current = true;
    // A recording lost to a kill is dealt with first, so its tidy-up never takes this one's file.
    if (survives) await recoveryDone();
    const refused = await startMic(mic, async () => {
      try {
        const granted = await requestRecordingPermissionsAsync();
        if (!granted.granted) { handlers.current.onError("Microphone access is off — allow it in Settings"); return false; }
        // Background recording, as Scribe's Record has (mic.ts,
        // recordingMode): a Listen in goes on hearing the visit with the
        // phone locked or another app in front. Where Android's notification
        // permission is off it can't, and the person is told so.
        const { mode, foregroundOnly } = await recordingMode();
        if (foregroundOnly) handlers.current.onError(FOREGROUND_ONLY);
        await recordWith(mic, mode);
        let lasting = false;
        if (survives) lasting = await prepareToSurvive(recorder, "[Dictation] the");
        else await recorder.prepareToRecordAsync();
        let mine: Kept | null = null;
        if (lasting) {
          excludeLiveFolder();
          mine = { id: newKey(), uri: recorder.uri ?? "", note: null };
          // Noted before a sound is recorded; should the note not save, the dictation goes on as before.
          try {
            mine.note = await saveLive({ id: mine.id, uri: mine.uri, kind: clipKind(module) });
          } catch (e) {
            console.warn("[Dictation] the recording could not be noted on the phone; a kill would lose it", e);
          }
        }
        try {
          recorder.record();
        } catch (e) {
          if (mine) { await clearLive(mine.id).catch(() => {}); deleteRecordingFile(mine.uri); }
          throw e;
        }
        kept.current = mine;
        live.current = true;
        setState("recording");
        return true;
      } catch (e: any) {
        handlers.current.onError(e?.message || "The microphone didn't start");
        return false;
      }
    }).finally(() => { starting.current = false; });
    if (refused) handlers.current.onError(refused);
  };

  // Only the Stop that stops the recorder owns what it recorded — its file,
  // its note on the phone — and sends it. Another while that one is still
  // going (a second tap on Stop: the button shows until the microphone is
  // given back; a newer recording's hand-off; cancel) waits for it and
  // touches nothing, so the note is never let go while the dictation is
  // still being sent, nor the noted file left behind after a media reset.
  const stop = (): Promise<Stopped | null> => {
    if (stopping.current) return stopping.current.then(() => null, () => null);
    if (!live.current) return Promise.resolve(null);
    live.current = false;
    const mine = kept.current;
    kept.current = null;
    const ms = status.durationMillis || 0;
    const going = (async (): Promise<Stopped> => {
      try { await recorder.stop(); } catch { /* stopped already */ }
      await releaseMic(mic);
      const uri = recorder.uri || null;
      const note = mine?.note;
      // An iPhone's media services reset mid-dictation: expo-audio went on to a
      // new file (its handleMediaServicesReset), which a dictation, having no
      // Resume, never records into; what was said is in the noted file.
      if (note && uri && !isNotedFile(uri, note)) {
        deleteRecordingFile(uri);
        return { uri: note.uri, ms: lengthOf(note), mine };
      }
      return { uri, ms, mine };
    })();
    stopping.current = going;
    going.finally(() => { if (stopping.current === going) stopping.current = null; }).catch(() => {});
    return going;
  };

  // Null: another Stop owns it (above), and nothing changes here.
  const deliver = async (stopped: Stopped | null) => {
    if (!stopped) return;
    const { uri, ms, mine } = stopped;
    if (!uri) { await clearLive(mine?.id).catch(() => {}); setState("idle"); return; }
    setState("transcribing");
    try {
      // A failed send keeps the audio in Scribe's list (lib/dictation.ts), and
      // a noted one stays noted until its audio is dealt with there.
      const text = await transcribeClip(uri, module, ms, mine?.id);
      if (text) handlers.current.onText(text);
      else handlers.current.onError("Nothing was heard — try again");
    } catch (e: any) {
      handlers.current.onError(e?.message || "That couldn't be written down");
    } finally {
      setState("idle");
    }
  };

  const finish = async () => deliver(await stop());

  const cancel = async () => {
    const stopped = await stop();
    // A Stop already going owns it, and sends it.
    if (!stopped) return;
    const { uri, mine } = stopped;
    // Thrown away: a file in the folder that survives a kill, and its note, go with it.
    if (mine) { deleteRecordingFile(uri); await clearLive(mine.id).catch(() => {}); }
    setState("idle");
  };

  useEffect(() => {
    handOff.current = async () => { deliver(await stop()); return true; };
  });

  // How loud, 0 to 1, as the recorder's own bar reads it (RecorderProvider):
  // Voice conversation's circle swells with it.
  const level = state === "recording" && status.metering != null ? Math.max(0, Math.min(1, (status.metering + 60) / 60)) : 0;

  return { state, ms: status.durationMillis || 0, level, start, finish, cancel };
}
