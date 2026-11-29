// A chat (or a patient take home) taken out of the app: Export PDF, the
// text to share when no PDF can be made, and the admins' raw transcript.
//
// A chat's Export PDF (the ⋯ menus, the + menu, an answer's own row) is
// typeset by the server — the website's own Export PDF, POST
// /api/clinical-assistant/export/pdf (tools-go internal/assistant/export.go,
// internal/typeset) — and opened in the share sheet (Save to Files, Mail,
// Print). It works on every build, since nothing is made on the phone: the
// app sends what the reader sees — each answer (an old clipped one as its
// retained full text, with its notice) with its question, its sources
// numbered as the chips number them, its figures as their light PNG, and the
// generated pictures that could be fetched; one that could not be is said
// under its answer. A refusal is the server's sentence, never another PDF.
//
// A take home's PDF is still made on the phone with expo-print
// (lib/print.ts), where the binary has it; elsewhere the person is offered
// "Share as text" (PDF_UNAVAILABLE).
//
// Download transcript (admins only, as on the website) writes the website's
// own clinical-chat.json and opens the share sheet with it.
import { Platform, Share } from "react-native";
import * as Clipboard from "expo-clipboard";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { authHeaders, endsSession, message, serverUrl, signedOutNow } from "./api";
import { messagePresentation } from "./chats";
import { orderSourcesByCitation } from "./citations";
import { canPrintPdf, pdfFromHtml } from "./print";
import { figureUri } from "./figures";
import { isPubMedSource, pagesText, paperCitation, paperUrl } from "./sourceLabels";
import type { ChatMessage, ImageJob, Source } from "./types";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const markdownIt = require("markdown-it") as (options: object) => { render(src: string): string };
// Raw HTML in an answer is shown as text in the PDF, never run.
const md = markdownIt({ html: false, linkify: true, breaks: false });

export const PDF_UNAVAILABLE = "PDF isn't available right now. Share as text instead.";

export type ExportChat = { title: string; messages: ChatMessage[]; generatedImageJobs?: ImageJob[] };

/** Every generated picture the chat holds: those in its answers, and any made with Create image before it was retired. */
export function chatImageJobs(chat: ExportChat): string[] {
  const ids: string[] = [];
  chat.messages.forEach((m) => (m.imageJobs || []).forEach((j) => { if (j?.jobId && !ids.includes(j.jobId)) ids.push(j.jobId); }));
  (chat.generatedImageJobs || []).forEach((j) => { if (j?.jobId && !ids.includes(j.jobId)) ids.push(j.jobId); });
  return ids;
}

/** "(1 generated image not included)", "(3 generated images not included)", or "" for none. */
export function imagesLeftOut(count: number): string {
  if (count <= 0) return "";
  return `(${count} generated image${count === 1 ? "" : "s"} not included)`;
}

// A source in words: "Title, page p" ("pages p, q" for a book cited at
// several), or for a PubMed paper its Vancouver reference with DOI and
// "PMID: n" (the website's printed reference list, sourceLabels.js).
function sourceText(s: Source): string {
  if (isPubMedSource(s)) return `${paperCitation(s, true)}${s.pmid ? ` PMID: ${s.pmid}.` : ""}`;
  const pages = pagesText(s);
  return `${s.title || s.resource || "Source"}${pages ? `, ${pages}` : ""}`;
}

// "[n] " and the source in words: Share as text's line.
function sourceLine(s: Source, i: number): string {
  return `[${s.number ?? i + 1}] ${sourceText(s)}`;
}

/** One answer and the question that asked it, for an answer's own Export
 * PDF; null when `index` is not an answer. */
export function singleAnswerMessages(messages: ChatMessage[], index: number): ChatMessage[] | null {
  const answer = messages[index];
  if (!answer || answer.role !== "assistant" || !answer.content.trim()) return null;
  for (let i = index - 1; i >= 0; i--) if (messages[i].role === "user") return [messages[i], answer];
  return [answer];
}

/** The chat as plain text: what "Share as text" sends. */
export function chatAsText(chat: ExportChat): string {
  const out: string[] = [chat.title || "Clinical assistant chat"];
  for (const m of chat.messages) {
    if (m.role === "user") {
      out.push("", "Question:", m.content.trim());
      if (m.attachments?.length) out.push(`(${m.attachments.length} photo${m.attachments.length === 1 ? "" : "s"} attached)`);
    } else {
      out.push("", "Answer:", m.content.trim());
      if (m.figures?.length) out.push("", ...m.figures.map((f) => `Figure: ${f.title}`));
      if (m.sources?.length) out.push("", "Sources:", ...m.sources.map(sourceLine));
    }
  }
  const left = imagesLeftOut(chatImageJobs(chat).length);
  if (left) out.push("", left);
  return out.join("\n");
}

