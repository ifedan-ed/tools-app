# rich-text

A paragraph of rich text with small pictures (formulas) in its lines, drawn
by the phone's own text view: a UITextView on the iPhone, a TextView on
Android. An Expo module (Expo Modules API, Swift and Kotlin) for React
Native's New Architecture.

- Selectable as one text, with the system's long press, handles and menu.
- Copy and Share give each picture's text form ("x²").
- Links are the system's own: tapped, and found and opened by VoiceOver
  and TalkBack.
- Bold, italic, monospace, colour, background, underline, strike-through,
  font size, line height, letter spacing, alignment.
- Sized to its text: the view sets its own height for the width it is
  given, before the frame is drawn.

The browser build has no native view (`src/native.web.ts`): draw React
Native's Text there, as the apps' ReadingText does.

## One module, several copies

This folder is shared: several of our apps carry it, each as its own copy
under the app's `modules/rich-text`. The copies must stay identical, file
for file. A fix goes into every copy in the same round of changes, never
into one app alone.

`CHECKSUM` holds the SHA-256 of the folder (every file but `CHECKSUM`
itself, by path and content; `checksum.cjs` says exactly what is read).
Each app has a test that works the hash out again and fails when it
differs, so a copy edited on its own shows up at once. After a change:

```sh
node modules/rich-text/checksum.cjs --write   # records the new value
```

then copy the whole folder, `CHECKSUM` included, into the other apps. The
same `CHECKSUM` in every app means the copies are the same.

## Use

```tsx
import { RichTextView, svgPicture } from "./modules/rich-text";

const drawing = svgPicture(mathJaxSvg); // once per formula; cache it
<RichTextView
  textStyle={{ fontSize: 16, lineHeight: 23, color: "#222" }}
  runs={[
    { text: "The area is " },
    { picture: { id: "x^2", drawing, width: 17, height: 14, descent: 0.2 }, copyText: "x²", spokenText: "x squared" },
    { text: ". See " },
    { text: "the notes", link: "https://example.org/notes", underline: true, color: "#1a73e8" },
  ]}
  selectable
  onLinkPress={(id) => open(id)}
/>
```

- `textStyle.fontSize` is required; a run takes the paragraph's style for
  anything it leaves out, and every run reaches the native side with every
  field set (`src/nativeRuns.ts`).
- Sizes are points before the phone's text size setting; the view scales
  words and pictures alike (`allowFontScaling`, default on).
- `header` marks a heading: the text view's own heading trait for VoiceOver
  and TalkBack (Android 9 on).
- The view takes its parent's width. In a box that shrinks to its words (a
  chat bubble, a sideways-scrolling code block) pass `fitContent`.
- A picture's `id` names its drawing in the native caches: the same id must
  always mean the same drawing.

## Pictures

`svgPicture(svg)` reads an SVG in the subset MathJax writes (paths, rects,
lines, polygons, circles, ellipses, nested `<svg>` boxes, `<text>`, any
transform, fill and stroke colours) into drawing ops: transforms applied,
relative path commands made absolute, nested boxes as clips
(`src/svgPicture.ts` lists the ops). Anything else (arcs, `<use>`,
gradients) throws, so the caller can show something else rather than a
picture missing a part. The iPhone draws the ops into an image at the
screen's scale (cached by id, size, colour and scale); Android records them
as a Picture per id and colour and replays it at the line's scale.

## Accessibility

Only the system's own: the text view's accessibility, with links as
standard links (`.link` on the iPhone, ClickableSpan on Android). One
change on the iPhone: UIKit's text view reads an attachment as nothing, so
its accessibility value is the paragraph with each picture's `spokenText`
in its place. TalkBack reads a picture's `copyText`, the characters the
picture is drawn over. On the
iPhone a link can be opened only while the view is selectable (UIKit's
rule).

## Known gaps

- iPhone: a long press that lands on a picture selects nothing (UIKit keeps
  a hold on an attachment for its own interaction). A hold on a word next
  to it starts the selection, whose handles then take the picture whole.

## Tests

`src/__tests__` (Jest): the SVG reader and the resolved paragraph. The app
using it stands `src/native.ts` in with a Text in its Jest set-up.
