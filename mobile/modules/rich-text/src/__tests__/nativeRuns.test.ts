// nativeParagraph: what the native view is given. Every run has every
// field set; no run is ever without a font size (the view this replaces
// drew such a run at size 0); the phone's text size scales words and
// pictures alike; colours are unsigned ARGB on both platforms.
import { Platform } from "react-native";

import { argb, copyTextOf, nativeParagraph, spokenTextOf, weightOf } from "../nativeRuns";
import type { RichRun } from "../types";

const picture: RichRun = {
  picture: { id: "Ix^2", drawing: { width: 1008.6, height: 844.9, ops: "K . M 0 0 L 1 1 F" }, width: 17, height: 14.3, descent: 0.2 },
  copyText: "x²", spokenText: "x squared",
};

test("every run has a size, weight, colour and the rest, from the paragraph where it has none", () => {
  const p = nativeParagraph([{ text: "Area " }, picture, { text: " here", fontWeight: "bold", fontSize: 12, link: "/a" }],
    { fontSize: 16, lineHeight: 23, color: "#112233" }, 1);
  expect(p.lineHeight).toBe(23);
  expect(p.align).toBe(0);
  const [a, x, b] = p.runs;
  expect(a).toMatchObject({ kind: 0, text: "Area ", size: 16, weight: 400, italic: false, color: 0xff112233, background: 0, link: "" });
  expect(x).toMatchObject({ kind: 1, text: "x²", spoken: "x squared", size: 16, color: 0xff112233, pictureId: "Ix^2",
    viewWidth: 1008.6, viewHeight: 844.9, width: 17, height: 14.3, descent: 0.2 });
  expect(b).toMatchObject({ kind: 0, size: 12, weight: 700, link: "/a" });
  for (const r of p.runs) expect(r.size).toBeGreaterThan(0);
});

test("the text size setting scales words, line height, spacing and pictures alike", () => {
  const p = nativeParagraph([{ text: "a", letterSpacing: 1 }, picture], { fontSize: 16, lineHeight: 20 }, 2);
  expect(p.lineHeight).toBe(40);
  expect(p.runs[0]).toMatchObject({ size: 32, letterSpacing: 2 });
  expect(p.runs[1]).toMatchObject({ size: 32, width: 34, height: 28.6, descent: 0.4 });
});

test("no size, a bad size or a picture with no size is refused, never drawn at 0", () => {
  expect(() => nativeParagraph([{ text: "a" }], { fontSize: 0 }, 1)).toThrow(/font size/);
  expect(() => nativeParagraph([{ text: "a", fontSize: 0 }], { fontSize: 16 }, 1)).toThrow(/font size 0/);
  expect(() => nativeParagraph([{ ...picture, picture: { ...(picture as { picture: object }).picture, width: 0 } } as RichRun], { fontSize: 16 }, 1)).toThrow(/no size/);
});

test("colours: unsigned ARGB on both platforms; an unreadable one refused", () => {
  expect(argb("#ff0000", 0)).toBe(0xffff0000);
  expect(argb(undefined, 7)).toBe(7);
  const os = Platform.OS;
  jest.replaceProperty(Platform, "OS", "android");
  // Android's processColor gives a signed number; the same colour comes out.
  expect(argb("#ff0000", 0)).toBe(0xffff0000);
  jest.replaceProperty(Platform, "OS", os);
  expect(() => argb("not a colour", 0)).toThrow(/not understood/);
});

test("weights as React Native names them", () => {
  expect(weightOf("bold", 400)).toBe(700);
  expect(weightOf("normal", 700)).toBe(400);
  expect(weightOf("600", 400)).toBe(600);
  expect(weightOf(undefined, 500)).toBe(500);
  expect(() => weightOf("heavy" as never, 400)).toThrow();
});

test("alignment, and the text Copy and a screen reader give", () => {
  expect(nativeParagraph([], { fontSize: 14, textAlign: "center" }, 1).align).toBe(1);
  expect(nativeParagraph([], { fontSize: 14, textAlign: "justify" }, 1).align).toBe(3);
  const runs: RichRun[] = [{ text: "So " }, picture, { text: " [3]", link: "c3" }];
  expect(copyTextOf(runs)).toBe("So x² [3]");
  expect(spokenTextOf(runs)).toBe("So x squared [3]");
});