const PDF_STYLE = `
  body { font: 15px/1.6 -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1f2937; margin: 32px; }
  h1.title { font-size: 22px; font-weight: 600; color: #111827; margin: 0 0 20px; }
  .q { margin: 22px 0 12px auto; max-width: 82%; background: #f3f4f6; border-radius: 16px; padding: 10px 14px; color: #111827; white-space: pre-wrap; }
  .a h1, .a h2, .a h3 { color: #111827; font-weight: 600; } .a h1 { font-size: 20px; } .a h2 { font-size: 18px; } .a h3 { font-size: 16px; }
  .a table { border-collapse: collapse; font-size: 13px; } .a th, .a td { border-bottom: 1px solid #e5e7eb; padding: 6px 8px; text-align: left; vertical-align: top; }
  .a pre { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 10px; padding: 10px; white-space: pre-wrap; font-size: 13px; }
  .a blockquote { border-left: 3px solid #e5e7eb; margin: 0; padding-left: 12px; color: #4b5563; }
  .sources { margin: 10px 0 0; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 10px; background: #f9fafb; font-size: 12.5px; color: #4b5563; }
  .sources b { display: block; color: #6b7280; font-weight: 600; margin-bottom: 4px; }
  img.gen { display: block; max-width: 100%; max-height: 420px; margin: 12px 0; border-radius: 12px; }
  .note { color: #6b7280; font-style: italic; font-size: 13px; margin-top: 18px; }
`;

/** A take home as the page its PDF is printed from. */
export function takeHomeAsHtml(text: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${PDF_STYLE}</style></head><body>` +
    `<h1 class="title">Patient take home</h1><div class="a">${md.render(text || "")}</div></body></html>`;
}

// A picture for the PDF: fetched with this phone's session from its job's
// download route and sent inline as a data: URL (the server is sent what the
// reader sees; it fetches nothing itself).
async function pictureData(jobId: string): Promise<string | null> {
  try {
    const res = await fetch(`${serverUrl()}/api/clinical-assistant/image/jobs/${encodeURIComponent(jobId)}/download`, { headers: authHeaders() });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") || "image/png";
    const bytes = new Uint8Array(await res.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${type.split(";")[0]};base64,${globalThis.btoa(binary)}`;
  } catch {
    return null;
  }
}

async function sharePdf(uri: string, title: string) {
  await Sharing.shareAsync(uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: title });
}

/** A source as the server lists it: the number on its chip (shown), the
 * number the answer's text cites it by (written: its identity, `sourceNumber`
 * once the chips were put in citation order), its reference in words, a
 * paper's PubMed address, and whether the answer cites it. */
function exportSource(s: Source, i: number) {
  const shown = Number(s.number) > 0 ? Number(s.number) : i + 1;
  const written = Number(s.sourceNumber) > 0 ? Number(s.sourceNumber) : shown;
  const pubmed = isPubMedSource(s);
  const text = sourceText(s);
  return { shown, written, text: pubmed || text.endsWith(".") ? text : `${text}.`, url: pubmed ? paperUrl(s) : "", cited: !s.uncited };
}

/** The request the server typesets a chat from (POST
 * /api/clinical-assistant/export/pdf; its body is documented on tools-go's
 * ExportPDF): each answer as the chat shows it, with its question, its
 * sources in the chips' order (MessageList's own orderSourcesByCitation
 * walk), its figures and the generated pictures in `images` (data: URLs by
 * job id). A picture that could not be fetched is counted in its answer's
 * notice. Pure: no network, so it is tested on its own. */
