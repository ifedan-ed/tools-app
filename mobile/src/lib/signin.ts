// Signing in, in the app: Tools' own sign-in (the server's
// /api/auth/signin/*, on PedsHub's accounts; docs/authentication.md), the
// same steps as the website's, by the same API, with "app": true so the
// server answers this phone's session token in the body. No browser sheet,
// no redirect, no one-time code: nothing is shared with the phone's browser,
// so the next person on a shared phone starts from the email like anyone else.
//
// The pure parts are here, apart from the screen, so tests can hold them:
// what each answer means for the screen and what a refusal says.
import { ApiError } from "./api";

/** Where this phone's sign-ins are listed (the session's device label);
 * `os` is Platform.OS. */
export function deviceLabel(os: string): string {
  return os === "ios" ? "PedsHub Tools for iPhone" : os === "android" ? "PedsHub Tools for Android" : "PedsHub Tools app";
}

export type Answer = {
  status: "started" | "signed_in" | "second_step" | "setup_second_step" | "code_sent" | "details_needed";
  flow?: string;
  methods?: string[];
  token?: string;
  /** With an app's signed_in: this phone's new known-device token
   * (tools-go internal/signin/knowndevice.go), kept and sent back. */
  known_device?: string;
};

export type Screen =
  | { name: "done"; token: string }
  | { name: "second"; methods: string[] }
  | { name: "setup" }
  | { name: "code" }
  | { name: "password" };

/** What the screen shows after an answer. An app sign-in always gets its
 * token; one without is a server fault, said rather than kept. */
export function screenFor(a: Answer): Screen {
  switch (a.status) {
    case "signed_in":
      if (!a.token) throw new ApiError(500, "Sign-in didn't finish; try again");
      return { name: "done", token: a.token };
    case "second_step":
      return { name: "second", methods: a.methods || [] };
    case "setup_second_step":
      return { name: "setup" };
    case "code_sent":
      return { name: "code" };
    default:
      return { name: "password" };
  }
}

/** The server's refusal, `{ detail: { reason, message } }`, from its JSON. */
export function refusalOf(status: number, data: any): { reason: string; message: string } {
  const d = data?.detail;
  if (d && typeof d === "object" && typeof d.message === "string") return { reason: d.reason || "", message: d.message };
  if (typeof data?.error === "string" && data.error) return { reason: "", message: data.error };
  return { reason: "", message: status === 429 ? "Too many attempts. Try again in a minute." : "Sign-in failed; try again" };
}

/** A refusal as thrown: an ApiError with the reason kept. */
export class SignInError extends ApiError {
  reason: string;
  constructor(status: number, reason: string, message: string) {
    super(status, message);
    this.reason = reason;
  }
}

export type Config = { join: "open" | "invitation" | "closed"; methods: string[]; accountUrl: string | null };

/** The server's sign-in: who may join, the ways in the administrator offers.
 * null: the server has no sign-in set up (said on the screen). Anything else
 * failing is thrown: the screen says the server could not be reached. */
export async function signInConfig(server: string): Promise<Config | null> {
  const res = await fetch(`${server}/api/auth/signin/config`);
  // A server from before this sign-in (it is the server's switch that brings
  // it; the update goes out right after): said, not mistaken for no network.
  if (res.status === 404) throw new ApiError(404, "This server isn't ready for this version of the app yet. Try again in a few minutes.");
  if (!res.ok) throw new ApiError(res.status, "PedsHub Tools could not be reached");
  const data = await res.json();
  if (data?.enabled !== true) return null;
  const join = data.join === "open" || data.join === "closed" ? data.join : "invitation";
  return { join, methods: Array.isArray(data.methods) ? data.methods : [], accountUrl: typeof data.accountUrl === "string" ? data.accountUrl : null };
}

/** Where the last sign-in options the server sent are kept on the phone
 * (AsyncStorage). They are the site's settings (who may join, which ways in),
 * nothing about a person, so they need no secure store. Kept so the sign-in
 * screen shows its email field at once instead of "One moment…" for as long
 * as the server takes to answer (on a slow network, many seconds). */
export const KEPT_OPTIONS_KEY = "pa:signin-options";

/** The kept options read back; anything not a whole Config is no options. */
export function keptOptions(text: string | null): Config | null {
  if (!text) return null;
  try {
    const c = JSON.parse(text);
    if (!c || !Array.isArray(c.methods) || !["open", "invitation", "closed"].includes(c.join)) return null;
    return { join: c.join, methods: c.methods.filter((m: unknown) => typeof m === "string"), accountUrl: typeof c.accountUrl === "string" ? c.accountUrl : null };
  } catch {
    return null;
  }
}

