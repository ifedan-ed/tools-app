// Asking the assistant: the answer streams in as it is written (Server-Sent
// Events: status, sources, token…, done). Sources are searched before the
// stream opens, so a refused question comes back as an ordinary error. If the
// stream drops before "done", the same question (same idempotency key) is
// asked once more without streaming, as the website does.
//
// When the model draws a figure (draw_figure), the server says so in status
// events ("Drawing a figure…") and then streams the rest of the answer; the
// done event's answer is the whole answer and its figures are final.
import { Platform } from "react-native";
import { fetch as expoFetch } from "expo/fetch";

import { ApiError, api, authHeaders, message, serverUrl, signedOutNow } from "./api";
import { trustedFigures } from "./figures";
import { trustedJobs, type ImageJob } from "./imageJobs";
import type { Figure, Source } from "./types";

export type AskPayload = {
  message: string;
  idempotencyKey: string;
  /** Each turn's text, and the figures it showed as {type, title, alt} (never their pictures). */
  history: { role: "user" | "assistant"; content: string; figures?: { type: string; title: string; alt: string }[] }[];
  includeContext: true;
  images?: { dataBase64: string; mimeType: string }[];
  chatModel?: string;
};

export type Answer = { answer: string; sources: Source[]; model?: string | null; duration?: number; imageJobs: ImageJob[]; figures: Figure[] };

type Handlers = {
  onStatus?: (text: string) => void;
  onSources?: (sources: Source[]) => void;
  onText?: (text: string) => void;
};

function parseEvent(block: string): { type: string; data: any } | null {
  let type = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) type = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
  }
  if (!data.length) return null;
  try { return { type, data: JSON.parse(data.join("\n")) }; } catch { return null; }
}

export async function ask(payload: AskPayload, handlers: Handlers, signal?: AbortSignal): Promise<Answer> {
  const f = (Platform.OS === "web" ? globalThis.fetch : expoFetch) as typeof globalThis.fetch;
  let res: Response;
  try {
    res = await f(`${serverUrl()}/api/clinical-assistant/chat/stream`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError(0, "No connection — check your network");
  }
  if (res.status === 401) {
    signedOutNow();
    throw new ApiError(401, "Signed out");
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, message(data, res.status), data?.code);
  }

  let text = "";
  let done: any = null;
  let failure: ApiError | null = null;
  const handle = (block: string) => {
    const ev = parseEvent(block);
    if (!ev) return;
    if (ev.type === "status") handlers.onStatus?.(String(ev.data.message || "Working…"));
    else if (ev.type === "sources") handlers.onSources?.(Array.isArray(ev.data.sources) ? ev.data.sources : []);
    else if (ev.type === "token") { text += ev.data.token || ""; handlers.onText?.(text); }
    else if (ev.type === "done") done = ev.data;
    else if (ev.type === "error") failure = new ApiError(500, String(ev.data.error || "The assistant couldn't answer"), ev.data.code);
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done: end } = await reader.read();
      if (end) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";
      parts.forEach(handle);
      if (failure) throw failure;
    }
    if (buffer.trim()) handle(buffer);
  } catch (e) {
    if (signal?.aborted || e instanceof ApiError) throw e;
    // The connection dropped mid-answer: fall through to the plain request.
  }
  if (failure) throw failure;
  if (!done) {
    handlers.onStatus?.("Connection dropped — finishing the answer…");
    done = await api.post<any>("/clinical-assistant/chat", payload);
  }
  return {
    answer: String(done.answer || done.markdown || text || ""),
    sources: Array.isArray(done.sources) ? done.sources : [],
    model: done.model ?? null,
    duration: done.duration,
    imageJobs: trustedJobs(done.imageJobs),
    figures: trustedFigures(done.figures),
  };
}
