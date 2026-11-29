// Over-the-air updates (expo-updates), kept out of the way of starting.
//
// Until 2026-11-29 a cold start held the splash while it asked for an update
// (up to 1.5 s), downloaded one (up to 10 s) and restarted on it at once.
// That held every start on a slow network, and the restart showed
// expo-updates' reload screen (white, with a spinner), so a phone fresh from
// the store (always behind the newest update) opened on a splash, then a
// white screen, then the app. Now nothing waits:
//   - at a start the app opens on what it has; `checkInBackground` asks and
//     downloads behind it, and a downloaded update starts by itself at the
//     next cold start (expo-updates launches the newest one it has);
//   - coming back after AWAY_MS on a tab's own page with nothing busy it
//     still goes in at once (`updateOnReturn`), on a reload screen in the
//     app's own colours.
import { AppState } from "react-native";
import * as Updates from "expo-updates";

import { isBusy } from "./busy";
import { colors } from "./theme";

/** Asks for an update and downloads it, behind the screen; never restarts. */
export function checkInBackground(): void {
  if (__DEV__ || !Updates.isEnabled) return;
  Updates.checkForUpdateAsync()
    .then((found) => (found.isAvailable ? Updates.fetchUpdateAsync() : null))
    .catch(() => { /* offline, or the server busy: asked again on return */ });
}

// Back after a while away. An iPhone resumes an app rather than starting it,
// so a start is rarer than it sounds; an update waiting when the app comes
// back is put in at once, but only on a screen where a restart loses nothing
// (a tab's own page, never a session, a recording or a form in progress) —
// `safeHere` says which page it is, and lib/busy.ts says whether anything on
// it (or the app-wide recorder, wherever it was started) is mid-something.
const AWAY_MS = 5 * 60_000;

export function updateOnReturn(safeHere: () => boolean): () => void {
  let hiddenAt = 0;
  const sub = AppState.addEventListener("change", async (state) => {
    if (state !== "active") {
      hiddenAt ||= Date.now();
      return;
    }
    const away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    if (away < AWAY_MS || __DEV__ || !Updates.isEnabled) return;
    try {
      const found = await Updates.checkForUpdateAsync();
      if (!found.isAvailable) return;
      await Updates.fetchUpdateAsync();
      if (!safeHere() || isBusy()) return;
      // The app's own ground and a spinner in its blue while the new code
      // loads (expo-updates' default reload screen is plain white).
      await Updates.reloadAsync({
        reloadScreenOptions: { backgroundColor: colors.bg, spinner: { enabled: true, color: colors.primary }, fade: true },
      });
    } catch {
      // The next start puts it in.
    }
  });
  return () => sub.remove();
}
