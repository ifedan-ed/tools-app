import { useEffect, useRef, useState } from "react";
import { AppState, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { DefaultTheme, ErrorBoundary as ScreenError, SplashScreen, Stack, ThemeProvider, usePathname } from "expo-router";
import type { ErrorBoundaryProps } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { RecorderProvider } from "@/components/RecorderProvider";
import { NowRecordingBar } from "@/components/NowRecordingBar";
import { SyncBar } from "@/components/SyncBar";
import { ToastHost } from "@/components/ui";
import { createSplitPersister } from "@/lib/cachePersister";
import { whenScreenDrawn } from "@/lib/firstScreen";
import { cacheShelf } from "@/lib/cacheShelf";
import { holdsPictures } from "@/lib/chats";
import { initCrashReports, reportCaught } from "@/lib/crash";
import { forgetAllAnswers } from "@/lib/chatStreams";
import { clearSharedImages } from "@/lib/imageShare";
import { forgetExpired, forgetWork, handOver } from "@/lib/handover";
import { useLinkAfterSignIn } from "@/lib/linkAfterSignIn";
import { isOnline, onOnlineChange } from "@/lib/net";
import { flush, onSynced } from "@/lib/outbox";
import { processRecordings } from "@/lib/recordings";
import { clearBackupCache } from "@/lib/scribe/backups";
import { flushDrafts } from "@/lib/scribe/drafts";
import { saveWaiting } from "@/lib/scribe/save";
import { writeWaiting } from "@/lib/scribe/write";
import { onSignIn, onSignOut, SessionProvider, useSession } from "@/lib/session";
import { colors } from "@/lib/theme";
import { checkInBackground, updateOnReturn } from "@/lib/updates";

// Crash reports start first, so an error while the app starts is caught
// too (lib/crash.ts; off in development).
initCrashReports();

const WEEK = 7 * 24 * 3600_000;

// What the server said last time stays on the phone (a week), so the app
// opens at once and works without a connection; whenever there is one, the
// screen is refreshed from the server. Offline, requests wait instead of failing.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, gcTime: WEEK, retry: 1, networkMode: "offlineFirst", refetchOnReconnect: false, refetchOnWindowFocus: false },
    mutations: { networkMode: "offlineFirst" },
  },
});

// One encrypted file per query (lib/cachePersister, lib/cacheShelf): Scribe's
// notes and the chats are kept on the phone, but never as plain text. The
// cache kept before 2026-11-29 as one AsyncStorage value ("pa:cache") is
// read once, if it still can be, and deleted.
const LEGACY_KEY = "pa:cache";
const persister = createSplitPersister({
  shelf: cacheShelf,
  legacy: {
    read: async () => {
      const text = await AsyncStorage.getItem(LEGACY_KEY);
      return text ? JSON.parse(text) : undefined;
    },
    remove: () => AsyncStorage.removeItem(LEGACY_KEY),
  },
});

// Staying in step with the server: send what's waiting on the phone first
// (changes, then recordings to transcribe), then refresh what's on screen —
// when the app comes to the front, when the connection comes back, and every
// minute while it's open (so work done on the web shows up here too). Scribe
// notes waiting to be saved or written go then too.
function resync() {
  if (!isOnline()) return;
  flush().then(() => queryClient.invalidateQueries({ refetchType: "active" }));
  processRecordings();
  // Scribe notes waiting to be saved or written — also those that failed to reach the server while the
  // phone counted as online (a server restarting, a dropped connection NetInfo never saw).
  saveWaiting();
  writeWaiting();
}
AppState.addEventListener("change", (s) => {
  if (s === "active") resync();
  // Leaving the app: Scribe changes still waiting their 400 ms are written now (lib/scribe/drafts.ts PERSIST_MS).
  else flushDrafts();
});
onSynced(() => queryClient.invalidateQueries({ refetchType: "active" }));
onOnlineChange(resync);
setInterval(() => { if (AppState.currentState === "active") resync(); }, 60_000);

// Signing out leaves nothing of the person behind on the phone. A session the
// server ended leaves only what was not sent, for their next sign-in.
onSignOut(async (ended) => {
  // First: an answer still being written would otherwise save into, and show
  // in, the next person's chats.
  forgetAllAnswers();
  queryClient.clear();
  await persister.removeClient();
  if (ended) await flushDrafts();
  else await forgetWork();
  clearBackupCache();
  clearSharedImages();
});
onSignIn(handOver);
forgetExpired();

const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.bg, card: colors.card, text: colors.text, border: colors.border, primary: colors.primary },
};

// The splash stays up until the first screen is drawn with what the phone
// has: the stored sign-in read (so no screen asks the server anything before
// it has this phone's token) and the saved cache restored (so the Assistant
// opens on the person's greeting and chats, the lists on their rows, not on
// an empty screen that fills a moment later). It goes on the first frame of
// the app's own screen, in the app's own colour, so nothing blank shows
// between the splash and the app. Nothing on the network is waited for: an
// update is looked for behind the screen (lib/updates), and screens refresh
// themselves once they are up.
SplashScreen.preventAutoHideAsync().catch(() => {});

