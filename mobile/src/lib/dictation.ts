// Speech turned into text by the server, as the website's microphones do
// (/transcribe, with the module that asked: "assistant" or "notes").
import { Platform } from "react-native";
import { File } from "expo-file-system";

import { upload } from "./api";
import { newKey } from "./chats";
import { currentOwner, sessionOn } from "./kept";
import { clearLive, liveRecordingLost } from "./liveRecording";
import { addRecording, extensionOf, queueSaved, type Kind } from "./recordings";
import { filePart } from "./filePart";

// The Notes page's microphone opens a new note that starts listening at once.
// Its route carries a key only the app makes, so a link from outside the app
// (pedai://note/new?dictate=1) opens the note without turning the microphone on.
const dictateKeys = new Set<string>();
export function dictateKey(): string {
  const key = Math.random().toString(36).slice(2);
  dictateKeys.add(key);
  return key;
}
export function dictateAsked(key?: string): boolean {
  return !!key && dictateKeys.has(key);
}

/** What a dictation is in Scribe's list, should it land there (kept after a failed send, or found
 * after a kill): an encounter for the module "encounter", otherwise a dictation. */
export const clipKind = (module: string): Kind => (module === "encounter" ? "encounter" : "dictation");

/** Sends a dictation's audio and answers its text. The audio on the phone is
 * deleted only once the server has answered in full: with words, or with
 * none but the recording kept on the server (backupId). When the upload or
 * the transcription fails (no connection, the upload stopped, a restart cut
 * the answer off…) the recording is not lost: it goes into Scribe's list
 * (lib/recordings.ts, as Scribe's Record does), which sends it again, and the
 * error says so. So it does when the session is over by then: the screen its
 * words were for is gone. Were the phone somebody else's by then, it is
 * left for its own person instead (lib/kept.ts).
 * `liveId`: a dictation that survives a kill (lib/useDictation.ts `survives`)
 * is noted on the phone under this id (lib/liveRecording.ts) until its audio
 * is dealt with here — deleted, or in Scribe's list on the phone — so a kill
 * while it is sent still finds it at the next launch; and it is ADTS (".aac",
 * lib/voice.ts SCRIBE_VOICE), sent as what it is (the server makes it an
 * .m4a, src/utils/audioUpload.js). */
export async function transcribeClip(uri: string, module = "assistant", durationMs = 0, liveId?: string | null): Promise<string> {
  const whose = currentOwner();
  const keep = (why: string) => (currentOwner() === whose ? keepClip(uri, module, durationMs, why, liveId) : leaveClip(uri, liveId));
  if (!sessionOn() && Platform.OS !== "web") throw await keep("You were signed out");
  const form = new FormData();
  if (Platform.OS === "web") {
    const blob = await (await fetch(uri)).blob();
    form.append("audio", blob, "speech.webm");
  } else {
    const [name, type] = extensionOf(uri) === ".aac" ? ["speech.aac", "audio/aac"] : ["speech.m4a", "audio/mp4"];
    form.append("audio", filePart(uri, name, type) as any);
  }
  form.append("module", module);
  let got: { text?: string; backupId?: number | null };
  try {
    got = await upload<{ text?: string; backupId?: number | null }>("/transcribe", form);
  } catch (e: any) {
    if (Platform.OS === "web") throw e;
    throw await keep(e?.message || "That couldn't be written down");
  }
  if (!sessionOn() && Platform.OS !== "web") throw await keep("You were signed out");
  const text = String(got.text || "").trim();
  if (text || got.backupId != null) { deleteClip(uri); await letGo(liveId); }
  else if (Platform.OS !== "web") throw await keep("Nothing was heard, and the server kept no copy");
  return text;
}

// The audio is dealt with: its note goes. One that stays (the phone's
// storage failing) finds no file at the next launch, and goes then.
async function letGo(liveId?: string | null) {
  try { await clearLive(liveId); } catch { /* let go at the next launch */ }
}

function deleteClip(uri: string) {
  if (Platform.OS === "web") return;
  try { const f = new File(uri); if (f.exists) f.delete(); } catch { /* already gone */ }
}

// Somebody else is signed in: not theirs to list. A noted one is found when
// its own person signs in again; the quick microphones' is not kept.
async function leaveClip(uri: string, liveId?: string | null): Promise<Error> {
  if (liveId) liveRecordingLost(liveId);
  else deleteClip(uri);
  return new Error("You were signed out");
}

// Into Scribe's list, to be sent again from there; the error the person sees.
// A noted dictation keeps its id there, and its note goes only once the queue
// on the phone holds it; one that could not be kept stays noted, for the next
// launch to find (lib/liveRecording.ts).
async function keepClip(uri: string, module: string, durationMs: number, why: string, liveId?: string | null): Promise<Error> {
  const reason = why.replace(/[.\s]+$/, "");
  try {
    await addRecording(uri, clipKind(module), durationMs, liveId || newKey());
  } catch {
    liveRecordingLost(liveId);
    return new Error(`${reason}. The recording could not be kept for sending again`);
  }
  if (queueSaved()) await letGo(liveId);
  else liveRecordingLost(liveId);
  return new Error(`${reason}. The recording is kept in Scribe's list and will be sent again from there`);
}
