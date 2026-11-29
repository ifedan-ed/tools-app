// Charts drawn with react-native-svg the way the website draws its calculator
// charts with Chart.js (public/js/calculators.js): smooth curves, the bands
// between them, percentile labels at the right-hand end spread so they don't
// overlap (with a short leader when moved), the patient's point on top, and a
// legend underneath where the website has one. A touch reads the chart, as
// the website's tooltips do: tap, or slide a finger along it, for each
// curve's value there (and the patient's, on their point); tap the line
// again to put it away.
import { useId, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import * as Haptics from "expo-haptics";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Polygon, Rect, Text as SvgText } from "react-native-svg";

import { nearest, readAt, readingPoints } from "@/lib/chartReadout";

export type Point = { x: number; y: number };

export type Series = {
  points: Point[];
  color: string;
  width?: number;
  dash?: number[];
  /** Written at the line's right-hand end, as the percentile curves are. */
  label?: string;
  /** Shaded down to another series (its index) or to zero. */
  fill?: { to: number | "zero"; color: string };
  /** Straight segments (the website's tension 0), with a dot at each point when `dots`. */
  straight?: boolean;
  dots?: boolean;
  legend?: string;
};

export type Mark = { x: number; y: number; color: string; ring?: string; ringWidth?: number; r?: number; shape?: "circle" | "triangle"; legend?: string };

export type ChartSpec = {
  series: Series[];
  marks: Mark[];
  xLabel: string;
  yLabel: string;
  xMin?: number;
  xMax?: number;
  yMin?: number;
  xStep?: number;
  /** Room on the right for the curve labels. */
  labels?: boolean;
  /** A legend under the chart: lines drawn as short strokes or as points. */
  legend?: "line" | "point";
  /** How a touch reads a curve and the patient's point, as the website's tooltip words them. */
  tip?: { series: (name: string, x: number, y: number) => string; mark: (name: string, x: number, y: number) => string };
};

const INK = "#666666"; // Chart.js's default text colour
const GRID = "rgba(0,0,0,0.05)";
// Taller than the website's 1.6: a phone chart is narrow, and the curve
// labels need the height to sit apart.
const ASPECT = 1.25;
// The phone's own sans-serif; the browser build would otherwise draw SVG
// text in its default serif.
const FONT = Platform.OS === "web" ? "system-ui, -apple-system, Roboto, 'Segoe UI', Helvetica, Arial, sans-serif" : undefined;

// --- scales ---------------------------------------------------------------------

/** The smallest of 1, 2, 2.5, 5 × 10ⁿ at least `raw`. */
function niceStep(raw: number): number {
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}

type Axis = { min: number; max: number; ticks: number[]; step: number };

/** Chart.js's way: bounds on whole steps unless given; a given bound that is
 * not on a step is a tick of its own (the bilirubin chart's 12 and 150). */
function axis(lo: number, hi: number, room: number, spacing: number, fixedMin?: number, fixedMax?: number, fixedStep?: number): Axis {
  if (!(hi > lo)) hi = lo + 1;
  const count = Math.max(2, Math.min(10, Math.floor(room / spacing)));
  const step = fixedStep ?? niceStep(((fixedMax ?? hi) - (fixedMin ?? lo)) / count);
  const min = fixedMin ?? Math.floor(lo / step + 1e-9) * step;
  const max = fixedMax ?? Math.ceil(hi / step - 1e-9) * step;
  const on = (v: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;
  const ticks: number[] = [];
  if (!on(min)) ticks.push(min);
  for (let t = Math.ceil(min / step - 1e-9) * step; t <= max + 1e-9; t += step) ticks.push(Number(t.toFixed(9)));
  if (!on(max)) ticks.push(max);
  // A step tick crowding a bound that is not on a step is left out.
  const out = ticks.filter((t) => t === min || t === max || ((on(min) || t - min >= 0.6 * step) && (on(max) || max - t >= 0.6 * step)));
  return { min, max, ticks: out, step };
}

/** A tick as Chart.js prints it: no trailing zeros, thousands grouped. */
function tickText(v: number, step: number): string {
  const decimals = Math.min(3, (String(step).split(".")[1] || "").length);
  const n = Number(v.toFixed(decimals));
  return Math.abs(n) >= 1000 ? n.toLocaleString("en-US") : String(n);
}

// --- paths ------------------------------------------------------------------------

/** A smooth curve through the points that never overshoots them (monotone
 * cubic), close to Chart.js's tension on these tables. */
function curve(pts: [number, number][], straight = false): string {
  const n = pts.length;
  if (!n) return "";
  if (n < 3 || straight) return pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(2)},${p[1].toFixed(2)}`).join("");
  const dx: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    m[i] = dx[i] ? (pts[i + 1][1] - pts[i][1]) / dx[i] : 0;
  }
  const t: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  t[n - 1] = m[n - 2];
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${(pts[i][0] + h).toFixed(2)},${(pts[i][1] + t[i] * h).toFixed(2)} ${(pts[i + 1][0] - h).toFixed(2)},${(pts[i + 1][1] - t[i + 1] * h).toFixed(2)} ${pts[i + 1][0].toFixed(2)},${pts[i + 1][1].toFixed(2)}`;
  }
  return d;
}