export function exportRequest(chat: ExportChat, images: Record<string, string> = {}, now = new Date()) {
  type Picture = { data: string; title: string; alt: string };
  type Answer = { question: string; text: string; notice: string; sources: ReturnType<typeof exportSource>[]; pictures: Picture[] };
  const answers: Answer[] = [];
  const missing: number[] = [];
  const notices: string[] = [];
  const generated = (ids: string[]): Picture[] => ids.filter((id) => images[id]).map((id) => ({ data: images[id], title: "", alt: "Generated image" }));
  let question = "";
  for (const m of chat.messages) {
    if (m.role === "user") { question = m.content || question; continue; }
    if (m.role !== "assistant" || !m.content) continue;
    const shown = messagePresentation(m);
    const jobs = (m.imageJobs || []).map((j) => j.jobId);
    answers.push({
      question,
      text: shown.answer,
      notice: "",
      sources: orderSourcesByCitation(shown.answer, m.sources || []).sources.map(exportSource),
      // Printed on paper: the figure's light drawing, which carries its own
      // title, so none is written under it again.
      pictures: [...generated(jobs), ...(m.figures || []).map((f) => ({ data: figureUri(f, "light"), title: "", alt: f.alt || f.title }))],
    });
    missing.push(jobs.filter((id) => !images[id]).length);
    notices.push(shown.notice);
    question = "";
  }
  // A picture made with Create image belongs to no one answer: it goes with
  // the last, as on the website.
  if (answers.length) {
    const own = (chat.generatedImageJobs || []).map((j) => j.jobId);
    answers[answers.length - 1].pictures.push(...generated(own));
    missing[missing.length - 1] += own.filter((id) => !images[id]).length;
  }
  answers.forEach((a, i) => { a.notice = [notices[i], imagesLeftOut(missing[i])].filter(Boolean).join(" "); });
  // getTimezoneOffset is minutes behind UTC; the server takes minutes ahead.
  return { title: chat.title || "", offsetMinutes: -now.getTimezoneOffset(), answers };
}

/** Export PDF: the chat typeset by the server, then the share sheet (a
 * download in the browser build). Any build can do it: the PDF is not made
 * on the phone. A PDF the server cannot make is an Error with its sentence;
 * an ended session signs out, as every other call does. */
export async function exportChatPdf(chat: ExportChat): Promise<void> {
  const images: Record<string, string> = {};
  for (const id of chatImageJobs(chat)) {
    const data = await pictureData(id);
    if (data) images[id] = data;
  }
  let res: Response;
  try {
    res = await fetch(`${serverUrl()}/api/clinical-assistant/export/pdf`, {
      method: "POST",
      headers: { ...authHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(exportRequest(chat, images)),
    });
  } catch {
    throw new Error("No connection — check your network");
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    if (endsSession(res.status, data)) {
      signedOutNow();
      throw new Error("Signed out");
    }
    throw new Error(message(data, res.status));
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "")?.[1] || "clinical-assistant.pdf";
  if (Platform.OS === "web") {
    const href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = href; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
    return;
  }
  const file = new File(Paths.cache, name);
  try { if (file.exists) file.delete(); } catch { /* replaced below */ }
  file.write(bytes);
  await sharePdf(file.uri, chat.title || "Clinical assistant chat");
}

/** A take home's PDF, made on the phone: "shared" once the share sheet
 * has been shown with it; "unavailable" where the binary has no PDF maker
 * (the caller then offers Share as text, PDF_UNAVAILABLE). */
export async function exportTakeHomePdf(text: string): Promise<"shared" | "unavailable"> {
  if (!canPrintPdf()) return "unavailable";
  const uri = await pdfFromHtml(takeHomeAsHtml(text));
  if (!uri) return "unavailable";
  await sharePdf(uri, "Patient take home");
  return "shared";
}

/** Share as text: the share sheet with the text; where there is none (a
 * browser without navigator.share) it is copied instead. */
export async function shareText(text: string, title?: string): Promise<"shared" | "copied"> {
  const canShare = Platform.OS !== "web" || (typeof navigator !== "undefined" && typeof (navigator as any).share === "function");
  if (canShare) {
    try {
      await Share.share(title ? { message: text, title } : { message: text });
      return "shared";
    } catch {
      // fall through to the clipboard
    }
  }
  await Clipboard.setStringAsync(text);
  return "copied";
}

/** The website's own transcript (downloadTranscript in clinicalAssistant.js). */
export function transcriptPayload(chat: ExportChat, now = new Date()) {
  const last = [...chat.messages].reverse().find((m) => m.role === "assistant");
  return {
    version: 2,
    title: chat.title,
    messages: chat.messages,
    sources: last?.sources || [],
    lastAnswer: last?.content || "",
    generatedImageJobs: chat.generatedImageJobs || [],
    savedAt: now.toISOString(),
  };
}

export const TRANSCRIPT_NAME = "clinical-chat.json";

/** Download transcript: clinical-chat.json into the cache and out through
 * the share sheet (a download in the browser build). */
export async function downloadTranscript(chat: ExportChat): Promise<void> {
  const json = JSON.stringify(transcriptPayload(chat), null, 2);
  if (Platform.OS === "web") {
    const href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = href; a.download = TRANSCRIPT_NAME;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
    return;
  }
  const file = new File(Paths.cache, TRANSCRIPT_NAME);
  try { if (file.exists) file.delete(); } catch { /* replaced below */ }
  file.write(json);
  await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle: chat.title || "Clinical chat" });
}
