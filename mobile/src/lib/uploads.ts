// "My files": a person's own documents (PDF, Word, PowerPoint, text) kept
// privately on the server, read and indexed there in the background, and
// offered as a source when a resource is made, beside the clinical library
// (tools-go internal/uploads; the contract is docs/uploads.md there).
//
// Each file goes up in a request of its own, at most two at a time: on a
// hospital's Wi-Fi a dropped connection then loses one file, not the batch,
// and each file has its own progress and its own refusal.
import { Platform } from "react-native";

import { api, ApiError, upload } from "./api";
import { filePart } from "./filePart";

/** The react-query key the list is kept under (My files, and the chooser when making a resource). */
export const UPLOADS_KEY = ["my-uploads"];

export type UploadStatus = "queued" | "processing" | "ready" | "failed";

export type Upload = {
  id: string; name: string; kind: "pdf" | "docx" | "pptx" | "txt"; bytes: number; status: UploadStatus | string;
  error: string | null; notice: string | null; pages: number | null; chunks: number | null; pictures: number | null;
  created_at: string; updated_at: string;
};

export type UploadUsage = { files: number; bytes: number; maxFiles: number | null; maxBytes: number | null; maxFileBytes: number; unlimited: boolean };

export type UploadList = { uploads: Upload[]; usage: UploadUsage | null; accept: string[] };

export type UploadPicture = { id: string; page: number; width: number; height: number };

/** The most one file may be (the server's maxFileBytes says the same; this is checked before sending). */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

export const ACCEPT_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
];

const BY_EXTENSION: Record<string, string> = {
  pdf: ACCEPT_TYPES[0], docx: ACCEPT_TYPES[1], pptx: ACCEPT_TYPES[2], txt: ACCEPT_TYPES[3],
};

/** The type a file is sent as, from its name (the server reads the content itself and decides). */
export function mimeFor(name: string): string {
  const ext = (name.split(".").pop() || "").toLowerCase();
  return BY_EXTENSION[ext] || "application/octet-stream";
}

/** A file picked on the phone: what is sent, and why it would be refused before sending. */
export type Picked = { uri: string; name: string; size?: number; mimeType?: string; file?: Blob };

/** The sentence for a file that cannot be sent, or null when it can. */
export function refusal(p: Picked, maxBytes = MAX_FILE_BYTES): string | null {
  const ext = (p.name.split(".").pop() || "").toLowerCase();
  if (!BY_EXTENSION[ext]) return `"${p.name}" is not a PDF, Word (.docx), PowerPoint (.pptx) or text (.txt) file.`;
  if (typeof p.size === "number" && p.size >= maxBytes) return `"${p.name}" is larger than ${Math.round(maxBytes / 1048576)} MB, the most one file may be.`;
  return null;
}