const solid = (color: string) => {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
  return m ? `rgb(${m[1]},${m[2]},${m[3]})` : color;
};

// --- the chart ----------------------------------------------------------------------

export function Chart({ spec, label }: { spec: ChartSpec; label: string }) {
  const [width, setWidth] = useState(0);
  return (
    // The drawing is one image to a screen reader; the reading a touch opens is
    // beside it, not inside it, so its words are read out too. The legend is
    // beside it as well: "chart" holds the drawing and its legend.
    <View testID="chart" onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      {width > 0 ? <Plot spec={spec} width={width} label={label} />
        : <View style={{ aspectRatio: ASPECT }} accessible accessibilityRole="image" accessibilityLabel={label} />}
      {spec.legend ? <Legend spec={spec} /> : null}
    </View>
  );
}

function Plot({ spec, width, label }: { spec: ChartSpec; width: number; label: string }) {
  const clip = `plot${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const height = Math.round(width / ASPECT);
  const left = 46, right = spec.labels ? 36 : 12, top = 8, bottom = 38;
  const pw = width - left - right, ph = height - top - bottom;

  const xs = [...spec.series.flatMap((s) => s.points.map((p) => p.x)), ...spec.marks.map((m) => m.x)];
  const ys = [...spec.series.flatMap((s) => s.points.map((p) => p.y)), ...spec.marks.map((m) => m.y)];
  const X = axis(Math.min(...xs), Math.max(...xs), pw, 34, spec.xMin, spec.xMax, spec.xStep);
  const Y = axis(Math.min(...ys), Math.max(...ys), ph, 30, spec.yMin);
  const sx = (v: number) => left + ((v - X.min) / (X.max - X.min)) * pw;
  const sy = (v: number) => top + ph - ((v - Y.min) / (Y.max - Y.min)) * ph;
  const px = (s: Series) => s.points.map((p) => [sx(p.x), sy(p.y)] as [number, number]);

  // Bands first, then the curves, then labels, then the patient on top.
  const fills = spec.series.map((s, i) => {
    if (!s.fill || s.points.length < 2) return null;
    const a = px(s);
    let d: string;
    if (s.fill.to === "zero") {
      const base = sy(Math.max(Y.min, 0));
      d = `${curve(a, s.straight)}L${a[a.length - 1][0]},${base}L${a[0][0]},${base}Z`;
    } else {
      const other = spec.series[s.fill.to];
      if (!other || other.points.length < 2) return null;
      const b = px(other).reverse();
      d = `${curve(a, s.straight)}${curve(b, other.straight).replace(/^M/, "L")}Z`;
    }
    return <Path key={`f${i}`} d={d} fill={s.fill.color} stroke="none" />;
  });

  // Labels at the right-hand end, spread so neighbours keep 13 px apart.
  const MIN_GAP = 13;
  const tags = spec.labels ? spec.series.filter((s) => s.label && s.points.length).map((s) => {
    const last = s.points[s.points.length - 1];
    return { text: s.label as string, color: solid(s.color), x: sx(last.x), native: sy(last.y), at: sy(last.y) };
  }).sort((a, b) => a.native - b.native) : [];
  for (let k = 1; k < tags.length; k++) if (tags[k].at - tags[k - 1].at < MIN_GAP) tags[k].at = tags[k - 1].at + MIN_GAP;
  for (let k = tags.length - 2; k >= 0; k--) if (tags[k + 1].at - tags[k].at < MIN_GAP) tags[k].at = tags[k + 1].at - MIN_GAP;
  for (const t of tags) t.at = Math.max(top + 6, Math.min(top + ph - 6, t.at));

  // Reading the chart by touch: the finger snaps to the curves' own points.
  const points = readingPoints(spec);
  const [probe, setProbe] = useState<number | null>(null);
  const toData = (px: number) => X.min + ((Math.min(Math.max(px, left), left + pw) - left) / pw) * (X.max - X.min);
  const move = (px: number) => {
    const x = nearest(points, toData(px));
    if (x == null || x === probe) return;
    setProbe(x);
    Haptics.selectionAsync().catch(() => {});
  };
  const slide = Gesture.Pan().runOnJS(true).activeOffsetX([-6, 6]).failOffsetY([-12, 12])
    .onStart((e) => move(e.x)).onUpdate((e) => move(e.x));
  const tap = Gesture.Tap().runOnJS(true).onEnd((e) => {
    if (probe != null && Math.abs(sx(probe) - e.x) < 16) setProbe(null);
    else move(e.x);
  });
  const touch = Gesture.Race(slide, tap);
  const reading = probe != null ? readAt(spec, probe, (m) => Math.abs(sx(m.x) - sx(probe)) < 16) : null;
  const onLeft = probe != null && sx(probe) > left + pw / 2;

  return (
    <GestureDetector gesture={touch}>
    <View collapsable={false}>
    <View accessible accessibilityRole="image" accessibilityLabel={label}>
    <Svg width={width} height={height}>
      <Defs>
        <ClipPath id={clip}><Rect x={left} y={top - 1} width={pw} height={ph + 2} /></ClipPath>
      </Defs>
      {Y.ticks.map((t) => <Line key={`gy${t}`} x1={left} x2={left + pw} y1={sy(t)} y2={sy(t)} stroke={GRID} strokeWidth={1} />)}
      {X.ticks.map((t) => <Line key={`gx${t}`} x1={sx(t)} x2={sx(t)} y1={top} y2={top + ph} stroke={GRID} strokeWidth={1} />)}
      <Line x1={left} x2={left} y1={top} y2={top + ph} stroke="rgba(0,0,0,0.12)" strokeWidth={1} />
      <Line x1={left} x2={left + pw} y1={top + ph} y2={top + ph} stroke="rgba(0,0,0,0.12)" strokeWidth={1} />
      {Y.ticks.map((t) => <SvgText fontFamily={FONT} key={`ty${t}`} x={left - 5} y={sy(t) + 3.5} fontSize={10.5} fill={INK} textAnchor="end">{tickText(t, Y.step)}</SvgText>)}
      {X.ticks.map((t) => <SvgText fontFamily={FONT} key={`tx${t}`} x={sx(t)} y={top + ph + 14} fontSize={10.5} fill={INK} textAnchor="middle">{tickText(t, X.step)}</SvgText>)}
      <SvgText fontFamily={FONT} x={left + pw / 2} y={height - 5} fontSize={12} fontWeight="bold" fill={INK} textAnchor="middle">{spec.xLabel}</SvgText>
      <SvgText fontFamily={FONT} x={12} y={top + ph / 2} fontSize={12} fontWeight="bold" fill={INK} textAnchor="middle" transform={`rotate(-90, 12, ${top + ph / 2})`}>{spec.yLabel}</SvgText>

      <G clipPath={`url(#${clip})`}>
        {fills}
        {spec.series.map((s, i) => (
          <Path key={`s${i}`} d={curve(px(s), s.straight)} fill="none" stroke={s.color} strokeWidth={s.width ?? 1.5}
            strokeDasharray={s.dash?.length ? s.dash.join(" ") : undefined} strokeLinejoin="round" strokeLinecap="butt" />
        ))}
        {spec.series.filter((s) => s.dots).flatMap((s, i) => px(s).map(([x, y], j) => <Circle key={`d${i}-${j}`} cx={x} cy={y} r={3} fill={s.color} />))}
      </G>

      {tags.map((t) => (
        <G key={t.text}>
          {Math.abs(t.at - t.native) > 2 ? <Line x1={t.x} y1={t.native} x2={t.x + 4} y2={t.at} stroke={t.color} strokeOpacity={0.55} strokeWidth={0.8} /> : null}
          {/* A white halo under the label, then the label: drawn twice because
              react-native-svg has no paint-order. */}
          <SvgText fontFamily={FONT} x={t.x + 5} y={t.at + 4} fontSize={11} fontWeight="bold" fill="rgba(255,255,255,0.92)" stroke="rgba(255,255,255,0.92)" strokeWidth={3} strokeLinejoin="round">{t.text}</SvgText>
          <SvgText fontFamily={FONT} x={t.x + 5} y={t.at + 4} fontSize={11} fontWeight="bold" fill={t.color}>{t.text}</SvgText>
        </G>
      ))}

      {spec.marks.map((m, i) => {
        const x = sx(m.x), y = sy(m.y), r = m.r ?? 5;
        return m.shape === "triangle" ? (
          <Polygon key={`m${i}`} points={`${x},${y - r} ${x + r * 0.95},${y + r * 0.7} ${x - r * 0.95},${y + r * 0.7}`} fill={m.color} stroke={m.ring ?? "#ffffff"} strokeWidth={m.ringWidth ?? 1} />
        ) : (
          <Circle key={`m${i}`} cx={x} cy={y} r={r} fill={m.color} stroke={m.ring ?? "#ffffff"} strokeWidth={m.ringWidth ?? 1.8} />
        );
      })}

      {probe != null ? (
        <G>
          <Line x1={sx(probe)} x2={sx(probe)} y1={top} y2={top + ph} stroke="rgba(15,23,42,0.45)" strokeWidth={1} />
          {spec.series.filter((s) => s.legend || s.label).map((s, i) => {
            const y = s.points.find((p) => p.x === probe)?.y;
            return y != null && y >= Y.min && y <= Y.max ? <Circle key={`p${i}`} cx={sx(probe)} cy={sy(y)} r={3.5} fill="#ffffff" stroke={solid(s.color)} strokeWidth={2} /> : null;
          })}
        </G>
      ) : null}
    </Svg>
    </View>
    {reading && reading.lines.length ? (
      <View pointerEvents="none" accessibilityLiveRegion="polite" style={[st.tip, { top: top + 4 }, onLeft ? { left: left + 4 } : { right: right + 4 }]}>
        <Text style={st.tipTitle}>{reading.title}</Text>
        {reading.lines.map((l, i) => (
          <View key={i} style={st.tipRow}>
            <View style={[st.tipSwatch, { backgroundColor: solid(l.color) }]} />
            <Text style={st.tipText}>{l.text}</Text>
          </View>
        ))}
      </View>
    ) : null}
    </View>
    </GestureDetector>
  );
}

