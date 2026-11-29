// The answer as it streams in, revealed at a steady pace: the website's own
// reveal (src/shared/steadyReveal.js, through lib/streamText): a whole word
// at a time on animation frames, faster the more is waiting, about a quarter
// of a second behind the stream; idle once caught up.
//
// The stream's store paints the text every PAINT_MS (lib/chatStreams.ts), in
// lumps as the network brings it; this reveals it steadily. A draw of the
// growing block costs a slow phone a good part of a frame, so the screen is
// drawn again at most every COMMIT_MS however fast the reveal runs.
import { useEffect, useRef, useState } from "react";

import { createSteadyReveal } from "./streamText";

export const COMMIT_MS = 32;

/** The part of `text` to show now. What is there when it mounts shows at once (an answer opened mid-stream). */
export function useSteadyText(text: string): string {
  const [shown, setShown] = useState(text.length);
  const reveal = useRef<ReturnType<typeof createSteadyReveal> | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending = 0;
    let committedAt = 0;
    const commit = () => { timer = null; committedAt = Date.now(); setShown(pending); };
    const r = createSteadyReveal((part: string) => {
      pending = part.length;
      if (!timer) timer = setTimeout(commit, Math.max(0, COMMIT_MS - (Date.now() - committedAt)));
    }, { initial: text });
    reveal.current = r;
    return () => { r.stop(); reveal.current = null; if (timer) clearTimeout(timer); };
    // Made once; what arrives goes to update below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { reveal.current?.update(text); }, [text]);
  return text.slice(0, Math.min(shown, text.length));
}
