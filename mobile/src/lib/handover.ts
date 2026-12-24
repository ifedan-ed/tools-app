// The phone changing hands (lib/kept.ts): before a sign-in is let in, what an
// earlier person had not sent is put aside and the one signing in gets their
// own back, if the phone kept any. The same person again finds everything as
// they left it, a recording still going included.
import { clearDrafts } from "./chats";
import { bringBack, dropExpired, hasAside, KEEP_MS, letGo, putAside, readOwner, setOwner } from "./kept";
import { clearLiveRecording, deleteRecordingFile, recoverInterrupted } from "./liveRecording";
import { clear as clearOutbox, dropOutbox, reloadOutbox } from "./outbox";
import { isRecorderActive, stopRecording } from "./recorder";
import { clearRecordings, dropRecordings, reloadRecordings } from "./recordings";
import { clearScribeDrafts, dropDrafts, flushDrafts, reloadDrafts } from "./scribe/drafts";

/** Everything a person had not sent, deleted (Sign out, or KEEP_MS after their session ended). */
export async function forgetWork(): Promise<void> {
  await clearOutbox();
  await clearRecordings();
  // The note of a recording going (already discarded by forget()) and every file in the folder Scribe records into.
  await clearLiveRecording();
  await clearScribeDrafts();
  await clearDrafts();
}

/** Run before `to` is signed in (null: an account the token doesn't name). Throws if the recording
 * going for the person before could not be saved: they are not signed in over it. */
export async function handOver(to: string | null): Promise<void> {
  const from = await readOwner();
  const same = !!from && from.id === to;
  // The same person, and nothing of theirs put aside (a kill half-way through another's sign-in could have).
  if (same && !(await hasAside(from.id))) { await setOwner({ id: from.id }); return; }
  if (!same && isRecorderActive()) {
    await stopRecording();
    if (isRecorderActive()) throw new Error("A recording made on this phone before you is not saved yet. Tap Retry save, then sign in again.");
  }
  await flushDrafts();
  // Out of memory first, so nothing late writes one person's work over another's.
  letGo();
  dropRecordings();
  dropDrafts();
  dropOutbox();
  if (from && !same) await putAside(from.id, from.endedAt ?? Date.now());
  if (to) await bringBack(to);
  await setOwner(to ? { id: to } : null);
  // Drafts first: a transcript waiting in the recordings goes to its draft.
  await reloadDrafts();
  await reloadRecordings();
  await reloadOutbox();
  // A recording of theirs a kill cut off, noted while it was put aside.
  recoverInterrupted({ signedIn: true });
}

/** At launch: work whose owner has not signed in again for KEEP_MS goes. */
export async function forgetExpired(now = Date.now()): Promise<void> {
  try {
    for (const r of await dropExpired(now)) deleteRecordingFile(r.uri);
    const o = await readOwner();
    if (o?.endedAt && now - o.endedAt > KEEP_MS) { await forgetWork(); await setOwner(null); }
  } catch { /* the phone's storage failing: looked at again at the next launch */ }
}
