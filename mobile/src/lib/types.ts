// What the Ped AI server sends, as far as the app reads it.

export type User = { id: number; email: string; name: string | null; role: string; created_at?: string };

export type Source = {
  number?: number | string;
  // Set by orderSourcesByCitation: the source's original identity, once
  // `number` has been replaced with its display position. What a chip's tap
  // must resolve the source by, never the position it sits at in the sheet.
  sourceNumber?: number | string;
  // Retrieved, but the answer never cited it.
  uncited?: boolean;
  title?: string;
  resource?: string;
  page?: string | number;
  page_number?: string | number;
  pageNumber?: string | number;
  // A source the server numbered (one per book, document or paper): its
  // cited pages, and the passages it groups (each with its own number,
  // page and excerpt).
  page_list?: (string | number)[];
  passages?: { number: number; page?: string | number | null; excerpt?: string; cited?: boolean }[];
  excerpt?: string;
  url?: string;
  // A PubMed abstract the assistant searched ("pubmed"); a library passage
  // has none. Its citation's parts follow.
  source_type?: string;
  pmid?: string;
  authors?: string[];
  journal?: string;
  year?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  doi?: string;
};

/** A photo sent with a question; it stays with that message in the saved chat. */
export type Attachment = { dataBase64: string; mimeType: string; name?: string };

/**
 * A picture the model asked for mid-answer, or started by hand from Create
 * image. Only the id is ever carried on a message — its status and picture
 * are read back by polling (lib/imageJobs.ts), the same split the website
 * keeps between `message.imageJobs` and the job it polls.
 */
export type ImageJob = { jobId: string };

/**
 * A figure the server drew for an answer (draw_figure; lib/figures.ts): shown
 * as its PNG for the screen's colour scheme, its size giving the aspect
 * ratio. `spec` is the canonical draw_figure arguments — what a saved chat is
 * sent, and what the server draws it again from.
 */
export type Figure = {
  type: string;
  title: string;
  alt: string;
  width: number;
  height: number;
  /** How the server drew it ("svg" or "png"); the app shows the PNGs either way. */
  form?: string;
  spec: Record<string, unknown>;
  /** Base64 PNGs, 1000 px wide: for a light screen, and for a dark one. */
  png: string;
  png_dark: string;
};

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  /** This answer's own sources (each answer keeps its own, on the app and the website). */
  sources?: Source[];
  attachments?: Attachment[];
  imageJobs?: ImageJob[];
  /** Figures the server drew for this answer (at most 4). */
  figures?: Figure[];
  /** A message saved before version 2 of the saved chat, clipped at 12,000
   * characters (public/js/assistant/legacy.js). Kept as read, so the next
   * save writes it back. */
  legacyClipped?: boolean;
  /** The full answer such a clipped message was cut from, when the chat kept it. */
  retainedAnswer?: string;
};

export type ChatSummary = { id: number; title: string; created_at: string; updated_at: string; pinned: boolean };

export type SavedChat = {
  id: number;
  title: string;
  payload: {
    version?: number;
    messages?: ChatMessage[];
    /** The latest answer's sources, which older website builds read. */
    sources?: Source[];
    lastAnswer?: string;
    /** Pictures made with Create image while this chat was open, before it was retired. */
    generatedImageJobs?: ImageJob[];
  };
};

export type Example = { prompt: string; label: string; sourceTitle?: string; page?: string | number };

export type Encounter = {
  id: number;
  label: string;
  enc_type: string;
  status: string;
  created_at: string;
  updated_at: string;
  expires_at: string;
  transcript_preview?: string;
  note_preview?: string;
  transcript?: string;
  generated_note?: string;
  version?: number;
};

export type Note = { id: number; title: string; body: string; created_at: string; updated_at: string };

export type Extension = { id: number; location: string | null; name: string | null; number: string; type: string | null; notes: string | null };

/** One of My Resources: the person's own generated decks and handouts, and any shared with them. */
export type Resource = {
  id: number; title: string; kind: string; topic?: string | null; grounded_count?: number | null;
  created_at: string; updated_at?: string | null; has_deck?: boolean; owned?: boolean; shared_by_name?: string | null; theme?: string | null;
};

/** The retired AI-designed theme (2026-11-08): a deck made with it is kept as it was made, viewable and downloadable, never modified. */
export const RETIRED_THEME = "ai-designed";
