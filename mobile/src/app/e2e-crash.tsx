// The crash-report check, in builds with the "e2e" profile only: opening
// pedai://e2e-crash?stamp=<text> throws while this screen renders, so the
// root layout's ErrorBoundary (app/_layout.tsx) reports it through the same
// path a real screen's error takes (lib/crash.ts: the fetch transport, the
// Tools server's /api/v1/errors/app, GlitchTip project tools-app). The
// stamp goes into the message so the event can be found in GlitchTip. It
// exists because a crash report can only be proved end to end from a real
// build on a real device or emulator; nothing else in the app raises an
// error on purpose. Any other build sends the link to the start.
import { useEffect } from "react";
import { router, useLocalSearchParams } from "expo-router";

const E2E = process.env.EXPO_PUBLIC_E2E === "1";

/** The error the check raises; a named function, so the symbolicated stack
 * in GlitchTip shows this file and this function's name, not minified code. */
function raiseCrashReportCheck(stamp: string): never {
  throw new Error(`Crash-report check ${stamp}`);
}

export default function E2ECrash() {
  const { stamp } = useLocalSearchParams<{ stamp?: string }>();
  useEffect(() => {
    if (!E2E) router.replace("/");
  }, []);
  if (E2E) raiseCrashReportCheck(stamp || "no-stamp");
  return null;
}