export function isBusy(u: Pick<Upload, "status">): boolean {
  return u.status === "queued" || u.status === "processing";
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One line of how a file is doing, as the list shows it. */
export function statusLine(u: Upload): string {
  if (u.status === "queued") return "Waiting";
  if (u.status === "processing") return "Reading…";
  if (u.status === "failed") return `Failed — ${u.error || "it could not be read"}`;
  if (u.status === "ready") {
    return ["Ready", u.pages != null ? plural(u.pages, "page") : "", u.pictures ? plural(u.pictures, "picture") : ""].filter(Boolean).join(" · ");
  }
  return String(u.status);
}

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toFixed(bytes < 10 * 1048576 ? 1 : 0)} MB`;
}

/** "3 of 50 files · 12 MB of 300 MB", or without the caps for an Unlimited account. */
export function usageLine(u: UploadUsage | null): string {
  if (!u) return "";
  const files = u.maxFiles != null ? `${u.files} of ${plural(u.maxFiles, "file")}` : plural(u.files, "file");
  const bytes = u.maxBytes != null ? `${sizeLabel(u.bytes)} of ${sizeLabel(u.maxBytes)}` : sizeLabel(u.bytes);
  return `${files} · ${bytes}`;
}

export const listUploads = () =>
  api.get<Partial<UploadList>>("/my-resources/uploads").then((r): UploadList => ({
    uploads: r.uploads || [], usage: r.usage || null, accept: r.accept || [".pdf", ".docx", ".pptx", ".txt"],
  }));
export const getUpload = (id: string) => api.get<{ upload: Upload }>(`/my-resources/uploads/${id}`).then((r) => r.upload);
export const deleteUpload = (id: string) => api.del(`/my-resources/uploads/${id}`);
export const uploadPictures = (id: string) =>
  api.get<{ pictures: UploadPicture[] }>(`/my-resources/uploads/${id}/pictures`).then((r) => r.pictures || []);

// expo-document-picker is loaded on first use, inside try (as expo-speech and
// expo-notifications are): an installed binary without its native module
// then says so when Upload is pressed, instead of failing to start.
type PickerApi = typeof import("expo-document-picker");
let pickerApi: PickerApi | null | undefined;
function picker(): PickerApi | null {
  if (pickerApi === undefined) {
    try { pickerApi = require("expo-document-picker") as PickerApi; } catch { pickerApi = null; }
  }
  return pickerApi;
}

const NO_PICKER = "Choosing files needs a newer version of the app — update it from the App Store, or upload on the website.";

/** The files the person chose (several at once), or [] when they cancelled. */
export async function pickFiles(): Promise<Picked[]> {
  const p = picker();
  if (!p) throw new Error(NO_PICKER);
  let res: Awaited<ReturnType<PickerApi["getDocumentAsync"]>>;
  try {
    res = await p.getDocumentAsync({ type: ACCEPT_TYPES, multiple: true, copyToCacheDirectory: true });
  } catch (e: any) {
    if (/native module|ExpoDocumentPicker/i.test(String(e?.message || ""))) throw new Error(NO_PICKER);
    throw e;
  }
  if (res.canceled || !res.assets?.length) return [];
  return res.assets.map((a) => ({ uri: a.uri, name: a.name, size: a.size, mimeType: a.mimeType, file: a.file }));
}

/** One file up, in a request of its own (field `files`), with its progress (0 to 1) as it goes. */
export async function sendFile(p: Picked, onProgress?: (fraction: number) => void): Promise<Upload> {
  const type = p.mimeType || mimeFor(p.name);
  const form = new FormData();
  let xhrForm: (() => FormData) | undefined;
  if (Platform.OS === "web") {
    const blob = p.file || (await (await fetch(p.uri)).blob());
    form.append("files", blob as any, p.name);
  } else {
    form.append("files", filePart(p.uri, p.name, type) as any);
    // React Native's own XMLHttpRequest reads a file part by its uri.
    xhrForm = () => {
      const f = new FormData();
      f.append("files", { uri: p.uri, name: p.name, type } as any);
      return f;
    };
  }
  try {
    const out = await upload<{ success: boolean; uploads: Upload[] }>("/my-resources/uploads", form, { onProgress, xhrForm });
    if (!out.uploads?.length) throw new ApiError(502, "The server did not say it kept the file — try again");
    return out.uploads[0];
  } catch (e) {
    // The shared upload speaks of transcripts when the answer is cut off; this is a file.
    if (e instanceof ApiError && e.code === "INCOMPLETE_ANSWER") throw new ApiError(502, "The connection closed before the server answered — try again", e.code);
    throw e;
  }
}

export type SendOutcome = { picked: Picked; upload?: Upload; error?: string };

/** Every file sent, at most `inFlight` at once, each on its own: one refused or cut off does not stop the rest. */
export async function sendAll(files: Picked[], send: (p: Picked) => Promise<Upload>, inFlight = 2): Promise<SendOutcome[]> {
  const out: SendOutcome[] = new Array(files.length);
  let next = 0;
  const lane = async () => {
    while (next < files.length) {
      const i = next++;
      const p = files[i];
      const refused = refusal(p);
      if (refused) { out[i] = { picked: p, error: refused }; continue; }
      try {
        out[i] = { picked: p, upload: await send(p) };
      } catch (e: any) {
        out[i] = { picked: p, error: e?.message || "Could not send it" };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(inFlight, files.length) }, lane));
  return out;
}

/** What a finished resource job says about the person's files (its result's `uploads`). */
export type UploadsUsed = { used: boolean; files: number; passages: number; pictures: number };

export function uploadsNotice(u: UploadsUsed | null | undefined): string | null {
  if (!u) return null;
  if (!u.used) return u.files ? `Nothing in your ${plural(u.files, "file")} matched the topic.` : null;
  const parts = [`Drew on ${plural(u.passages, "passage")} from your ${plural(u.files, "file")}`];
  if (u.pictures) parts.push(`${plural(u.pictures, "picture")} placed on slides`);
  return parts.join("; ") + ".";
}
