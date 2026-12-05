// A paragraph of rich text with pictures (formulas) in its lines, drawn by
// the phone's own text view: selectable as one piece of text, copied as
// text, read by VoiceOver and TalkBack with its links. See README.md.
export { RichTextView } from "./src/RichTextView";
export { svgPicture } from "./src/svgPicture";
export { copyTextOf, nativeParagraph, spokenTextOf } from "./src/nativeRuns";
export { isPicture } from "./src/types";
export type { Drawing, NativeParagraph, NativeRun, ParagraphStyle, PictureRun, RichRun, RichTextProps, TextRun } from "./src/types";
