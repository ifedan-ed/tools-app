// A sign-in code's link (pedai://qr/<code>, the website's QR read by the
// phone's own camera app) opened while the app is signed out. The router
// can't open the approval screen then and forgets the link, so after signing
// in the person was left on the Assistant with nothing about the computer.
// The code is kept here, in memory only, and the approval screen opens with
// it once they are signed in. Approving still waits for their tap.
import { useEffect, useRef } from "react";
import { Linking, Platform } from "react-native";
import { router } from "expo-router";

import { codeFromScan } from "./approveSignin";

// The website shows a sign-in's codes for 8 minutes at most (120 s each,
// renewed three times: tools-go docs/signin.md). After that it is not asked about.
export const KEEP_MS = 10 * 60_000;

/** The code in a link that opened the app. The browser build, which only the
 * tests run, is opened at its own page's address instead. */
function codeFromLink(url: string): string | null {
  return codeFromScan(Platform.OS === "web" ? url.replace(/^https?:\/\/[^/]+\//, "pedai://") : url);
}

/** The link kept while signed out. Its three calls are what the hook below hears. */
export class KeptLink {
  private kept: { code: string; at: number } | null = null;
  private ready = false;
  private signedIn = false;

  /** A link opened the app. Signed in, the router shows it itself. */
  opened(url: string | null, now: number): void {
    const code = url ? codeFromLink(url) : null;
    if (code && !(this.ready && this.signedIn)) this.kept = { code, at: now };
  }

  /** The stored sign-in was read, or the person signed in or out: the code to show now, once. */
  session(ready: boolean, signedIn: boolean, now: number): string | null {
    const justSignedIn = this.ready && !this.signedIn && signedIn;
    const wasSignedIn = !this.ready && ready && signedIn; // the router had the link
    this.ready = ready;
    this.signedIn = signedIn;
    const kept = this.kept;
    if (justSignedIn || wasSignedIn) this.kept = null;
    return justSignedIn && kept && now - kept.at < KEEP_MS ? kept.code : null;
  }
}

export function useLinkAfterSignIn(ready: boolean, signedIn: boolean): void {
  const link = useRef<KeptLink | null>(null);
  link.current ??= new KeptLink();
  useEffect(() => {
    const opened = (url: string | null) => link.current?.opened(url, Date.now());
    Linking.getInitialURL().then(opened, () => {});
    const sub = Linking.addEventListener("url", (e) => opened(e.url));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    const code = link.current?.session(ready, signedIn, Date.now());
    if (code) router.push({ pathname: "/qr/[code]", params: { code } });
  }, [ready, signedIn]);
}
