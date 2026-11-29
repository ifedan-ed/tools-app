// My Resources on the phone: making one (queued on the server, followed as a
// job), modifying it, and the files it exports, fetched with this phone's
// session and handed to the share sheet — open in PowerPoint, Word or a PDF
// viewer, save to Files, send in a message — a share link, Nextcloud, delete.
import { Platform, Share } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { api, ApiError, authHeaders, serverUrl, signedOutNow } from "./api";
import type { Resource } from "./types";
import { uploadsNotice, type UploadsUsed } from "./uploads";

export type Format = "pptx" | "docx" | "pdf";

// As the web labels them, and short enough for three in a row on a phone.
export const FORMAT_LABEL: Record<Format, string> = { pptx: "PPTX", docx: "DOCX", pdf: "PDF" };

const MIME: Record<Format, string> = {
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

const UTI: Record<Format, string> = {
  pptx: "org.openxmlformats.presentationml.presentation",
  docx: "org.openxmlformats.wordprocessingml.document",
  pdf: "com.adobe.pdf",
};

/** What a resource can be downloaded as: an article has no slides. */
export function formatsFor(kind: string): Format[] {
  return kind === "article" ? ["docx", "pdf"] : ["pptx", "docx", "pdf"];
}

export function kindLabel(kind: string): string {
  if (kind === "presentation") return "Presentation";
  if (kind === "article") return "Article";
  return kind ? kind[0].toUpperCase() + kind.slice(1) : "Resource";
}

export function previewPageUrl(id: number, page: number): string {
  return `${serverUrl()}/api/my-resources/${id}/preview/${page}`;
}

function exportUrl(id: number, format: Format): string {
  return `${serverUrl()}/api/my-resources/${id}/export?format=${format}`;
}

function fileName(title: string, format: Format): string {
  const base = (title || "resource").replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "resource";
  return `${base}.${format}`;
}

function failure(status: number | null, format: Format): ApiError {
  if (status === 401) { signedOutNow(); return new ApiError(401, "Signed out"); }
  if (status === 404) return new ApiError(404, "That resource is gone");
  if (status === 502 || status === 503) {
    return new ApiError(status, format === "pdf" ? "PDF is unavailable right now — try PowerPoint or Word" : "Could not build that file");
  }
  if (status === null) return new ApiError(0, "No connection — check your network");
  return new ApiError(status, `Could not download (${status})`);
}

/** Download one export and open the share sheet with it. */
export async function downloadAndShare(resource: Pick<Resource, "id" | "title">, format: Format): Promise<void> {
  const name = fileName(resource.title, format);
  if (Platform.OS === "web") {
    // The browser build (for testing): fetch with the session, save as a file.
    const res = await fetch(exportUrl(resource.id, format), { headers: authHeaders() }).catch(() => null);
    if (!res || !res.ok) throw failure(res ? res.status : null, format);
    const href = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = href; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
    return;
  }
  const dir = new Directory(Paths.cache, "resources");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  let file: File;
  try {
    file = await File.downloadFileAsync(exportUrl(resource.id, format), new File(dir, name), { headers: authHeaders(), idempotent: true });
  } catch (e: any) {
    const status = Number(String(e?.message || "").match(/\b([1-5]\d\d)\b/)?.[1]) || null;
    throw failure(status, format);
  }
  if (!(await Sharing.isAvailableAsync())) throw new ApiError(0, "Sharing is not available on this phone");
  await Sharing.shareAsync(file.uri, { mimeType: MIME[format], UTI: UTI[format], dialogTitle: resource.title });
}

/** A link others can open on the web (30 days), sent through the share sheet. */
export async function shareLink(resource: Pick<Resource, "id" | "title">): Promise<void> {
  const { url } = await api.post<{ url: string }>(`/my-resources/${resource.id}/share-link`, { days: 30 });
  await Share.share(Platform.OS === "ios" ? { url, message: resource.title } : { message: `${resource.title}\n${url}` });
}

// --- making and changing them -----------------------------------------------

/** What an administrator has approved (the website's /my-resources/options). */
export type ResourceOptions = {
  models: string[]; defaultModel: string; imagesAvailable: boolean; nextcloudConnected: boolean;
  themes: { id: string; name: string; description: string }[];
  formats: { id: string; name: string; audience?: string; description?: string }[];
  webSearchAvailable: boolean; pubmedAvailable: boolean;
};

export type ResourceJob = {
  id: number; topic: string; kind: string; status: "queued" | "running" | "done" | "failed" | string;
  error?: string | null; resource_id?: number | null; created_at: string; started_at?: string | null; finished_at?: string | null;
  /** What the finished job did. A search that came back empty carries the server's sentence saying why
   * (`notice`: nothing found, or the provider refused — its plan or rate limit). */
  result?: {
    searches?: { tool?: string; count?: number; notice?: string | null }[]; deckNotices?: string[]; uploads?: UploadsUsed | null;
    /** The resource a modification wrote: a new copy of the original (copiedFrom set), or the copy it edited. */
    resource?: { id: number; title: string } | null;
    /** A modification saved as a new copy: the original's id (it is never overwritten). */
    copiedFrom?: number;
    /** Nothing was saved: the change came back identical. */
    unchanged?: boolean;
    /** How many figures were drawn (charts, flowcharts, labelled diagrams; drawn from the model's spec, no picture model). */
    figures?: number;
    /** Each figure that could not be drawn, as a sentence. */
    imageFailures?: string[];
  } | null;
};

/** What a finished job says about its figures: how many were drawn, then each one that could not be. */
export function figureNotices(job: ResourceJob): string[] {
  const n = Number(job.result?.figures) || 0;
  const drawn = n > 0 ? [`Drew ${n} figure${n === 1 ? "" : "s"}.`] : [];
  return drawn.concat((job.result?.imageFailures || []).filter(Boolean).map(String));
}

/** The sentences a finished job has to say about its searches: one that found nothing, was refused,
 * or searched only the first part of a long topic. */
export function searchNotices(job: ResourceJob): string[] {
  return (job.result?.searches || []).filter((s) => s.notice).map((s) => String(s.notice));
}

/** Everything a finished job has to say: its searches' sentences, its files, its figures, then each slide
 * whose words did not all fit on it (they are in that slide's speaker notes: src/utils/deckSchema.js). */
export function jobNotices(job: ResourceJob): string[] {
  const files = uploadsNotice(job.result?.uploads);
  return searchNotices(job).concat(files ? [files] : [], figureNotices(job), (job.result?.deckNotices || []).map(String));
}

/** What a resource is written from, as the website's Draw on ticks send it. */
export type Sources = { useCorpus: boolean; withPubmed: boolean; withWebSearch: boolean; withImages: boolean };
export const NO_EXTRAS: Sources = { useCorpus: true, withPubmed: false, withWebSearch: false, withImages: false };

/** At most this many of the person's own files are chosen for one resource (the server's cap). */
export const MAX_CHOSEN_UPLOADS = 10;

const flags = (s: Sources) => ({
  useCorpus: s.useCorpus ? "true" : "false", withPubmed: s.withPubmed ? "true" : "false",
  withWebSearch: s.withWebSearch ? "true" : "false", withImages: s.withImages ? "true" : "false",
});

export const resourceOptions = () => api.get<ResourceOptions>("/my-resources/options");
export const resourceJobs = () => api.get<{ jobs: ResourceJob[] }>("/my-resources/jobs").then((r) => r.jobs || []);
export const dismissJob = (id: number) => api.del(`/my-resources/jobs/${id}`);

export type NewResource = {
  topic: string; kind: "presentation" | "article"; slideCount: number; wordCount: number; model: string; theme: string; format: string;
  details: string; refinement: string; sources: Sources;
  /** The person's own files (My files) to draw on: ready ones only, sent as `uploads`. */
  uploads?: string[];
};

/** Queued, not awaited: writing takes minutes and the server answers with a job. */
export function generateResource(r: NewResource) {
  return api.post<{ job: ResourceJob }>("/my-resources/generate", {
    topic: r.topic.trim(), kind: r.kind, slideCount: String(r.slideCount), wordCount: String(r.wordCount),
    refinement: r.refinement, details: r.details, model: r.model, theme: r.theme, format: r.format, ...flags(r.sources),
    ...(r.uploads?.length ? { uploads: r.uploads.slice(0, MAX_CHOSEN_UPLOADS) } : {}),
  });
}

/** A modification, of the whole resource, or of one slide (`slide`: a deck slide from 0, TITLE_SLIDE for the title
 * slide). The server never overwrites the original: the first change is saved as a new "(edited)" copy. */
export function modifyResource(id: number, instructions: string, sources: Sources, model = "", slide: number | null = null) {
  return api.post<{ job: ResourceJob }>(`/my-resources/${id}/refine`, {
    instructions: instructions.trim(), model, ...flags(sources), ...(slide === null ? {} : { slide }),
  });
}

// --- a deck's slides, for changing one ------------------------------------------

/** The title slide the drawing puts first: the server's number for it in every list (slides, changed, flags). */
export const TITLE_SLIDE = -1;

/** One layout rule a slide still fails, as the server says it ("Text runs past its box"). */
export type SlideFlag = { slide: number; kind: string; says: string };

/** GET /my-resources/{id}/edits: the deck's slides in drawing order (read from the deck, so they are there when no
 * preview could be drawn), whether it is an edited copy, its Undos, the slides that differ from what the copy was
 * made from, and the flagged ones. */
export type ResourceEdits = {
  slides: { slide: number; heading: string }[]; copy: boolean; source: number | null;
  versions: number; changed: number[]; flags: SlideFlag[];
};

/** The lists are always arrays here: a server older than the slide list (before 2026-11-13) answers without
 * `slides`, and then the screen offers the whole deck only. */
export const resourceEdits = (id: number) => api.get<Partial<ResourceEdits>>(`/my-resources/${id}/edits`).then((r): ResourceEdits => ({
  slides: r.slides || [], copy: !!r.copy, source: r.source ?? null, versions: r.versions || 0, changed: r.changed || [], flags: r.flags || [],
}));

/** Fix it: a flagged slide split or shortened by the deck's own model and checked again (a job, like a modification). */
export const fixSlide = (id: number, slide: number, model = "") =>
  api.post<{ job: ResourceJob }>(`/my-resources/${id}/refine`, { fix: slide, model });

/** A slide's number as a person sees it: its place in the drawn deck, the title slide first (its page). */
export function slideNumber(edits: Pick<ResourceEdits, "slides">, slide: number): number | null {
  const k = edits.slides.findIndex((s) => s.slide === slide);
  return k < 0 ? null : k + 1;
}

/** A slide as the picker lists it: "2 · Definition" (the title slide's heading is the deck's title, "Title" when it
 * has none). Its marks are drawn beside it, not written into it. */
export function slideLabel(edits: Pick<ResourceEdits, "slides">, slide: number): string {
  const n = slideNumber(edits, slide);
  if (n === null) return "";
  const heading = edits.slides[n - 1].heading || (slide === TITLE_SLIDE ? "Title" : "");
  return `${n}${heading ? ` · ${heading}` : ""}`;
}

/** The slide "Slide" opens on: the one shown in the pager when the preview says which, else the first after the
 * title slide (the slide most often changed). null for a deck with no slides listed. */
export function firstSlide(edits: Pick<ResourceEdits, "slides">, shown: number | null): number | null {
  if (shown !== null && edits.slides.some((s) => s.slide === shown)) return shown;
  if (!edits.slides.length) return null;
  return edits.slides.length > 1 && edits.slides[0].slide === TITLE_SLIDE ? edits.slides[1].slide : edits.slides[0].slide;
}

/** Whether Fix it can cure a slide's flags: an empty box left on it is the author's to fill. */
export function fixable(flags: SlideFlag[]): boolean {
  return flags.some((f) => f.kind !== "placeholder");
}

/** The rendered file into the owner's own Nextcloud: PowerPoint for a deck, Word for an article. */
export function sendToNextcloud(resource: Pick<Resource, "id" | "kind">) {
  return api.post<{ path: string }>(`/my-resources/${resource.id}/to-nextcloud`, { format: resource.kind === "article" ? "docx" : "pptx" });
}

export const deleteResource = (id: number) => api.del(`/my-resources/${id}`);
