// Regenerate and Edit, matched to the website's own rules
// (clinicalAssistant.js:1365-1377,1425-1427,2672-2700,3125): only the latest
// answer can be regenerated, and regenerating drops that answer and its
// question from history — the question is replayed as a new message, not
// edited in place. Edit works on any user turn and only loads its raw text
// (citation markers and all) back into the composer; it never touches
// history by itself.
//
// citationNumbersIn/lostCitations mirror a third piece of this file's inline
// logic: requestMessageTranslation's own citationNumbersIn
// (clinicalAssistant.js:2599-2609) and the check its showTranslation makes
// before appending the "Sources not carried into the translation" block
// (:2622,2632-2639) — which of the original answer's citations the
// translation dropped, in the order they were first cited.
import type { ChatMessage } from "./types";

/**
 * What to resend for Regenerate: the question right before `answerIndex`,
 * and the history to resend it with (everything before that question — the
 * question and the dropped answer are both gone from it, since the question
 * becomes the new message, not part of its own context). Null when there is
 * no user question right before `answerIndex` to replay — the same guard
 * regenerateMessage makes before touching anything.
 */
export function regenerateTarget(messages: ChatMessage[], answerIndex: number): { before: ChatMessage[]; question: ChatMessage } | null {
  const question = messages[answerIndex - 1];
  if (!question || question.role !== "user") return null;
  return { before: messages.slice(0, answerIndex - 1), question };
}

/** What Edit loads into the composer: the message's own text, trimmed. */
export function editText(message: ChatMessage): string {
  return message.content.trim();
}

/**
 * Citation numbers mentioned in `text`, in first-appearance order — the
 * website's own citationNumbersIn (clinicalAssistant.js:2599-2609). A
 * translation service hands "[n]" markers back as plain text, so this is a
 * bare regex over that text, not a run through citations.js's markdown-it
 * rule.
 */
export function citationNumbersIn(text: string): number[] {
  const found: number[] = [];
  String(text || "").replace(/\[((?:\d+\s*,\s*)*\d+)\]/g, (match: string, cluster: string) => {
    cluster.split(",").forEach((n) => {
      const num = Number(n.trim());
      if (Number.isInteger(num) && num > 0 && found.indexOf(num) === -1) found.push(num);
    });
    return match;
  });
  return found;
}

/**
 * Citations in `original` that `translated` lost — the website's own check
 * in showTranslation (clinicalAssistant.js:2632): every number
 * citationNumbersIn found in the original answer that citationNumbersIn no
 * longer finds in the translation, in the order they were first cited.
 */
export function lostCitations(original: string, translated: string): number[] {
  const survived = citationNumbersIn(translated);
  return citationNumbersIn(original).filter((n) => survived.indexOf(n) === -1);
}
