// Who is signed in on this phone, and where their Ped AI is. Signing out
// clears everything the app kept for that person: cached answers and notes,
// drafts, recordings. A session the server ends (a password changed, an
// administrator's Sign out) clears what the server has too, and keeps what it
// does not for the same person's next sign-in (lib/kept.ts); an account
// disabled is cleared like a sign-out.
import { Platform } from "react-native";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { api, configure, serverUrl, type Ending } from "./api";
import { accountOf, currentOwner, readOwner, setOwner, setSessionOn } from "./kept";
import { finishDictations } from "./mic";
import { holdSending } from "./net";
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
  /** The phone holds somebody's work: whoever is signed in, or the person whose session the server ended. */
  holds: boolean;
  /** Ends this phone's session on the server too (`everywhere`: every session of the account, or it
   * throws and nothing changes), then forgets it. */
  signOut: (everywhere?: boolean) => Promise<void>;
};

const Ctx = createContext<Session | null>(null);
const cleanups = new Set<(ended: boolean) => Promise<void> | void>();
const arrivals = new Set<(account: string | null) => Promise<void>>();

/** Run when the person signs out (or is signed out), before the sign-in screen. `ended`: the server
 * ended the session, so their unsent work stays (lib/kept.ts). */
export function onSignOut(fn: (ended: boolean) => Promise<void> | void): () => void {
  cleanups.add(fn);
  return () => { cleanups.delete(fn); };
}

/** Run before an account is signed in; one that throws keeps it out, its message shown (lib/handover.ts). */
export function onSignIn(fn: (account: string | null) => Promise<void>): () => void {
  arrivals.add(fn);
  return () => { arrivals.delete(fn); };
}

async function leave(ended: boolean) {
  for (const fn of Array.from(cleanups)) {
    try { await fn(ended); } catch { /* keep going */ }
  }
}

// Nothing goes to the server, and nothing it still answers is heard, until somebody signs in.
function stopSending() {
  holdSending(true);
  setSessionOn(false);
  configure(serverUrl(), "", () => {});
}
// Nor before the kept sign-in has been read.
holdSending(true);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [server, setServer] = useState(DEFAULT_SERVER);
  const [signedIn, setSigned] = useState(false);
  const [holds, setHolds] = useState(false);

  // One ending at a time: several requests can hear of it at once, and Sign
  // out may be tapped meanwhile.
  const ending = useRef<Promise<void>>(Promise.resolve());

  // Signing out by choice, or an account disabled: everything goes.
  const forget = useCallback(() => (ending.current = ending.current.catch(() => {}).then(async () => {
    stopSending();
    // The recorder running in the
    // background is this account's, and goes before anything else does: left
    // running, it would keep recording through the sign-in screen and the
    // audio would land in whoever signs in next's list.
    await discardRecording();
    await remove("token");
    await leave(false);
    await setOwner(null).catch(() => {});
    setHolds(false);
    setSigned(false);
  })), []);

  // The server ended the session: what was not sent stays for the same
  // person's next sign-in (lib/kept.ts), and a recording goes on.
  const end = useCallback((why: Ending) => {
    const id = currentOwner();
    if (why === "disabled" || !id) { forget(); return; }
    // Said once: the requests still on their way say it again.
    stopSending();
    ending.current = ending.current.catch(() => {}).then(async () => {
      // Before its screen goes, and its microphone with it.
      await finishDictations().catch(() => {});
      await remove("token");
      await setOwner({ id, endedAt: Date.now() }).catch(() => {});
      await leave(true);
      setSigned(false);
    });
  }, [forget]);

  useEffect(() => {
    (async () => {
      await forgetLeftovers();
      const [s, token, kept] = await Promise.all([load("server"), load("token"), readOwner()]);
      const srv = (TEST_WEB && s) || DEFAULT_SERVER;
      // Signed in: whose work this is, from the token (none kept yet: the
      // first start of a build that keeps it). Signed out: whose it still is.
      const id = token ? accountOf(token) : null;
      const owner = token ? (id ? { id } : null) : kept && { ...kept, endedAt: kept.endedAt ?? Date.now() };
      await setOwner(owner).catch(() => {});
      setHolds(!!owner);
      configure(srv, token || "", end);
      setSessionOn(!!token);
      holdSending(!token);
      setServer(srv);
      setSigned(!!token);
      setReady(true);
    })();
  }, [end]);

  const setSignedIn = useCallback(async (srv: string, token: string) => {
    await ending.current.catch(() => {});
    const id = accountOf(token);
    for (const fn of Array.from(arrivals)) await fn(id);
    await Promise.all([save("server", srv), save("token", token)]);
    configure(srv, token, end);
    setSessionOn(true);
    setHolds(!!id);
    setServer(srv);
    setSigned(true);
    // Last: everything that waited for a sign-in goes now.
    holdSending(false);
  }, [end]);

  const signOut = useCallback(async (everywhere = false) => {
    // Everywhere has to be true before it is said: a failure leaves the person signed in.
    if (everywhere) await api.post("/auth/logout", { everywhere: true });
    else try { await api.post("/auth/logout"); } catch { /* offline: forget anyway */ }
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

  const value = useMemo(() => ({ ready, server, signedIn, holds, setSignedIn, signOut }),
    [ready, server, signedIn, holds, setSignedIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}
