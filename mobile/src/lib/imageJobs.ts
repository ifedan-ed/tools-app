// The pictures made before Create image was retired (the assistant draws
// figures with its answers now: lib/figures.ts). A saved chat's pictures
// (imageJobs, generatedImageJobs) are read through GET
// /clinical-assistant/image/jobs/:id, as the website's renderImageJobs
// reads them — once at once, then every 2s while one is still pending or
// running, every 2.5s after a request that itself failed, never giving up
// while its card is on screen. There is no list of them any more (the
// Images screen is retired): each stays in the chat it was made in.
// Nothing here asks for a new picture: that route is gone.
import { api, authHeaders, serverUrl } from "./api";

export type ImageJob = { jobId: string };

export type ImageJobDetail = {
  jobId: string;
  /** One job read on its own answers pending/running/done/error. */
  status?: "pending" | "running" | "done" | "error" | "queued" | "generating" | "storing" | "interrupted" | string;
  imageUrl?: string | null;
  downloadUrl?: string | null;
  error?: string | null;
  createdAt?: string;
};

// Same shape generatedImages.js checks before it will poll a job id.
const JOB_ID = /^[0-9a-f-]{36}$/;
export const validJobId = (id: unknown): id is string => typeof id === "string" && JOB_ID.test(id);

/** Only the id is ever trusted from a server response or a saved chat — status and picture are read back by polling, never taken on say-so. */
export function trustedJobs(jobs: unknown): ImageJob[] {
  if (!Array.isArray(jobs)) return [];
  return jobs.filter((j) => validJobId((j as { jobId?: unknown } | null)?.jobId)).map((j) => ({ jobId: (j as { jobId: string }).jobId }));
}

export function fetchImageJob(jobId: string) {
  return api.get<ImageJobDetail>(`/clinical-assistant/image/jobs/${encodeURIComponent(jobId)}`);
}

/** Still being drawn: no picture yet, and not ended. An interrupted picture has
 * ended — it failed, and is never started again — so it neither shows as
 * drawing nor keeps a list refreshing, as on the website
 * (renderCreateImageHistory leaves out "error" and "interrupted"). */
export function stillDrawing(job: ImageJobDetail): boolean {
  return !job.imageUrl && job.status !== "done" && job.status !== "error" && job.status !== "interrupted";
}

/** A full URL for a job's picture, with this phone's session attached — the app's own stand-in for the website's signed, checksummed asset fetch. */
export function imageSource(url: string): { uri: string; headers: Record<string, string> } {
  return { uri: `${serverUrl()}${url}`, headers: authHeaders() };
}

const POLL_MS = 2000;
const RETRY_MS = 2500;

/**
 * Polls one job until it is done or has failed for good, calling `onUpdate`
 * with every response read. Returns a function that stops polling — call it
 * when the screen that showed it is gone. A failed status check is retried
 * for as long as that screen is up.
 */
export function pollImageJob(jobId: string, onUpdate: (job: ImageJobDetail) => void): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  async function tick() {
    if (stopped) return;
    try {
      const job = await fetchImageJob(jobId);
      if (stopped) return;
      onUpdate(job);
      if (job.status === "done" || job.status === "error") return;
      timer = setTimeout(tick, POLL_MS);
    } catch {
      // A failed status check, not a failed job.
      if (stopped) return;
      timer = setTimeout(tick, RETRY_MS);
    }
  }
  tick();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
