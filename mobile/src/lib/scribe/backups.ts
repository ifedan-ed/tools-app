// The server's own copy of every recording, kept 24 hours (src/routes/
// transcribe.js keeps each one it is sent; GET /api/audio-backups lists them,
// as the website's Settings › Audio Backups does). From here a recording can
// be transcribed again — the server's copy is fetched (GET
// /audio-backups/:id/audio) and sent back to /transcribe with retry_of, so
// the server doesn't keep it twice — into the note it was recorded for, or
// another; saved to the phone and shared; or deleted.
//
// "Use server backup" is the same for a recording whose transcription failed:
// the server's copy is transcribed instead of the phone's (the failed card on
// its page, the bar's long-press, the row menu).
import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { api, ApiError, authHeaders, serverUrl, signedOutNow, upload } from "../api";
import { filePart } from "../filePart";
import type { TypeId } from "../noteTypes";
import { completeRecording, getRecording, moduleOf, type Target } from "../recordings";
import { newDraft, updateDraft } from "./drafts";
import { saveNow } from "./save";
import { withTranscript } from "./store";

export type Backup = {
  id: number; module: string; mime_type?: string; size_bytes?: number; compressed_bytes?: number; created_at: string; expires_at: string;
};

export const listBackups = () => api.get<{ success: boolean; backups: Backup[] }>("/audio-backups").then((r) => r.backups || []);
export const deleteBackup = (id: number) => api.del<{ success: boolean }>(`/audio-backups/${id}`);
export const backupAudioUrl = (id: number) => `${serverUrl()}/api/audio-backups/${id}/audio`;

/** Where a backup's words go, by the module it was recorded under (the website's recordingModules.js). */
export function destinationOf(module: string | null | undefined): { type: TypeId; target: Target; label: string } | null {
  const m = String(module || "").trim().toLowerCase();
  const alias: Record<string, string> = { enc: "encounter", dict: "dictation", sickvisit: "sick", "sick-visit": "sick", wv: "wellvisit", "well-visit": "wellvisit", "ed-encounter": "ed", sshadess: "shadess" };
  switch (alias[m] || m) {
    case "encounter": return { type: "encounter", target: "transcript", label: "Encounter HPI" };
    case "dictation": return { type: "dictation", target: "transcript", label: "Dictation HPI" };
    case "soap": return { type: "soap", target: "transcript", label: "SOAP Note" };
    case "sick": return { type: "sickvisit", target: "transcript", label: "Sick Visit" };
    case "wellvisit": return { type: "wellvisit", target: "transcript", label: "Well Visit" };
    case "ed": return { type: "ed", target: "stage:1", label: "ED Encounter" };
    case "hospital-ed": return { type: "hospital", target: "field:ed", label: "Hospital Course ED note" };
    case "hospital-hp": return { type: "hospital", target: "field:hp", label: "Hospital Course H&P" };
    case "hospital-note": return { type: "hospital", target: "field:note:0", label: "Hospital Course progress note" };
    case "shadess": return { type: "wellvisit", target: "shadess", label: "SSHADESS" };
    default: return null;
  }
}

