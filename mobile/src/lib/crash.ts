// Crash reports from the phone app to PedsHub's own crash collector
// (GlitchTip, project tools-app; README, "Crash reports"), through the
// Tools server: tools-go (internal/errrelay) checks each report, counts it
// and forwards it with the project's real DSN. GlitchTip 7 neither
// enforces a key's rate limit nor limits a project to its senders, so a key
// in the app would let anyone flood the project: the app holds none.
//
// Two ways in, because the SDK has two senders:
// - JavaScript errors: the fetch transport with `tunnel`, to
//   POST /api/v1/errors/app with the X-Tools-App header. The SDK's default
//   transport hands envelopes to the native SDK, which ignores `tunnel`, so
//   the fetch transport is chosen here on purpose.
// - Native crashes: written and sent by the native SDKs on the next start,
//   to the address they derive from the DSN. The placeholder DSN below puts
//   that on the same server (/api/v1/errors/app/api/0/envelope/), and its
//   key, "tools_app", is what marks those posts (native SDKs cannot add a
//   header).
//
// What a report carries: the app's version and build, the update channel,
// the device's model and system, and the stack of the error. Nothing about
// the person or their patients. The JavaScript side's events go through
// scrubEvent (./crashScrub.ts, the allow-list the web page uses too).
// Crashes in native code are written by the native SDKs and sent on the
// next start without passing through JavaScript, so the options below are
// what keep them clean: no default personal data (no device name, no IP),
// no breadcrumbs, no screenshots or view trees, no session pings and no
// performance traces. The collector scrubs again at ingest.
//
// Off in development (__DEV__: `expo start`) and in the web export the
// browser tests use, so a developer's mistakes never land among real
// phones' crashes.
// The fetch transport of @sentry/react, the browser SDK the React Native
// SDK is built on (it does not re-export it); pinned to the same version.
import { makeFetchTransport } from "@sentry/react";
import * as Sentry from "@sentry/react-native";
import * as Updates from "expo-updates";
import { Platform } from "react-native";

import { dropBreadcrumb, scrubEvent } from "./crashScrub";

// The Tools server, where both senders report.
const SERVER = "https://app.pedshub.com";

// A placeholder, not a key: the server replaces it with the real DSN. Its
// path makes the native SDKs post to SERVER/api/v1/errors/app/api/0/envelope/.
export const DSN = `https://tools_app@${SERVER.slice("https://".length)}/api/v1/errors/app/0`;

// The JavaScript transport's address, and the header the server asks of it.
export const TUNNEL = `${SERVER}/api/v1/errors/app`;
export const APP_HEADER = { "X-Tools-App": "1" };

/** The options the SDK starts with: separate from initCrashReports so a
 * test can read exactly what the app asks of the SDK. */
export function crashOptions(dev: boolean, web: boolean, channel: string | null): Sentry.ReactNativeOptions {
  return {
    dsn: DSN,
    tunnel: TUNNEL,
    transport: makeFetchTransport,
    transportOptions: { headers: APP_HEADER },
    enabled: !dev && !web,
    // The store build's update channel (production, preview): which line
    // of builds a crash came from.
    environment: channel ?? "no-channel",
    sendDefaultPii: false,
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: dropBreadcrumb,
    maxBreadcrumbs: 0,
    attachScreenshot: false,
    attachViewHierarchy: false,
    // A failed request's URL, headers and body are a person's data.
    enableCaptureFailedRequests: false,
    enableAutoSessionTracking: false,
    enableAutoPerformanceTracing: false,
    tracesSampleRate: 0,
    sampleRate: 1,
    // Crashes in native code (Objective-C, Swift, Java, Kotlin, C) too.
    enableNative: true,
    enableNativeCrashHandling: true,
  };
}

let started = false;

/** Start crash reports once, before the first screen renders. */
export function initCrashReports(): void {
  if (started) return;
  started = true;
  Sentry.init(crashOptions(__DEV__, Platform.OS === "web", Updates.channel));
}

/** Report an error a screen's error boundary caught: React hands it to the
 * boundary, so the SDK's global handler never sees it. */
export function reportCaught(error: unknown): void {
  Sentry.captureException(error);
}
