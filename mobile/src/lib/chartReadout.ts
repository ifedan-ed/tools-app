// What a touch on a chart reads out, as the website's chart tooltips do
// (public/js/calculators.js): the value of each curve where the finger is,
// worded by the chart's own `tip`, and the patient's point when the finger
// is on it. The finger snaps to the curves' own points, as Chart.js's
// tooltip does.
import type { ChartSpec } from "@/components/Chart";

export type Readout = { x: number; title: string; lines: { text: string; color: string }[] };

/** The curves' x values, in order: where a reading can be taken. */
export function readingPoints(spec: ChartSpec): number[] {
  const xs = new Set<number>();
  for (const s of spec.series) if (s.legend || s.label) for (const p of s.points) xs.add(p.x);
  return [...xs].sort((a, b) => a - b);
}

/** The reading point nearest x. */
export function nearest(points: number[], x: number): number | null {
  if (!points.length) return null;
  let best = points[0];
  for (const p of points) if (Math.abs(p - x) < Math.abs(best - x)) best = p;
  return best;
}

/** A curve's y at x: its own point there, or between the two around it. */
export function yAt(points: { x: number; y: number }[], x: number): number | null {
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x === x) return p.y;
    const q = points[i + 1];
    if (q && p.x < x && x < q.x) return p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x);
  }
  return null;
}

/** The reading at x, with the patient's point when `onMark` says the finger is on it. */
export function readAt(spec: ChartSpec, x: number, onMark: (m: ChartSpec["marks"][number]) => boolean): Readout {
  const lines: Readout["lines"] = [];
  const tip = spec.tip ?? defaultTip;
  for (const m of spec.marks) if (onMark(m)) lines.push({ text: tip.mark(m.legend || "Patient", m.x, m.y), color: m.color });
  for (const s of spec.series) {
    const name = s.legend || s.label;
    if (!name) continue;
    const y = yAt(s.points, x);
    if (y != null) lines.push({ text: tip.series(name, x, y), color: s.color });
  }
  return { x, title: `${spec.xLabel}: ${Number(x.toFixed(2))}`, lines };
}

const defaultTip: NonNullable<ChartSpec["tip"]> = {
  series: (name, _x, y) => `${name}: ${y.toFixed(1)}`,
  mark: (name, _x, y) => `${name}: ${y.toFixed(1)}`,
};
