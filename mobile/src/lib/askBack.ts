// The assistant's ask-back (the server's ask_back): when a question is
// genuinely ambiguous, the answer is one short question and two to four
// options under "I can take it from any of these:", one per line. The chat
// shows the question and the options as buttons that send themselves, as
// the website does (public/js/assistant/askBack.js) and as PedsHub's AI Mode
// shows its clarifying questions. The text is the whole of it, so a saved
// chat and a history turn carry the options as they are.

export const ASK_BACK_LEAD = "I can take it from any of these:";

const ASK_BACK = /^([\s\S]*?)\n\nI can take it from any of these:\n((?:- [^\n]*(?:\n|$))+)$/;

/** The question and its options, or null for an answer that is not an ask-back. */
export function askBackParts(content: string): { question: string; options: string[] } | null {
  const match = ASK_BACK.exec(String(content || "").replace(/\s+$/, ""));
  if (!match || !match[1].trim()) return null;
  const options = match[2].split("\n").map((line) => line.replace(/^- /, "").trim()).filter(Boolean);
  if (options.length < 2 || options.length > 4) return null;
  return { question: match[1].trim(), options };
}
