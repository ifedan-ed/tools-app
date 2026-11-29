// The answer while it is still being written (MessageList's StreamingAnswer).
//
// - Revealed a word at a time at a steady pace (lib/steadyText), not in the
//   lumps the stream paints.
// - Only finished markdown is drawn (lib/streamText's liveBlocks): a table
//   from its header, rule and first whole row, then a row at a time; bold,
//   links and maths once they close; a code fence once it closes. Before,
//   the raw text went to Markdown every 120 ms and pipes, asterisks and
//   dollar signs flashed on the screen before snapping into shape.
// - Each finished block is its own Markdown, drawn once and kept (memo on
//   its text): only the growing last block is parsed and drawn again, so a
//   long answer costs no more per paint than a short one, and an equation or
//   diagram already drawn is not loaded again.
// - Citation chips carry the whole answer's numbers: each block numbers on
//   from what the blocks above it cited (lib/citations' citedBeforeEach),
//   so a block whose first citation is [2] shows 2 while it is written, as
//   it does once kept. Parsed alone, it counted from 1 and changed on the
//   hand-off.
// - A new block, and a new row of a table being written, fades in (FadeIn);
//   nothing fades under Reduce Motion.
//
// The answer as kept, when it is done, is drawn whole by Answer, as before.
import { memo, useMemo } from "react";
import { View } from "react-native";

import { citedBeforeEach } from "@/lib/citations";
import { useReduceMotion } from "@/lib/motion";
import { useSteadyText } from "@/lib/steadyText";
import { liveBlocks } from "@/lib/streamText";
import type { Source } from "@/lib/types";
import { Markdown } from "../Markdown";
import { FadeIn } from "./FadeIn";

export function StreamingMarkdown({ text, sources }: { text: string; sources: Source[] }) {
  const shown = useSteadyText(text);
  const fade = !useReduceMotion();
  const blocks = liveBlocks(shown);
  // Each finished block's citations, read once and kept for this answer and
  // its sources (a new list of sources numbers afresh, so `sources` is the
  // dependency even though the factory does not read it).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const citeCache = useMemo(() => new Map<string, number[]>(), [sources]);
  const before = citedBeforeEach(blocks, sources, citeCache);
  return (
    <View testID="streaming-text">
      {blocks.map((block, i) => (block ? <Block key={i} text={block} sources={sources} fade={fade} citedBefore={before[i]} /> : null))}
    </View>
  );
}

type BlockProps = { text: string; sources: Source[]; fade: boolean; citedBefore: number[] };

// Drawn again only when its text, sources, motion or the citations above it
// change; `citedBefore` is a new array on every paint, so it is compared by
// its numbers.
const Block = memo(function Block({ text, sources, fade, citedBefore }: BlockProps) {
  return (
    <FadeIn fade={fade}>
      <Markdown variant="chat" sources={sources} streaming={fade ? "fade" : "still"} citedBefore={citedBefore}>{text}</Markdown>
    </FadeIn>
  );
}, (a: BlockProps, b: BlockProps) => a.text === b.text && a.sources === b.sources && a.fade === b.fade
  && a.citedBefore.join(",") === b.citedBefore.join(","));
