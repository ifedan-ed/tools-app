// A recording that finishes transcribing while the app is away (another app in
// front, the phone locked) says so with a notification on the phone — posted
// by the phone itself, never pushed from the server. Only that the transcript
// is ready, or that it couldn't be made: the note is never written here. The
// clinician opens the recording, reviews the transcript and taps "Write the …
// note" as always.
//
// This module only decides; lib/notifications.ts posts (the web has nothing to
// post). lib/recordings.ts calls the two doors below, and nothing reaches the
// phone until the signed-in app has registered its handlers.
import { stamp } from "./format";
import { fromLegacy, noteType, type TypeId } from "./noteTypes";
import type { Recording } from "./recordings";

/** React Native's AppState: "active" is the app on screen. */
export type AppStateName = "active" | "background" | "inactive" | "unknown" | "extension" | string;

export type Notice = {
  /** One per recording: a later notice for it (it failed, then was sent again
   * and came back) replaces the earlier one instead of adding a second. */
  id: string;
  title: string;
  body: string;
  /** Tapping it opens this recording's screen: /record?rec=<id>. */
  rec: string;
};

// The note a recording is for, by the /transcribe module Scribe recorded it
// under (lib/scribe/capture.ts moduleFor); a recording from before the redesign
// has none and is named from its kind and old note choice.
const MODULE_TYPE: Record<string, TypeId> = {
  encounter: "encounter", dictation: "dictation", soap: "soap", sick: "sickvisit", wellvisit: "wellvisit", shadess: "wellvisit",
  ed: "ed", "hospital-ed": "hospital", "hospital-hp": "hospital", "hospital-note": "hospital",
};
function noticeName(rec: Pick<Recording, "kind" | "noteType" | "module">): string {
  return noteType((rec.module && MODULE_TYPE[rec.module]) || fromLegacy(rec.kind, rec.noteType).type).name;
}

/** What to tell the phone about this recording now, or null for nothing: only
 * when it has just become ready or failed, and only when the app isn't on
 * screen (in front, the Record screen and Scribe already show it). */
export function noticeFor(rec: Pick<Recording, "id" | "kind" | "noteType" | "module" | "at" | "status"> | undefined, appState: AppStateName | null | undefined): Notice | null {
  if (!rec || appState === "active") return null;
  const what = `${noticeName(rec)} · ${stamp(rec.at)}`;
  if (rec.status === "ready") return { id: `rec-${rec.id}`, title: "Transcript ready", body: what, rec: rec.id };
  if (rec.status === "failed") return { id: `rec-${rec.id}`, title: "Couldn't transcribe", body: `${what} — tap to try again`, rec: rec.id };
  return null;
}

/** Whether to ask for notification permission now (the first time a recording
 * is stopped): once, on screen, and only if the phone would still ask. Already
 * allowed, or turned down here or in Settings, is left alone — a no is never
 * asked again. */
export function shouldAskPermission(p: { status: string; canAskAgain?: boolean; askedBefore: boolean; appState: AppStateName | null | undefined }): boolean {
  return !p.askedBefore && p.appState === "active" && p.status === "undetermined" && p.canAskAgain !== false;
}

/** The recording a tapped notice opens, or undefined if it isn't one of ours. */
export function recordingFromNotice(data: unknown): string | undefined {
  const rec = data && typeof data === "object" ? (data as { rec?: unknown }).rec : undefined;
  return typeof rec === "string" && /^[\w-]{1,80}$/.test(rec) ? rec : undefined;
}

// --- the two doors lib/recordings.ts calls -----------------------------------

type Handlers = { settled(rec: Recording): void; saved(): void };
let handlers: Handlers | null = null;

/** lib/notifications.ts, while someone is signed in; null when they sign out. */
export function setNoticeHandlers(next: Handlers | null) {
  handlers = next;
}

/** A recording's transcription has just finished, one way or the other. */
export function transcriptSettled(rec: Recording | undefined) {
  if (!rec || !handlers) return;
  try { handlers.settled(rec); } catch { /* a notice is never worth a lost transcript */ }
}

/** A recording was just stopped and kept on the phone. */
export function recordingSaved() {
  if (!handlers) return;
  try { handlers.saved(); } catch { /* nothing to ask, then */ }
}