// How long the splash waits for the saved cache (2.5 s). Restoring takes a
// few hundred milliseconds even with a full cache (MAX_TOTAL_CHARS); past
// this the screens are drawn anyway, with their placeholders, and fill in
// when it is done. docs/limits.md (the app).
const RESTORE_WAIT_MS = 2500;
// The longest the splash stays once the app is ready, for a first screen
// that does not report itself (1.5 s). docs/limits.md (the app).
const FIRST_SCREEN_MAX_MS = 1500;
let restoredOnce = false;
const restoredListeners = new Set<() => void>();
function markRestored() {
  restoredOnce = true;
  restoredListeners.forEach((l) => l());
}

/** True once the saved cache has been restored (or failed, or took too long). */
function useCacheRestored(): boolean {
  const [done, setDone] = useState(restoredOnce);
  useEffect(() => {
    if (done) return;
    const finish = () => setDone(true);
    restoredListeners.add(finish);
    const t = setTimeout(finish, RESTORE_WAIT_MS);
    return () => { restoredListeners.delete(finish); clearTimeout(t); };
  }, [done]);
  return done;
}

const TAB_PAGES = new Set(["/", "/scribe", "/tools", "/resources", "/more"]);

function RootNavigator() {
  const { ready: sessionRead, signedIn } = useSession();
  const restored = useCacheRestored();
  const ready = sessionRead && restored;
  // A sign-in code opened from the phone's camera while signed out shows once signed in.
  useLinkAfterSignIn(ready, signedIn);
  // A waiting update goes in on the way back to the app, from a tab's own page only.
  const pathname = usePathname();
  const here = useRef(pathname);
  useEffect(() => { here.current = pathname; }, [pathname]);
  useEffect(() => updateOnReturn(() => TAB_PAGES.has(here.current)), []);
  // Once the first screen is drawn (lib/firstScreen: the tab bar or the
  // sign-in screen laid out), the splash goes two frames later, when that
  // frame has been painted; only then is an update looked for. A route that
  // reports nothing (a link to a page of its own) still lets the splash go
  // FIRST_SCREEN_MAX_MS after the app is ready, so the splash can never stay.
  useEffect(() => {
    if (!ready) return;
    let done = false;
    const hide = () => {
      if (done) return;
      done = true;
      requestAnimationFrame(() => requestAnimationFrame(() => SplashScreen.hide()));
      checkInBackground();
    };
    const stop = whenScreenDrawn(hide);
    const t = setTimeout(hide, FIRST_SCREEN_MAX_MS);
    return () => { stop(); clearTimeout(t); };
  }, [ready]);
  if (!ready) return null;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="signin" options={{ animation: "fade" }} />
      </Stack.Protected>
    </Stack>
    </View>
  );
}

// The app-wide recorder, told when sign-in has been read and whether anyone is
// signed in, or somebody's work is kept: a recording lost to a kill is looked for then (RecorderProvider).
function Recorder() {
  const { ready, holds, signedIn } = useSession();
  return <RecorderProvider ready={ready} signedIn={signedIn || holds} />;
}

// Signed out, the bar shows only a recording that goes on, to stop it.
function RootBar() {
  const { signedIn } = useSession();
  return <NowRecordingBar placement="root" locked={!signedIn} />;
}

// An error on a screen shows on that screen, with a way to try again, instead
// of closing the app; it is reported first, as the boundary keeps it from
// the crash reporter's global handler. (The SDK's own Sentry.wrap is not
// used: it adds touch breadcrumbs, a profiler and a feedback widget, none
// of which a report here carries, and catches no error itself.)
export function ErrorBoundary(props: ErrorBoundaryProps) {
  useEffect(() => { reportCaught(props.error); }, [props.error]);
  return <ScreenError {...props} />;
}

export default function RootLayout() {
  // The phone's own gestures (a chart read by touch) need their root here.
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
      <PersistQueryClientProvider client={queryClient} onSuccess={markRestored} onError={markRestored}
        persistOptions={{ persister, maxAge: WEEK, buster: "1", dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === "success" && !q.meta?.noPersist && !holdsPictures(q.state.data) } }}>
        <SessionProvider>
          <ThemeProvider value={theme}>
            <ToastHost>
              <StatusBar style="dark" />
              {/* The app sits above the recording bar with a safe area of its
                  own, so the bar takes the bottom edge instead of covering
                  the tab bar or a message box. */}
              <View style={{ flex: 1 }}>
                <SafeAreaProvider>
                  <RootNavigator />
                </SafeAreaProvider>
                <RootBar />
              </View>
              <Recorder />
              <SyncBar />
            </ToastHost>
          </ThemeProvider>
        </SessionProvider>
      </PersistQueryClientProvider>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