// audio/aac: a Scribe recording the server could not make an .m4a, kept as it came — ADTS
// (src/utils/audioUpload.js; lib/voice.ts SCRIBE_VOICE), so saved and shared as .aac.
const EXT: Record<string, string> = { "audio/mp4": "m4a", "audio/m4a": "m4a", "audio/x-m4a": "m4a", "audio/aac": "aac", "audio/webm": "webm", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/wav": "wav" };
export const backupExtension = (mime?: string) => EXT[String(mime || "").split(";")[0].trim()] || "webm";

// Only ever the backup last fetched: each fetch empties it first, and so does signing out.
const folder = () => new Directory(Paths.cache, "audio-backups");

export function clearBackupCache(): void {
  if (Platform.OS === "web") return;
  try { const dir = folder(); if (dir.exists) dir.delete(); } catch { /* nothing left */ }
}

function failure(status: number | null): ApiError {
  if (status === 401) { signedOutNow(); return new ApiError(401, "Signed out"); }
  if (status === 404) return new ApiError(404, "That backup is gone — backups are kept for 24 hours");
  if (status === null) return new ApiError(0, "No connection — check your network");
  return new ApiError(status, `Could not download (${status})`);
}

/** The server's copy, on this phone (the cache), or as a Blob in the browser build. */
async function fetchBackup(id: number, mime?: string): Promise<{ uri?: string; blob?: Blob; name: string; type: string }> {
  const type = String(mime || "audio/webm").split(";")[0];
  const name = `backup-${id}.${backupExtension(type)}`;
  if (Platform.OS === "web") {
    const res = await fetch(backupAudioUrl(id), { headers: authHeaders() }).catch(() => null);
    if (!res || !res.ok) throw failure(res ? res.status : null);
    return { blob: await res.blob(), name, type };
  }
  clearBackupCache();
  const dir = folder();
  dir.create({ intermediates: true, idempotent: true });
  try {
    const file = await File.downloadFileAsync(backupAudioUrl(id), new File(dir, name), { headers: authHeaders(), idempotent: true });
    return { uri: file.uri, name, type };
  } catch (e: any) {
    throw failure(Number(String(e?.message || "").match(/\b([1-5]\d\d)\b/)?.[1]) || null);
  }
}

/** Transcribes a server backup again (retry_of: the server keeps no second copy). Resolves with the words. */
export async function transcribeBackup(id: number, module: string, mime?: string, onProgress?: (f: number) => void): Promise<string> {
  const audio = await fetchBackup(id, mime);
  const form = new FormData();
  // A Blob in the browser build; on a phone, the file as Expo's fetch reads it (lib/filePart.ts).
  if (audio.blob) form.append("audio", audio.blob, audio.name);
  else form.append("audio", filePart(audio.uri as string, audio.name, audio.type) as any);
  form.append("module", module);
  form.append("retry_of", String(id));
  const xhrForm = audio.uri ? () => {
    const f = new FormData();
    f.append("audio", { uri: audio.uri, name: audio.name, type: audio.type } as any);
    f.append("module", module);
    f.append("retry_of", String(id));
    return f;
  } : undefined;
  try {
    const got = await upload<{ text?: string }>("/transcribe", form, { onProgress, xhrForm });
    const text = String(got.text || "").trim();
    if (!text) throw new ApiError(422, "Nothing was heard in this recording");
    return text;
  } finally {
    clearBackupCache();
  }
}

/** "Transcribe into <type>": the backup transcribed again into a new note — the type its module says, or
 * the one chosen ("Transcribe into another note…") — whose page then opens with the transcript to review
 * (never written by itself). Into the place it was recorded for when that is this type (a Hospital Course
 * document, SSHADESS); otherwise the note's own transcript (an ED's first stage, a Hospital Course's H&P). */
export async function transcribeInto(b: Backup, type?: TypeId, onProgress?: (f: number) => void): Promise<string> {
  const dest = destinationOf(b.module);
  const into = type || dest?.type;
  if (!into) throw new ApiError(0, "Choose the note to transcribe it into");
  const target: Target = dest && dest.type === into ? dest.target : into === "ed" ? "stage:1" : into === "hospital" ? "field:hp" : "transcript";
  // Sent as recorded; a backup with no module of its own as the chosen note's.
  const text = await transcribeBackup(b.id, b.module && b.module !== "recording" ? b.module : MODULE_OF[into], b.mime_type, onProgress);
  const d = newDraft(into);
  updateDraft(d.id, (cur) => withTranscript(cur, { id: `backup-${b.id}`, target, transcript: text, at: Date.parse(b.created_at) || Date.now(), durationMs: 0 }), { edit: true });
  saveNow(d.id);
  return d.id;
}

/** The module a note type's recordings go under (the website's recordingModules.js names). */
const MODULE_OF: Record<TypeId, string> = { encounter: "encounter", dictation: "dictation", soap: "soap", sickvisit: "sick", wellvisit: "wellvisit", ed: "ed", hospital: "hospital-hp", chart: "encounter" };

/** Use server backup: a recording that couldn't be transcribed is transcribed from the server's copy instead. */
export async function rescueRecording(recId: string): Promise<void> {
  const rec = getRecording(recId);
  if (!rec?.backupId) throw new ApiError(404, "There's no server backup of this recording");
  const text = await transcribeBackup(rec.backupId, moduleOf(rec));
  await completeRecording(recId, text, rec.backupId);
}

/** Saves a backup to the phone (the cache) and opens the share sheet: Save to Files, AirDrop. */
export async function downloadAndShareBackup(b: Backup): Promise<void> {
  const audio = await fetchBackup(b.id, b.mime_type);
  if (audio.blob) {
    // The browser build: a download.
    const href = URL.createObjectURL(audio.blob);
    const a = document.createElement("a");
    a.href = href; a.download = audio.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
    return;
  }
  try {
    if (!(await Sharing.isAvailableAsync())) throw new ApiError(0, "Sharing is not available on this phone");
    // Resolves once the sheet closes; the phone's copy goes then (Save to Files has made its own).
    await Sharing.shareAsync(audio.uri as string, { mimeType: audio.type, dialogTitle: "Audio backup" });
  } finally {
    clearBackupCache();
  }
}
