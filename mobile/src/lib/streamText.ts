// The answer as it streams in, as text: what of it is drawn, in which blocks
// (components/chat/StreamingMarkdown.tsx draws them), and the pace it is
// revealed at (lib/steadyText.ts). The rules are the website's own,
// public/js/assistant/streamMarkdown.js and steadyReveal.js, synced unchanged
// into src/shared by mobile/scripts/sync-shared.js
// (tests/stream-text.test.cjs fails if the copies drift).

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Markdown = require("../shared/streamMarkdown.js") as {
  readyMarkdown(text: string, options?: { maths?: boolean }): string;
  markdownBlocks(text: string, options?: { maths?: boolean }): string[];
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Reveal = require("../shared/steadyReveal.js") as {
  nextReveal(target: string, shown: number, budget: number, dtMs: number): { shown: number; budget: number };
  createSteadyReveal(show: (text: string) => void, options?: { initial?: string }): {
    update(text: string): void; stop(): void; shownText(): string;
  };
};

export const nextReveal = Reveal.nextReveal;
export const createSteadyReveal = Reveal.createSteadyReveal;
export const readyMarkdown = Markdown.readyMarkdown;

// The answer's maths ($…$, \(…\), $$…$$, \[…\]) is read by citations.js's
// markdown-it rules (Markdown.tsx draws it), so it is held back until it
// closes, like any other unfinished markdown.
const MATHS = { maths: true };

/**
 * The blocks to draw for `text`, the answer so far: every finished block as
 * it is (less the blank lines after it, which draw nothing), then the
 * growing last block cut back to what of it is ready ("" while none is).
 *
 * A finished block's text never changes again, so its drawing is kept
 * (StreamingMarkdown memoises each block by its text) and only the last
 * block is parsed and drawn again as the answer grows. Display maths and
 * diagrams in finished blocks stay drawn instead of loading again on every
 * paint.
 */
export function liveBlocks(text: string): string[] {
  const blocks: string[] = Markdown.markdownBlocks(text, MATHS);
  const last = blocks.length - 1;
  return blocks.map((block, i) => (i === last ? Markdown.readyMarkdown(block, MATHS) : block.replace(/\s+$/, "")));
}
