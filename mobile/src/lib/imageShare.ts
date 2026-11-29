// Saving or sending a generated image: the picture is fetched with this
// phone's session from its job's own download route (GET
// /clinical-assistant/image/jobs/:id/download) into the cache and handed to
// the share sheet — Save Image puts it in Photos; AirDrop, Messages, Files —
// the way resources.ts's downloadAndShare hands over an export. The
// website's own preview offers the same picture as Download.
import { Platform } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { ApiError, authHeaders, serverUrl, signedOutNow } from "./api";
import { validJobId } from "./imageJobs";

// What the server stores a picture as, and the extension it names the file
// with (generatedImages.js's sendAsset: generated-image.png/.jpg/.webp).
const TYPES: Record<string, { mimeType: string; UTI: string }> = {
  png: { mimeType: "image/png", UTI: "public.png" },
  jpg: { mimeType: "image/jpeg", UTI: "public.jpeg" },
  webp: { mimeType: "image/webp", UTI: "org.webmproject.webp" },
};
const EXTENSION: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/** What the share sheet is told the file is, from the extension the server named it with; PNG for one it doesn't know. */
export function imageShareType(extension: string): { mimeType: string; UTI: string } {
  const ext = extension.replace(/^\./, "").toLowerCase();
  return TYPES[ext === "jpeg" ? "jpg" : ext] || TYPES.png;
}

export function imageDownloadUrl(jobId: string): string {
  return `${serverUrl()}/api/clinical-assistant/image/jobs/${encodeURIComponent(jobId)}/download`;
}

// Only ever the picture last shared: each share empties it first, and so
// does signing out (_layout.tsx).
const folder = () => new Directory(Paths.cache, "generated-images");

/** Removes whatever picture a share left in the cache. */
export function clearSharedImages(): void {
  if (Platform.OS === "web") return;
  try {
    const dir = folder();
    if (dir.exists) dir.delete();
  } catch { /* nothing left to remove */ }
}

function failure(status: number | null): ApiError {
  if (status === 401) { signedOutNow(); return new ApiError(401, "Signed out"); }
  if (status === 404) return new ApiError(404, "That image is gone");
  if (status === null) return new ApiError(0, "No connection — check your network");
  return new ApiError(status, `Could not download (${status})`);
}

/** Download one generated image and open the share sheet with it. Closing the sheet without picking anything is not an error. */
export async function downloadAndShareImage(jobId: string): Promise<void> {
  if (!validJobId(jobId)) throw new ApiError(0, "That image cannot be shared");
  if (Platform.OS === "web") {
    // The browser build (for testing): fetch with the session, save as a file.
    const res = await fetch(imageDownloadUrl(jobId), { headers: authHeaders() }).catch(() => null);
    if (!res || !res.ok) throw failure(res ? res.status : null);
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href; a.download = `generated-image.${EXTENSION[blob.type] || "png"}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
    return;
  }
  if (!(await Sharing.isAvailableAsync())) throw new ApiError(0, "Sharing is not available on this phone");
  clearSharedImages();
  const dir = folder();
  dir.create({ intermediates: true, idempotent: true });
  let file: File;
  try {
    // Into a folder, the file takes the name the server gives it, extension
    // and all — which is what iOS goes by to offer Save Image.
    file = await File.downloadFileAsync(imageDownloadUrl(jobId), dir, { headers: authHeaders(), idempotent: true });
  } catch (e: any) {
    const status = Number(String(e?.message || "").match(/\b([1-5]\d\d)\b/)?.[1]) || null;
    throw failure(status);
  }
  // Resolves once the sheet closes, whether or not anything was picked in it
  // (expo-sharing resolves on every dismissal): Cancel is not an error.
  await Sharing.shareAsync(file.uri, { ...imageShareType(file.extension), dialogTitle: "Generated image" });
}
