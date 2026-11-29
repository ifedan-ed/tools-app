// The conversation budget (/clinical-assistant/status → conversationChars):
// the characters of every message so far, plus what is in the box, against
// the limit the server sets — the website's conversationSize and
// updateConversationBudget, word for word. Nothing is truncated or
// summarized; at 90% a warning appears, and over the limit Send is blocked.
// A turn's figures count as the line the server appends for each one
// ("\n[figure shown: …]", lib/figures.ts), in UTF-16 code units as it does.
import { figureBudgetChars } from "@/lib/figures";
import type { Figure } from "@/lib/types";

export type BudgetLevel = "none" | "near" | "at" | "over";

/** The warning starts at 90% of the limit. */
export const WARN_AT = 0.9;

/** The website's validConversationLimit: a whole number from 1,000 to 1,000,000; otherwise no budget. */
export function validLimit(limit: unknown): number | null {
  return typeof limit === "number" && Number.isInteger(limit) && limit >= 1000 && limit <= 1_000_000 ? limit : null;
}

/** The characters of every message so far (the website's conversationSize, without the box), each turn's figure lines included. */
export function conversationSize(messages: { content: string; figures?: Figure[] }[]): number {
  return messages.reduce((total, m) => total + String(m.content || "").length + figureBudgetChars(m.figures), 0);
}

export function budgetLevel(used: number, limit: number | null): BudgetLevel {
  // The website's own test: hidden while used * 10 < limit * 9.
  if (limit === null || used * 10 < limit * (WARN_AT * 10)) return "none";
  if (used > limit) return "over";
  if (used === limit) return "at";
  return "near";
}

/** The website's text, verbatim. */
export function budgetText(level: BudgetLevel): string {
  if (level === "none") return "";
  return (level === "over" ? "Conversation limit exceeded. Sending is blocked." :
    level === "at" ? "At the conversation limit. Any additional input will exceed it." :
      "Approaching the conversation limit (90% or more used).") +
    " Nothing is truncated or automatically summarized. Save or download this chat, then choose New chat.";
}
