// The paragraph as the native view takes it: every run with every field
// set (size, weight, colours as numbers, its link), sizes scaled for the
// phone's text size setting. Pure, so tests hold it; the native side then
// only reads what it is given.
//
// Why here and not in Swift and Kotlin: a default chosen on the native side
// is two defaults that can drift apart, and a missing one there is a silent
// 0. Bluesky's text view, which this replaces, drew a run that had no font
// size of its own at size 0 (invisible) on Android.
import { processColor, type ColorValue, type TextStyle } from "react-native";

import { isPicture, type NativeParagraph, type NativeRun, type ParagraphStyle, type RichRun } from "./types";

/** A colour as unsigned 32-bit ARGB. processColor gives a signed number on
 * Android and an unsigned one on the iPhone; both are made the same here.
 * An unreadable colour throws, never a guessed black. */
export function argb(c: ColorValue | undefined, fallback: number): number {
  if (c === undefined || c === null) return fallback;
  const n = processColor(c);
  if (typeof n !== "number") throw new Error(`RichText: colour ${String(c)} is not understood`);
  return n >>> 0;
}

/** "bold", "normal" or "100" to "900" as a number. */
export function weightOf(w: TextStyle["fontWeight"] | undefined, fallback: number): number {
  if (w === undefined) return fallback;
  if (w === "normal") return 400;
  if (w === "bold") return 700;
  const n = typeof w === "number" ? w : parseInt(String(w), 10);
  if (!(n >= 1 && n <= 1000)) throw new Error(`RichText: font weight ${String(w)} is not understood`);
  return n;
}

const ALIGN: Record<string, 0 | 1 | 2 | 3> = { auto: 0, left: 0, center: 1, right: 2, justify: 3 };

/** The runs and the paragraph's style resolved for the native view.
 * `scale` is the phone's text size setting (1 when the caller turned
 * allowFontScaling off). */
export function nativeParagraph(runs: readonly RichRun[], style: ParagraphStyle, scale: number): NativeParagraph {
  if (!(style.fontSize > 0)) throw new Error("RichText: the paragraph needs a font size above 0");
  if (!(scale > 0)) throw new Error("RichText: the text scale must be above 0");
  const colour = argb(style.color, 0xff000000);
  const weight = weightOf(style.fontWeight, 400);
  const italic = style.fontStyle === "italic";
  const spacing = style.letterSpacing ?? 0;
  const out: NativeRun[] = runs.map((r): NativeRun => {
    if (isPicture(r)) {
      const p = r.picture;
      if (!(p.width > 0) || !(p.height > 0) || !(p.drawing.width > 0) || !(p.drawing.height > 0)) {
        throw new Error(`RichText: picture ${p.id} has no size`);
      }
      return {
        kind: 1, text: r.copyText, spoken: r.spokenText,
        // A picture's text size is the paragraph's: Android's selection
        // handles and the line's own height are measured with it.
        size: style.fontSize * scale, weight, italic, mono: false,
        color: argb(r.color, colour), background: 0, underline: false, strike: false, letterSpacing: 0,
        link: r.link ?? "",
        pictureId: p.id, ops: p.drawing.ops, viewWidth: p.drawing.width, viewHeight: p.drawing.height,
        width: p.width * scale, height: p.height * scale, descent: Math.max(0, p.descent) * scale,
      };
    }
    const size = r.fontSize ?? style.fontSize;
    if (!(size > 0)) throw new Error(`RichText: run "${r.text.slice(0, 20)}" has font size ${size}`);
    return {
      kind: 0, text: r.text, spoken: "",
      size: size * scale, weight: weightOf(r.fontWeight, weight),
      italic: r.fontStyle ? r.fontStyle === "italic" : italic, mono: !!r.monospace,
      color: argb(r.color, colour), background: argb(r.backgroundColor, 0),
      underline: !!r.underline, strike: !!r.strike,
      letterSpacing: (r.letterSpacing ?? spacing) * scale,
      link: r.link ?? "",
      pictureId: "", ops: "", viewWidth: 0, viewHeight: 0, width: 0, height: 0, descent: 0,
    };
  });
  return {
    runs: out,
    // 0: the font's own line height, as Text without one.
    lineHeight: (style.lineHeight ?? 0) * scale,
    align: ALIGN[style.textAlign ?? "auto"] ?? 0,
  };
}

/** The paragraph's text as Copy gives it: words as they are, each picture
 * as its copy text. The native views copy the same (iPhone: by this rule;
 * Android: these are the characters under the pictures). */
export function copyTextOf(runs: readonly RichRun[]): string {
  return runs.map((r) => (isPicture(r) ? r.copyText : r.text)).join("");
}

/** The paragraph as VoiceOver reads it: pictures by their spoken text. */
export function spokenTextOf(runs: readonly RichRun[]): string {
  return runs.map((r) => (isPicture(r) ? r.spokenText : r.text)).join("");
}
