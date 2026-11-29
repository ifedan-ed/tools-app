// Who is signed in on this phone, and where their Ped AI is. Signing out —
// here, or by ending the session on the web — also clears everything the app
// kept for that person: cached answers and notes, drafts, recordings.
import { Platform } from "react-native";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { api, configure } from "./api";
import { discardRecording } from "./recorder";
import { forgetLeftovers, load, remove, save } from "./storage";

// The one server the phone app talks to, built in. Only the web export the
// tests run against (e2e/fixtures.js) reads a stored address, their mock's.
export const DEFAULT_SERVER = "https://app.pedshub.com";
const TEST_WEB = Platform.OS === "web";

type Session = {
  ready: boolean;
  server: string;
  signedIn: boolean;
  setSignedIn: (server: string, token: string) => Promise<void>;
  /** Ends this phone's session on the server too, then forgets it. */
  signOut: () => Promise<void>;
};

const Ctx = createContext<Session | null>(null);
const cleanups = new Set<() => Promise<void> | void>();

/** Run when the person signs out (or is signed out), before the sign-in screen. */
export function onSignOut(fn: () => Promise<void> | void): () => void {
  cleanups.add(fn);
  return () => { cleanups.delete(fn); };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [signedIn, setSigned] = useState(false);

  const forget = useCallback(async () => {
    // By choice or forced (a session the server ended) — however this is
    // reached, the recorder running in the
    // background is this account's, and goes before anything else does: left
    // running, it would keep recording through the sign-in screen and the
    // audio would land in whoever signs in next's list.
    await discardRecording();
    await remove("token");
    for (const fn of Array.from(cleanups)) {
      try { await fn(); } catch { /* keep going */ }
    }
    setSigned(false);
  }, []);

  useEffect(() => {
    (async () => {
      await forgetLeftovers();
      const [s, token] = await Promise.all([load("server"), load("token")]);
      const srv = (TEST_WEB && s) || DEFAULT_SERVER;
      configure(srv, token || "", () => { forget(); });
      setServer(srv);
      setSigned(!!token);
      setReady(true);
    })();
  }, [forget]);

  const setSignedIn = useCallback(async (srv: string, token: string) => {
    await Promise.all([save("server", srv), save("token", token)]);
    configure(srv, token, () => { forget(); });
    setServer(srv);
    setSigned(true);
  }, [forget]);

  const signOut = useCallback(async () => {
    try { await api.post("/auth/logout"); } catch { /* offline: forget anyway */ }
    await forget();
    // Signed out on the phone, on Android as on iPhone, and nothing more: no
    // browser opens. Android used to open the PedsHub SSO address the logout
    // answers with in Chrome, which left the person on PedsHub SSO's "You've
    // logged out" page outside the app (its "Log back into" button opened the
    // website, not the app) and did not end PedsHub SSO's session either:
    // that address ends only this app's sign-in there. PedsHub SSO stays
    // signed in in Chrome as before; docs/authentication.md, "The phone app
    // (PedsHub Tools)".
  }, [forget]);

  const value = useMemo(() => ({ ready, server, signedIn, setSignedIn, signOut }),
    [ready, server, signedIn, setSignedIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}
