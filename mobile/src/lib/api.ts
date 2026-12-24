// The Ped AI API (/api) with this phone's session token. The token is the
// app's own sign-in (a year, no idle limit, where the server allows app
// sessions); a 401 means the session was ended — signed out here, or by an
// administrator — and so does a 403 for a disabled account: the app goes
// back to its sign-in screen.

export class ApiError extends Error {
  /** `data`: the server's whole answer, when it sent one (a failed /transcribe's backupId). */
  constructor(public status: number, message: string, public code?: string, public data?: any) {
    super(message);
  }
}

let server = "";
let token = "";
export type Ending = "ended" | "disabled";
let onSignedOut: ((why: Ending) => void) | null = null;

export function configure(nextServer: string, nextToken: string, signedOut: (why: Ending) => void) {
  server = nextServer.replace(/\/+$/, "");
  token = nextToken;
  onSignedOut = signedOut;
}

export function serverUrl() {
  return server;
}

/** The server said this session is over (401): back to sign-in. */
export function signedOutNow() {
  onSignedOut?.("ended");
}

/** The same, for a request sent with the token `used`: one from before a new sign-in says nothing about it. */
function sessionEnded(used: string, data: any) {
  if (used === token) onSignedOut?.(data?.code === "account_disabled" ? "disabled" : "ended");
}

/** This phone's session token, for a website page opened inside the app. */
export function sessionToken() {
  return token;
}

export function authHeaders(): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function message(data: any, status: number): string {
  if (typeof data?.error === "string" && data.error) return data.error;
  if (typeof data?.message === "string" && data.message) return data.message;
  if (status === 429) return "Too many requests — wait a moment and try again";
  if (status === 408) return "The upload took too long and was stopped; it will be sent again";
  return `Something went wrong (${status})`;
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const used = token;
  const headers: Record<string, string> = { ...authHeaders(), Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${server}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, "No connection — check your network");
  }
  let data: any = null;
  const text = await res.text();
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (endsSession(res.status, data)) {
    sessionEnded(used, data);
    throw new ApiError(401, "Signed out");
  }
  if (!res.ok) throw new ApiError(res.status, message(data, res.status), data?.code);
  return data as T;
}

/** The session is over: ended (401), or the account disabled (403). */
export function endsSession(status: number, data: any): boolean {
  return status === 401 || (status === 403 && data?.code === "account_disabled");
}

export const api = {
  get: <T>(path: string) => call<T>("GET", path),
  post: <T>(path: string, body: unknown = {}) => call<T>("POST", path, body),
  put: <T>(path: string, body: unknown = {}) => call<T>("PUT", path, body),
  patch: <T>(path: string, body: unknown = {}) => call<T>("PATCH", path, body),
  del: <T>(path: string) => call<T>("DELETE", path),
};

export type UploadOptions = {
  /** Told how much of the body has gone up (0 to 1), as it goes: the upload then goes by
   * XMLHttpRequest, the one way a phone reports it (fetch never does). */
  onProgress?: (fraction: number) => void;
  /** The same form as XMLHttpRequest sends a file on a phone ({ uri, name, type } parts);
   * `form` itself (Expo's fetch reads a part through bytes()) when absent. */
  xhrForm?: () => FormData;
};

/** Sends a file (a recording) as multipart form data. With `onProgress`, by XMLHttpRequest so the
 * progress is heard; if that request can't be made at all (nothing reached the server), it goes
 * once more by fetch, without progress.
 *
 * A long recording takes minutes to transcribe, and iOS gives up on a request that is silent
 * for 60 s: with "X-Keepalive-Body: 1" (sent both ways) the server answers at once and sends a
 * space every 15 s until the JSON, and an error then names its status in the body
 * (`httpStatus`), read here as the status (src/routes/transcribe.js). A 200 whose JSON never
 * arrived is an error (502 INCOMPLETE_ANSWER), never an empty transcript. */
export async function upload<T>(path: string, form: FormData, opts: UploadOptions = {}): Promise<T> {
  if (opts.onProgress && typeof XMLHttpRequest !== "undefined") {
    try {
      return await uploadByXhr<T>(path, opts.xhrForm ? opts.xhrForm() : form, opts.onProgress);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 0 || e.data?.reached) throw e;
    }
  }
  const used = token;
  let res: Response;
  try {
    res = await fetch(`${server}/api${path}`, { method: "POST", headers: { ...authHeaders(), Accept: "application/json", "X-Keepalive-Body": "1" }, body: form });
  } catch {
    throw new ApiError(0, "No connection — check your network");
  }
  let whole = true;
  const data = await res.json().catch(() => { whole = false; return {}; });
  return keepaliveAnswer<T>(used, res.status, whole, data);
}

/** Reads the answer of a keepalive upload (fetch or XMLHttpRequest alike). With the keepalive
 * the 200 is sent before the work is done, so a connection cut after it (a restart, a proxy
 * reset) leaves spaces and no JSON. That is not "nothing was heard": it is an answer that never
 * came, and the recording waits to be sent again (lib/recordings.ts). */
function keepaliveAnswer<T>(used: string, httpStatus: number, whole: boolean, data: any): T {
  const ok = httpStatus >= 200 && httpStatus < 300;
  if (ok && (!whole || !data || typeof data !== "object" || (data.success === undefined && data.text === undefined))) {
    throw new ApiError(502, "The connection closed before the transcript arrived; it will be sent again", "INCOMPLETE_ANSWER");
  }
  const status = ok && typeof data?.httpStatus === "number" && data.httpStatus >= 400 ? data.httpStatus : httpStatus;
  if (endsSession(status, data)) {
    sessionEnded(used, data);
    throw new ApiError(401, "Signed out");
  }
  if (status >= 400 || !ok) throw new ApiError(status, message(data, status), data?.code, data);
  return data as T;
}

function uploadByXhr<T>(path: string, form: FormData, onProgress: (fraction: number) => void): Promise<T> {
  const used = token;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    // Whether any of the body went: a request cut off after that is not sent a second time.
    let reached = false;
    xhr.open("POST", `${server}/api${path}`);
    for (const [k, v] of Object.entries({ ...authHeaders(), Accept: "application/json", "X-Keepalive-Body": "1" })) xhr.setRequestHeader(k, v);
    if (xhr.upload) {
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable || !e.total) return;
        reached = reached || e.loaded > 0;
        onProgress(Math.min(1, e.loaded / e.total));
      };
    }
    xhr.onload = () => {
      let whole = true;
      let data: any = {};
      try { data = JSON.parse(xhr.responseText || ""); } catch { whole = false; data = {}; }
      try {
        const answer = keepaliveAnswer<T>(used, xhr.status, whole, data);
        onProgress(1);
        resolve(answer);
      } catch (e) {
        reject(e);
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "No connection — check your network", undefined, { reached }));
    xhr.ontimeout = xhr.onerror;
    xhr.send(form);
  });
}
