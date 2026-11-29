// Whether something on the phone right now would be lost by a restart —
// read by updateOnReturn (lib/updates.ts) before it puts in an update that
// arrived while the app was away. Nothing here knows what a recorder or a
// composer is: each registers itself under its own key the moment it has
// something going, and clears that key the moment it doesn't — recorder.ts
// does this itself whenever its phase isn't idle, and a tab screen with its
// own unsent text does the same from an effect.
const flags = new Set<string>();

export function setBusy(key: string, busy: boolean): void {
  if (busy) flags.add(key);
  else flags.delete(key);
}

export function isBusy(): boolean {
  return flags.size > 0;
}
