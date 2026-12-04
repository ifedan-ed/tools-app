// Whether a screen reader is on (VoiceOver on the iPhone, TalkBack on
// Android), for every part of the app that draws differently for one.
//
// One shared store, not a listener per caller: ReadingText asks on every run
// of text it draws (an answer has hundreds), so each caller only joins a set,
// and the phone is asked once when this module loads and told once of each
// change. The first answer is known before most screens draw, since the
// module loads with the app's first text.
import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

let enabled = false;
const listeners = new Set<() => void>();

function set(value: boolean) {
  if (value === enabled) return;
  enabled = value;
  listeners.forEach((notify) => notify());
}

// Asked once, then kept up to date for the life of the app (the listener is
// never removed: the store lives as long as the module).
AccessibilityInfo.isScreenReaderEnabled().then(set).catch(() => {});
AccessibilityInfo.addEventListener("screenReaderChanged", set);

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

const current = () => enabled;

/** True while VoiceOver or TalkBack is on; the caller draws again when it is turned on or off. */
export function useScreenReader(): boolean {
  return useSyncExternalStore(subscribe, current, current);
}
