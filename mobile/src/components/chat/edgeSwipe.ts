// The chats drawer opens with a swipe to the right that starts in the left
// edge of the chat screen (EDGE_PT). A sideways list that starts at the very
// edge (the starter questions) scrolls with that swipe instead, unless it
// is already at its start: it says so here as each touch begins, and the
// screen reads it before it takes the swipe.
//
// The order is React Native's: the screen's capture handler sees the touch
// start first (and resets this), the list's own onTouchStart runs next, and
// the screen decides on the first move.

/** The left edge a drawer swipe must start in: 16 pt. */
export const EDGE_PT = 16;
/** How far right the finger goes before the drawer opens: 40 pt. */
export const OPEN_AFTER_PT = 40;

let blocked = false;

/** A new touch on the chat screen: nothing has claimed it yet. */
export function touchStarted() {
  blocked = false;
}

/** A sideways list was touched; it keeps the swipe unless it is scrolled to its start. */
export function scrollerTouched(offsetX: number) {
  if (offsetX > 0) blocked = true;
}

export function edgeSwipeBlocked(): boolean {
  return blocked;
}

/** Whether a move is the start of a drawer swipe: from the edge, rightwards, more across than down. */
export function isEdgeSwipe(startX: number, dx: number, dy: number): boolean {
  return startX <= EDGE_PT && dx > 10 && Math.abs(dx) > Math.abs(dy) * 1.5 && !blocked;
}