function Legend({ spec }: { spec: ChartSpec }) {
  // The website lists the patient first on the bilirubin charts (it is drawn
  // first), and after the curves on the blood-pressure chart.
  const marks = spec.marks.filter((m) => m.legend);
  const lines = spec.series.filter((s) => s.legend);
  const items = spec.legend === "line"
    ? [...marks.map((m) => ({ key: `m${m.legend}`, text: m.legend as string, color: m.color, kind: "stroke" as const })),
       ...lines.map((s) => ({ key: `s${s.legend}`, text: s.legend as string, color: s.color, kind: "stroke" as const }))]
    : [...lines.map((s) => ({ key: `s${s.legend}`, text: s.legend as string, color: s.color, kind: "ring" as const })),
       ...marks.map((m) => ({ key: `m${m.legend}`, text: m.legend as string, color: m.color, kind: m.shape === "triangle" ? "triangle" as const : "dot" as const }))];
  return (
    <View style={st.legend}>
      {items.map((it) => (
        <View key={it.key} style={st.item}>
          <Svg width={14} height={12}>
            {it.kind === "stroke" ? <Line x1={1} x2={13} y1={6} y2={6} stroke={it.color} strokeWidth={2.5} />
              : it.kind === "ring" ? <Circle cx={7} cy={6} r={4.5} fill="rgba(0,0,0,0.06)" stroke={it.color} strokeWidth={1.5} />
              : it.kind === "triangle" ? <Polygon points="7,1 12.5,10.5 1.5,10.5" fill={it.color} />
              : <Circle cx={7} cy={6} r={5} fill={it.color} />}
          </Svg>
          <Text style={st.itemText}>{it.text}</Text>
        </View>
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  // Chart.js's tooltip: dark, white words, a colour box per line.
  tip: { position: "absolute", maxWidth: "72%", backgroundColor: "rgba(0,0,0,0.8)", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6, gap: 3 },
  tipTitle: { color: "#ffffff", fontWeight: "700", fontSize: 12 },
  tipRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  tipSwatch: { width: 10, height: 10, borderWidth: 1, borderColor: "#ffffff" },
  tipText: { color: "#ffffff", fontSize: 12, flexShrink: 1 },
  legend: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 12, rowGap: 6, marginTop: 6 },
  item: { flexDirection: "row", alignItems: "center", gap: 5 },
  itemText: { color: INK, fontSize: 11.5 },
});
