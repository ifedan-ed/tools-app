// The app's one recorder, mounted once above every screen (app/_layout.tsx)
// so it keeps going while the person moves anywhere else in the app, while
// the phone is locked, or while another app is in front — the background
// audio mode is set up in app.json (expo-audio's enableBackgroundRecording).
// Renders nothing: it just records and publishes what it's doing to
// src/lib/recorder.ts, which the now-recording bar and the note's page read. The
// microphone itself is lent to it by src/lib/mic.ts, as to every other
// recorder in the app, so starting here stops and saves whatever else was
// recording, and nothing else can cut this recording short.
//
// Each recording carries the Scribe note it was started for and where its
// words go there (lib/recorder.ts RecordingFor), saved with the audio, so
// the transcript lands there however long it takes. A pause the person
// didn't tap — a phone call, Siri, another app's audio — is published as
// `interrupted` ("Paused by a call"); Resume goes on as after any pause.
//
// A recording the app is swiped away, killed or crashes during — or the
// phone restarts during — is not lost: on the phone, Scribe records ADTS
// (lib/voice.ts SCRIBE_VOICE), noted as it starts (lib/liveRecording.ts), and
// at the next launch, once sign-in has been read, that recording is put in
// the queue as if Stop had been tapped then ("Saved the earlier recording;
// it's being transcribed"). A new recording waits for that first. The
// dictations that survive a kill (lib/useDictation.ts `survives`) are found
// here too, and go into Scribe's list as a dictation that could not be sent
// does. A recording a kill would still lose — the phone refused that
// format, or the note could not be written — is published as `lostIfKilled`,
// and the recorder card then says so in the words it always used.
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { requestRecordingPermissionsAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";

import { newKey } from "@/lib/chats";
import {
  clearLive, deleteRecordingFile, excludeLiveFolder, isNotedFile, lengthOf, liveRecordingLost, queueNoted, recoverInterrupted,
  recoveryDone, saveLive, type LiveRecording,
} from "@/lib/liveRecording";
import {
  recordingMode, recordWith, registerMicNotice, releaseMic, resumeMic, SAVED_EARLIER, startMic, type MicHolder,
} from "@/lib/mic";
import { addRecording, queueSaved, type Kind, type NoteType } from "@/lib/recordings";
import {
  pushRecorderState, registerController, resetRecorderState, type RecorderPhase, type RecordingFor,
} from "@/lib/recorder";
import { prepareToSurvive, VOICE } from "@/lib/voice";
import { useToast } from "./ui";

// 50 minutes: a warning at 45 ("45 minutes — the recording stops at 50"), a
// stop at 50 — a limit the owner keeps (docs/limits.md, "Limits the owner
// keeps"). The now-recording bar counts down the last five minutes from the
// same numbers (NowRecordingBar.tsx). VOICE is about 29 MB an hour; the server
// would send a longer file in parts (src/utils/audioParts.js), but the app's
// recording stops here as it always did.
const WARN_AT = 45 * 60_000;
const STOP_AT = 50 * 60_000;
const KEEP_AWAKE = "pedai-recording";

/** `ready`, `signedIn`: the session (lib/session.tsx), read by app/_layout.tsx — a lost recording
 * is looked for once sign-in has been read, and deleted if nobody is signed in and nobody's work is
 * kept for their next sign-in (lib/kept.ts). */
export function RecorderProvider({ ready = false, signedIn = false }: { ready?: boolean; signedIn?: boolean } = {}) {
  const toast = useToast();
  // Made with VOICE, as always, so the app starts whatever a phone makes of
  // Scribe's own format; each recording is prepared with SCRIBE_VOICE (start).
  const recorder = useAudioRecorder(VOICE);
  const state = useAudioRecorderState(recorder, 250);
  const phase = useRef<RecorderPhase>("idle");
  const kind = useRef<Kind | null>(null);
  const noteType = useRef<NoteType | null>(null);
  const forNote = useRef<RecordingFor>({});
  // Paused by a tap (the bar's or the page's Pause); any other pause is the phone's.
  const userPaused = useRef(false);
  const interrupted = useRef(false);
  const warned = useRef(false);
  const foregroundOnly = useRef(false);
  const stopping = useRef<Promise<string | undefined> | null>(null);
  // The recorder's native clock resets at Stop. Keep both the closed file
  // and its duration until it reaches the queue or is explicitly discarded.
  const closedFile = useRef<{ uri: string; ms: number; at: number } | null>(null);
  // The recording's id, from its start: the note on the phone carries it, so
  // one found after a kill is the same recording, never queued twice.
  const recId = useRef<string | null>(null);
  // The note of the file being recorded into (none: a kill would lose it), and
  // the noted files this recording went on from (an iPhone's media services
  // reset: followFile), queued before it at Stop.
  const noted = useRef<LiveRecording | null>(null);
  const parts = useRef<LiveRecording[]>([]);
  // How this recorder holds the microphone (lib/mic.ts): its Stop is the
  // one the compact bar's Stop button runs, saving and queueing the audio.
  const save = useRef<() => Promise<string | undefined>>(async () => undefined);
  const [mic] = useState<MicHolder>(() => ({
    use: "recording",
    keeps: true,
    live: () => phase.current === "recording",
    stop: async () => phase.current === "idle" || (await save.current()) !== undefined,
  }));

  const level = state.metering != null ? Math.max(0, Math.min(1, (state.metering + 60) / 60)) : 0;

  // A recording already going — this one's, or a form's Listen in — is
  // stopped first and saved, or sent, as its own Stop would (lib/mic.ts),
  // then this one starts.
  const start = async (startKind: Kind, startNote?: NoteType, to: RecordingFor = {}): Promise<boolean> => {
    let started = false;
    // A recording lost to a kill goes in the queue first, so a new one never starts over its file
    // (lib/liveRecording.ts recoveryDone).
    await recoveryDone();
    const refused = await startMic(mic, async () => {
      if (phase.current !== "idle") return false;
      try {
        const granted = await requestRecordingPermissionsAsync();
        if (!granted.granted) { toast("Microphone access is off — allow it in Settings", { error: true }); return false; }
        // Background recording, where the phone allows it (lib/mic.ts recordingMode).
        const { mode, foregroundOnly: fg } = await recordingMode();
        foregroundOnly.current = fg;
        await recordWith(mic, mode);
        const id = newKey();
        const live = await prepare();
        let note: LiveRecording | null = null;
        if (live) {
          excludeLiveFolder();
          // Noted before a sound is recorded; should the note not save, the recording goes on as before.
          try {
            note = await saveLive({ id, uri: recorder.uri ?? "", kind: startKind, noteType: startNote ?? null, to });
          } catch (e) {
            console.warn("[Recorder] the recording could not be noted on the phone; a kill would lose it", e);
          }
        }
        try {
          recorder.record();
        } catch (e) {
          if (live) {
            await clearLive(id).catch(() => {});
            deleteRecordingFile(recorder.uri);
          }
          throw e;
        }
        recId.current = id;
        noted.current = note;
        parts.current = [];
        activateKeepAwakeAsync(KEEP_AWAKE).catch(() => {});
        warned.current = false;
        kind.current = startKind;
        noteType.current = startNote ?? null;
        forNote.current = to;
        userPaused.current = false;
        interrupted.current = false;
        phase.current = "recording";
        pushRecorderState({
          phase: "recording", kind: startKind, noteType: noteType.current, durationMs: 0, level: 0, foregroundOnly: foregroundOnly.current,
          draftId: to.draftId ?? null, target: to.target ?? null, interrupted: false, lostIfKilled: Platform.OS !== "web" && !note,
        });
        started = true;
        return true;
      } catch (e: any) {
        toast(e?.message || "Recording didn't start", { error: true });
        return false;
      }
    });
    if (refused) toast(refused, { error: true });
    return started;
  };

  // On the phone: Scribe's own format (lib/voice.ts SCRIBE_VOICE), whose
  // recording survives a kill; true then. A phone that refuses it records
  // VOICE as before, and a kill would lose that one. The web build records as
  // it always did (lib/voice.ts prepareToSurvive, which the dictations that
  // survive a kill share).
  const prepare = () => prepareToSurvive(recorder, "[Recorder] Scribe's");

  // An iPhone whose media services reset mid-recording: expo-audio prepares
  // a new recorder on a new file (its handleMediaServicesReset) and the
  // recording shows as paused. Before Resume records into that file, it is
  // noted as a part of this same recording, and the file recorded so far is
  // kept noted as the part before it (`parts`), so neither is lost to a kill
  // nor swept away at the next launch; Stop queues the parts in order.
  const followFile = async () => {
    const was = noted.current;
    const uri = recorder.uri;
    if (!was || !uri || isNotedFile(uri, was) || !kind.current) return;
    parts.current = [...parts.current, was];
    const id = newKey();
    recId.current = id;
    noted.current = null;
    try {
      noted.current = await saveLive({ id, uri, kind: kind.current, noteType: noteType.current, to: forNote.current });
    } catch (e) {
      console.warn("[Recorder] the recording's new file could not be noted on the phone; a kill would lose it", e);
      pushRecorderState({ lostIfKilled: true });
    }
  };

  // Paused by a tap or by the phone (a call): the same button resumes —
  // finishing a question asked into the Assistant during the pause first.
  const pauseResume = () => {
    if (phase.current !== "recording" && phase.current !== "paused") return;
    const failed = (e: any) => toast(e?.message || "Recording didn't resume", { error: true });
    try {
      if (recorder.getStatus().isRecording) { userPaused.current = true; recorder.pause(); }
      else {
        userPaused.current = false;
        followFile()
          .then(() => resumeMic(mic, () => { if (phase.current === "paused") try { recorder.record(); } catch (e) { failed(e); } }))
          .catch(failed);
      }
    } catch (e) {
      failed(e);
    }
  };

  // A second Stop while the first is saving (the bar's, and a new recording
  // starting) waits for the same save.
  const stop = (): Promise<string | undefined> => {
    if (phase.current === "finishing" && stopping.current) return stopping.current;
    if (phase.current === "idle" || phase.current === "finishing") return Promise.resolve(undefined);
    const was = phase.current;
    const recKind = kind.current;
    if (!recKind) return Promise.resolve(undefined);
    phase.current = "finishing";
    pushRecorderState({ phase: "finishing" });
    stopping.current = (async () => {
      try {
        if (!closedFile.current) {
          let ms = recorder.getStatus().durationMillis;
          await recorder.stop();
          deactivateKeepAwake(KEEP_AWAKE).catch(() => {});
          let uri = recorder.uri;
          // A reset may have prepared an empty file without resuming into it.
          const now = noted.current;
          if (now && uri && !isNotedFile(uri, now)) {
            deleteRecordingFile(uri);
            uri = now.uri;
            ms = lengthOf(now);
          }
          if (!uri) throw new Error("The recording didn't save");
          closedFile.current = { uri, ms, at: Date.now() };
        }
        const { uri, ms, at } = closedFile.current;
        // The parts before it first, in order, each its own recording for the
        // same note and place; one queued leaves the list, so a second Stop
        // after a failure never queues it twice.
        while (parts.current.length) {
          await queueNoted(parts.current[0]);
          parts.current = parts.current.slice(1);
        }
        const id = recId.current ?? newKey();
        await addRecording(uri, recKind, ms, id, noteType.current ?? undefined, forNote.current, at);
        closedFile.current = null;
        // Only once the queue on the phone holds it: one that didn't save, or
        // is in memory only (the phone would not write the queue), is still
        // noted, so a kill now leaves it to be found at the next launch.
        if (queueSaved()) {
          try { await clearLive(id); } catch (e) { console.warn("[Recorder] the recording's note stayed on the phone; it is cleared at the next launch", e); }
        } else {
          liveRecordingLost(id);
        }
        recId.current = null;
        noted.current = null;
        // Kept until it's saved: one that didn't save is still this recorder's
        // to Stop again, and no new recording starts over its file.
        await releaseMic(mic);
        kind.current = null;
        noteType.current = null;
        forNote.current = {};
        phase.current = "idle";
        resetRecorderState();
        return id;
      } catch (e: any) {
        toast(e?.message || "The recording didn't save", { error: true });
        if (closedFile.current) {
          phase.current = "unsaved";
          pushRecorderState({ phase: "unsaved", durationMs: closedFile.current.ms, level: 0, interrupted: false });
        } else {
          phase.current = was;
          pushRecorderState({ phase: was });
        }
        return undefined;
      } finally {
        stopping.current = null;
      }
    })();
    return stopping.current;
  };

  const discard = async (): Promise<void> => {
    if (phase.current === "idle") return;
    phase.current = "finishing";
    if (!closedFile.current) {
      try { await recorder.stop(); } catch { /* already stopped */ }
    }
    deactivateKeepAwake(KEEP_AWAKE).catch(() => {});
    // Thrown away: its files and their notes too — every part of it — so nothing is found at the next launch.
    if (recId.current) {
      for (const part of parts.current) {
        deleteRecordingFile(part.uri);
        await clearLive(part.id).catch(() => {});
      }
      deleteRecordingFile(closedFile.current?.uri ?? recorder.uri);
      if (noted.current) deleteRecordingFile(noted.current.uri);
      await clearLive(recId.current).catch(() => {});
      recId.current = null;
    }
    parts.current = [];
    noted.current = null;
    closedFile.current = null;
    releaseMic(mic);
    kind.current = null;
    noteType.current = null;
    forNote.current = {};
    phase.current = "idle";
    resetRecorderState();
  };

  // Mirrors expo-audio's own status into the shared store — including a
  // phone call pausing it without anyone tapping — while skipping the tick
  // that lands mid-stop, which would otherwise flash "recording" again for a
  // beat before the store goes idle.
  useEffect(() => {
    if (phase.current !== "recording" && phase.current !== "paused") return;
    const next: RecorderPhase = state.isRecording ? "recording" : "paused";
    // Recording a moment ago, paused now, and nobody tapped Pause: the phone paused it.
    if (next === "recording") interrupted.current = false;
    else if (phase.current === "recording" && !userPaused.current && state.durationMillis > 0) interrupted.current = true;
    phase.current = next;
    pushRecorderState({ phase: next, durationMs: state.durationMillis, level, interrupted: interrupted.current });
  }, [state.isRecording, state.durationMillis, level]);

  // 45-minute warning, 50-minute stop (WARN_AT, STOP_AT above).
  useEffect(() => {
    if (phase.current !== "recording" && phase.current !== "paused") return;
    const ms = state.durationMillis;
    if (ms > WARN_AT && !warned.current) { warned.current = true; toast("45 minutes — the recording stops at 50"); }
    if (ms > STOP_AT) stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.durationMillis]);

  // A recording lost to a kill, once sign-in has been read (lib/liveRecording.ts):
  // put in the queue, or deleted with nobody signed in. Never while this
  // recorder records: that is no lost recording.
  useEffect(() => {
    if (!ready || phase.current !== "idle") return;
    recoverInterrupted({ signedIn, onRecovered: () => toast(SAVED_EARLIER) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signedIn]);

  // Going away with a recording still on: Android tears the screens down
  // after a swipe while its recording service keeps the app running, and
  // expo-audio's hook has already let the recorder go (on a phone that ends
  // the recording and closes its file). Everything that says "recording" is
  // set back, or the app would refuse every new recording and count as busy
  // (no update on return) for good; the note stays, so the next mount finds
  // the file as after a kill. Not in the web build: there letting the
  // recorder go doesn't stop the browser's MediaRecorder, which records on as
  // before (the screens are rebuilt when the browser goes to an address the
  // app didn't make: e2e/one-recording.spec.js, a link to the Record screen).
  useEffect(() => () => {
    if (Platform.OS === "web" || phase.current === "idle") return;
    for (const part of parts.current) liveRecordingLost(part.id);
    liveRecordingLost(recId.current);
    closedFile.current = null;
    releaseMic(mic);
    deactivateKeepAwake(KEEP_AWAKE).catch(() => {});
    recId.current = null;
    noted.current = null;
    parts.current = [];
    kind.current = null;
    phase.current = "idle";
    resetRecorderState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Registered once: start/pauseResume/stop/discard close over `recorder`
  // (stable for this component's lifetime) and the refs above, and read
  // expo-audio's freshest status themselves rather than through React state,
  // so they stay correct even though this is the only time they're handed out.
  // The toast goes to lib/mic.ts too, for "Saved the earlier recording" (or
  // "Stopped", for a Listen in), whichever recorder started the new one.
  useEffect(() => {
    save.current = stop;
    registerController({ start, pauseResume, stop, discard });
    registerMicNotice((message) => toast(message));
    return () => { registerController(null); registerMicNotice(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
