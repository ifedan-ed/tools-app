// The one recording the app keeps, wherever it was started from the Scribe
// or Record screen. The microphone itself lives in RecorderProvider, mounted
// once above every screen, so leaving the Record screen for anywhere else in
// the app — or locking the phone, or switching to another app — never stops
// it. This module is just the shared state every screen reads (the compact
// bar, the Record screen) and the one door they drive it through: the
// provider registers itself here as the controller, and the rest of the app
// never touches expo-audio directly for this recorder. There is only ever one
// recording: starting a new one stops and saves the one going first (the
// microphone is lent out by lib/mic.ts, to this recorder as to every other).
import { useSyncExternalStore } from "react";

import { setBusy } from "./busy";
import { type Kind, type NoteType, type Target } from "./recordings";

// "unsaved" means the microphone has closed but moving its file into the queue failed.
export type RecorderPhase = "idle" | "recording" | "paused" | "finishing" | "unsaved";

export type RecorderSnapshot = {
  phase: RecorderPhase;
  kind: Kind | null;
  /** The note it becomes, chosen before it started (lib/noteTypes.ts). */
  noteType: NoteType | null;
  durationMs: number;
  level: number;
  /** Android without notification permission: pauses outside the app. */
  foregroundOnly: boolean;
  /** The Scribe note it is recorded for (lib/scribe/drafts.ts), and where its words go there. */
  draftId?: string | null;
  target?: Target | null;
  /** Paused by the phone (a call, Siri, another app's audio), not by a tap. */
  interrupted?: boolean;
  /** On the phone, a recording a swipe, kill or crash would lose: the phone refused Scribe's own
   * format, or the recording could not be noted (lib/liveRecording.ts). The recorder card then
   * says so, in the words it used before every recording survived (RecorderCard). */
  lostIfKilled?: boolean;
};

/** Which Scribe note a recording is for, where in it its words go, and its /transcribe module. */
export type RecordingFor = { draftId?: string; target?: Target; module?: string };

export type RecorderController = {
  /** Starts recording this kind, stopping and saving the recording going
   * first. False if the microphone couldn't be used (denied, failed to
   * start, or the earlier recording couldn't be saved) — the person has
   * already been told. */
  start(kind: Kind, noteType?: NoteType, to?: RecordingFor): Promise<boolean>;
  pauseResume(): void;
  /** Stops, saves and queues the recording for transcription; resolves with
   * its id, or undefined if it couldn't be saved (already toasted). */
  stop(): Promise<string | undefined>;
  /** Stops and throws the audio away. */
  discard(): Promise<void>;
};

const IDLE: RecorderSnapshot = {
  phase: "idle", kind: null, noteType: null, durationMs: 0, level: 0, foregroundOnly: false, draftId: null, target: null, interrupted: false,
};

let snapshot: RecorderSnapshot = IDLE;
let controller: RecorderController | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function get() {
  return snapshot;
}

/** RecorderProvider calls this once, on mount, so the rest of the app has
 * somewhere to send start/pause/stop/discard; and with null were it ever to
 * unmount, though in practice it never does. */
export function registerController(next: RecorderController | null) {
  controller = next;
}

/** The provider calls this after every change to its own recorder, so every
 * screen's bar and the Record screen read the same numbers it does. Also
 * where the recorder registers itself with lib/busy.ts: a restart loses
 * whatever it's recording, so updateOnReturn must never run while this is
 * anything but idle. */
export function pushRecorderState(next: Partial<RecorderSnapshot>) {
  snapshot = { ...snapshot, ...next };
  setBusy("recorder", snapshot.phase !== "idle");
  emit();
}

export function resetRecorderState() {
  snapshot = IDLE;
  setBusy("recorder", false);
  emit();
}

export function useRecorderSnapshot(): RecorderSnapshot {
  return useSyncExternalStore(subscribe, get, get);
}

// The recorder pushes a snapshot four times a second while recording (its time and level, for the
// bar's meter and the recorder card). Screens that only need where it stands read one of these
// instead, which change only when what they show changes, so they don't re-render with every tick.
let bySecond: RecorderSnapshot = IDLE;
let byPhase: RecorderSnapshot = IDLE;
const sameStatus = (a: RecorderSnapshot, b: RecorderSnapshot) =>
  a.phase === b.phase && a.kind === b.kind && a.noteType === b.noteType && a.foregroundOnly === b.foregroundOnly
  && a.draftId === b.draftId && a.target === b.target && a.interrupted === b.interrupted && a.lostIfKilled === b.lostIfKilled;
export function getBySecond(): RecorderSnapshot {
  const sec = Math.floor(snapshot.durationMs / 1000) * 1000;
  if (!sameStatus(bySecond, snapshot) || bySecond.durationMs !== sec) bySecond = { ...snapshot, durationMs: sec, level: 0 };
  return bySecond;
}
export function getByPhase(): RecorderSnapshot {
  if (!sameStatus(byPhase, snapshot)) byPhase = { ...snapshot, durationMs: 0, level: 0 };
  return byPhase;
}

/** The recorder's state with its time to the second and no level: for lists and chips ("Recording 0:42"). */
export function useRecorderBySecond(): RecorderSnapshot {
  return useSyncExternalStore(subscribe, getBySecond, getBySecond);
}

/** The recorder's state without its time or level: for screens that only need where it stands. */
export function useRecorderStatus(): RecorderSnapshot {
  return useSyncExternalStore(subscribe, getByPhase, getByPhase);
}

/** Whether anything is being recorded (the Scribe tab's dot). */
export function useIsRecording(): boolean {
  const live = () => snapshot.phase !== "idle";
  return useSyncExternalStore(subscribe, live, live);
}

export function onRecorderChange(fn: () => void): () => void {
  return subscribe(fn);
}

/** A plain read, for code that isn't a component (and for tests). */
export function getRecorderSnapshot(): RecorderSnapshot {
  return snapshot;
}

export function isRecorderActive(): boolean {
  return snapshot.phase !== "idle";
}

export function recorderKind(): Kind | null {
  return snapshot.kind;
}

// Scribe's Record opens the Record screen recording at once. Its route
// carries a key only the app makes, good once, so a link from outside the
// app (pedai://record?start=1), or the browser going back to that page,
// opens the screen without turning the microphone on, or ending the
// recording going to start another.
const startKeys = new Set<string>();
export function startKey(): string {
  const key = Math.random().toString(36).slice(2);
  startKeys.add(key);
  return key;
}
export function startAsked(key?: string): boolean {
  return !!key && startKeys.delete(key);
}

/** Starts a recording of this kind. One already running — this recorder's,
 * or a form's Listen in — is stopped and saved as its own Stop would, with
 * a toast saying so, before the new one starts: never two at once. `to`: the
 * Scribe note it is for and where its words go (its transcript, an ED stage,
 * a Hospital Course field, SSHADESS). */
export async function startRecording(kind: Kind, noteType?: NoteType, to?: RecordingFor): Promise<boolean> {
  if (!controller) return false;
  return to ? controller.start(kind, noteType, to) : controller.start(kind, noteType);
}

export function pauseResumeRecording(): void {
  controller?.pauseResume();
}

export async function stopRecording(): Promise<string | undefined> {
  return controller ? controller.stop() : undefined;
}

export async function discardRecording(): Promise<void> {
  if (controller) await controller.discard();
}
