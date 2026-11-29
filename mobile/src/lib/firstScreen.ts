// When the first real screen has been drawn, so the splash can go then and
// not before (app/_layout.tsx). Until 2026-11-29 the splash went as soon as
// the sign-in was read; on Android the tab navigator then took about 0.6 s
// to draw, and the phone showed an empty grey screen without even the tab
// bar between the splash and the Assistant. Now the first screen says when
// it is on screen: the tab bar once it is laid out (app/(app)/(tabs)), the
// sign-in screen once it is (app/signin.tsx). Each calls `screenDrawn`; the
// splash goes two frames later, once that frame has been painted.
let drawn = false;
const listeners = new Set<() => void>();

/** Called by the first screens from their outermost view's onLayout. */
export function screenDrawn(): void {
  if (drawn) return;
  drawn = true;
  listeners.forEach((l) => l());
}

/** Runs `fn` once a first screen has been drawn (at once if it already has). */
export function whenScreenDrawn(fn: () => void): () => void {
  if (drawn) { fn(); return () => {}; }
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