/** Where kept options are read and written: AsyncStorage on the phone,
 * handed in so the tests can hold it in node. */
export type OptionsStore = { get(key: string): Promise<string | null>; set(key: string, v: string): Promise<void>; remove(key: string): Promise<void> };

/** What the sign-in screen knows of the server's options, and when.
 * `ask` reads the kept options (shown at once), then asks the server; its
 * answer replaces them and is kept for next time. `onChange` hears each
 * change: the options and the screen's mode ("ready" with options or while
 * still asking with none kept, "off" when the server says sign-in is not
 * set up, "unreachable" only when it could not be asked and nothing was
 * kept). `settled` is the last ask, for a Continue pressed before the
 * server answered with nothing kept. */
export class SignInOptions {
  current: Config | null = null;
  settled: Promise<void> = Promise.resolve();
  constructor(
    private store: OptionsStore,
    private fetchConfig: (server: string) => Promise<Config | null>,
    private onChange: (c: Config | null, mode: "ready" | "off" | "unreachable", why: string) => void,
  ) {}

  ask(server: string): Promise<void> {
    this.settled = (async () => {
      const kept = keptOptions(await this.store.get(KEPT_OPTIONS_KEY).catch(() => null));
      if (kept && !this.current) { this.current = kept; this.onChange(kept, "ready", ""); }
      try {
        const c = await this.fetchConfig(server);
        this.current = c;
        this.onChange(c, c ? "ready" : "off", "");
        await (c ? this.store.set(KEPT_OPTIONS_KEY, JSON.stringify(c)) : this.store.remove(KEPT_OPTIONS_KEY)).catch(() => {});
      } catch (e: any) {
        const why = e?.status === 404 ? e.message : "";
        this.onChange(this.current, this.current ? "ready" : "unreachable", why);
      }
    })();
    return this.settled;
  }
}

/** Where the phone keeps its known-device token: the app's secure store
 * (lib/storage's load and save, the Keychain / Keystore), handed in so this
 * file stays free of native modules and the tests can hold it in node. */
export type CardStore = {
  load(key: string): Promise<string | null>;
  save(key: string, value: string): Promise<void>;
};

/** The key a server's known-device token is kept under: one per server,
 * since a token only means something to the server that signed it, in the
 * characters the Keychain allows (letters, digits, ".", "-", "_"). */
export function cardKey(server: string): string {
  return `known_device.${server.replace(/^https?:\/\//i, "").replace(/\/+$/, "").replace(/[^A-Za-z0-9._-]/g, "_")}`;
}

/** The token kept for `server`, or undefined. A store that cannot be read
 * is the same as none: the sign-in then counts as from a new device (the
 * stricter count of wrong tries), which is safe, whereas refusing to sign
 * in over a lost token would shut the owner out, the very thing the token
 * is there to prevent. */
async function cardFor(cards: CardStore, server: string): Promise<string | undefined> {
  try {
    return (await cards.load(cardKey(server))) || undefined;
  } catch {
    return undefined;
  }
}

/** POST to the sign-in API, signed out, as the app.
 *
 * Every step carries the phone's known-device token ("known_device"),
 * because the server reads it from whichever step's body it is in: at the
 * start it puts this phone's wrong tries in a count of its own, so a
 * stranger guessing the password elsewhere cannot lock the owner out here;
 * at the finishing step it keeps the same device id in the new token
 * (without it there, the server would mint a new id at every sign-in).
 * A signed-in answer's new token replaces the kept one. The token is never
 * removed at sign-out: it signs nobody in, and keeping it is what makes the
 * next sign-in on this phone a known one. A failed save only costs that. */
export async function post<T>(server: string, path: string, body: Record<string, unknown>, cards: CardStore): Promise<T> {
  const known = await cardFor(cards, server);
  let res: Response;
  try {
    res = await fetch(`${server}/api/auth/signin/${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      // undefined fields are left out by JSON.stringify: no token, no field.
      body: JSON.stringify({ ...body, app: true, known_device: known }),
    });
  } catch {
    throw new SignInError(0, "offline", "PedsHub Tools could not be reached. Check your connection.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const r = refusalOf(res.status, data);
    throw new SignInError(res.status, r.reason, r.message);
  }
  if (data?.status === "signed_in" && typeof data.known_device === "string" && data.known_device) {
    await cards.save(cardKey(server), data.known_device).catch(() => {});
  }
  return data as T;
}

/** The authenticator-app key in groups of four, as people copy it by hand. */
export function groupedKey(secret: string): string {
  return (secret.match(/.{1,4}/g) || []).join(" ");
}
