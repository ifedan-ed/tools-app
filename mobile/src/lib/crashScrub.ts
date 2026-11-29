// What a crash report from the phone app may carry (src/lib/crash.ts).
//
// Twins: the web page's public/js/crash.js (branch main of this repo) and
// danitex's web/src/crash/scrub.ts, which this file was copied from; keep
// the three in step.
//
// The rule: a report says which app version crashed, on what device model
// and system, and where in the code. Nothing about the person or their
// patients: no name, email, phone number, IP address, sign-in token, note
// text, recording or request body. So this is an allow-list, not a
// deny-list: scrubEvent builds a new event from the few fields that are
// needed and drops everything else (user, request, breadcrumbs, extra,
// tags, the device's name, the locale and time zone, source lines around a
// frame). An SDK upgrade that adds a field therefore adds nothing to what
// is sent.
//
// Free text that has to stay (an error's message, a file's address) still
// goes through scrubText, which blanks emails, phone numbers, tokens and
// every URL's query and fragment, as an error message can quote a request
// ("GET /api/x?token=..." failed) or a person's input.
//
// The collector scrubs again at ingest (IP addresses, tokens, emails); this
// is the line that keeps it off the wire in the first place. It imports
// nothing, so the tests load it without the SDK.

/** A Sentry event as the SDKs hand it to beforeSend; read loosely, as each
 * SDK (browser, React Native) has its own type for the same JSON. */
export type CrashEvent = Record<string, unknown>;

const REDACTED = '[redacted]';

// An email address anywhere in a string.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// A JSON Web Token (three base64url parts; sign-in tokens are JWTs).
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
// "Bearer <token>" as an Authorization header is written.
const BEARER = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]+/gi;
// key=value pairs whose key says what they are (token=, password: ...).
const SECRET_PAIR = /\b(access_token|refresh_token|id_token|token|password|passwd|secret|api_key|apikey|code|otp|session|cookie)(["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi;
// A phone number: an optional +, then 7 to 15 digits, which may be split by
// spaces, dots, dashes or brackets (+234 803 123 4567, (0803) 123-4567).
const PHONE = /(?<![\w.])\+?\(?\d[\d\s().-]{5,}\d(?![\w.])/g;
// A long run of letters and digits with no spaces: a key, a hash or a token
// that is not a JWT. 32 and more, so ordinary words and ids stay readable.
const LONG_TOKEN = /\b[A-Za-z0-9_-]{32,}\b/g;
// A URL's query and fragment (after ? or #), up to the end of the URL.
const URL_TAIL = /(https?:\/\/[^\s?#"'<>]*|\/[^\s?#"'<>]*)[?#][^\s"'<>]*/g;

/** Blank what could identify a person or open their account in a string. */
export function scrubText(s: string): string {
  return s
    .replace(URL_TAIL, '$1')
    .replace(JWT, REDACTED)
    .replace(BEARER, `$1 ${REDACTED}`)
    .replace(SECRET_PAIR, `$1$2${REDACTED}`)
    .replace(EMAIL, REDACTED)
    .replace(PHONE, (m) => (m.replace(/\D/g, '').length >= 7 ? REDACTED : m))
    .replace(LONG_TOKEN, REDACTED);
}

/** A file's address in a stack frame or a source-map reference: its query
 * and fragment go (a signed address's token), the path stays exactly as it
 * is, as the server matches it to the uploaded source map by name (a
 * bundle's name carries a long content hash that scrubText would blank). */
export function scrubAddress(s: string): string {
  return s.replace(URL_TAIL, '$1').replace(EMAIL, REDACTED);
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

/** Copy only the named keys whose values are plain strings, numbers or
 * booleans, so nothing nested rides along under an allowed name. */
function pick(from: unknown, keys: readonly string[], clean?: (s: string) => string): Record<string, unknown> | undefined {
  const o = obj(from);
  if (!o) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const v = o[k];
    if (typeof v === 'string') out[k] = clean ? clean(v) : v;
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

// A stack frame: where in the code, never the values in it (vars) or the
// source lines around it (pre_context, context_line, post_context, which
// the server fills from the uploaded source maps instead).
const FRAME_KEYS = ['filename', 'abs_path', 'module', 'function', 'lineno', 'colno', 'in_app', 'platform',
  'instruction_addr', 'symbol_addr', 'image_addr', 'package', 'symbol', 'addr_mode'] as const;
// Text in a frame that can hold an address: its query is blanked.
const FRAME_TEXT = new Set(['filename', 'abs_path', 'module', 'package']);

function scrubStacktrace(v: unknown): Record<string, unknown> | undefined {
  const frames = obj(v)?.frames;
  if (!Array.isArray(frames)) return undefined;
  return {
    frames: frames.map((f) => {
      const o = obj(f) ?? {};
      const out: Record<string, unknown> = {};
      for (const k of FRAME_KEYS) {
        const val = o[k];
        if (typeof val === 'string') out[k] = FRAME_TEXT.has(k) ? scrubAddress(val) : val;
        else if (typeof val === 'number' || typeof val === 'boolean') out[k] = val;
      }
      return out;
    }),
  };
}

function scrubException(v: unknown): Record<string, unknown> | undefined {
  const values = obj(v)?.values;
  if (!Array.isArray(values)) return undefined;
  return {
    values: values.map((e) => {
      const o = obj(e) ?? {};
      const out: Record<string, unknown> = {};
      const type = str(o.type);
      const value = str(o.value);
      if (type) out.type = scrubText(type);
      if (value) out.value = scrubText(value);
      const st = scrubStacktrace(o.stacktrace);
      if (st) out.stacktrace = st;
      // How it was caught (onerror, a promise, the native handler), never
      // the mechanism's data.
      const mech = pick(o.mechanism, ['type', 'handled', 'synthetic', 'is_exception_group', 'exception_id', 'parent_id']);
      if (mech) out.mechanism = mech;
      if (typeof o.thread_id === 'number' || typeof o.thread_id === 'string') out.thread_id = o.thread_id;
      return out;
    }),
  };
}

// The native side's threads (an iPhone or Android crash): their stacks and
// which crashed, never their names (a thread can be named after a task).
function scrubThreads(v: unknown): Record<string, unknown> | undefined {
  const values = obj(v)?.values;
  if (!Array.isArray(values)) return undefined;
  return {
    values: values.map((t) => {
      const o = obj(t) ?? {};
      const out: Record<string, unknown> = {};
      for (const k of ['id', 'crashed', 'current', 'main'] as const) {
        if (typeof o[k] === 'number' || typeof o[k] === 'string' || typeof o[k] === 'boolean') out[k] = o[k];
      }
      const st = scrubStacktrace(o.stacktrace);
      if (st) out.stacktrace = st;
      return out;
    }),
  };
}

// The source map and native symbol references the server needs to turn a
// minified or native stack back into source lines: ids and file names only.
function scrubDebugMeta(v: unknown): Record<string, unknown> | undefined {
  const images = obj(v)?.images;
  if (!Array.isArray(images)) return undefined;
  return {
    images: images.map((i) => {
      const out = pick(i, ['type', 'debug_id', 'code_id', 'code_file', 'debug_file', 'image_addr', 'image_size', 'image_vmaddr', 'arch', 'uuid']) ?? {};
      for (const k of ['code_file', 'debug_file']) if (typeof out[k] === 'string') out[k] = scrubAddress(out[k] as string);
      return out;
    }),
  };
}

/**
 * The event to send, built from scratch out of the allowed fields, or null
 * to send nothing (an event with no error and no message in it).
 */
export function scrubEvent<T extends object>(input: T): T | null {
  const event = input as CrashEvent;
  const out: CrashEvent = {};
  for (const k of ['event_id', 'timestamp', 'platform', 'level', 'release', 'dist', 'environment', 'type'] as const) {
    const v = event[k];
    if (typeof v === 'string' || typeof v === 'number') out[k] = v;
  }
  const exception = scrubException(event.exception);
  if (exception) out.exception = exception;
  const threads = scrubThreads(event.threads);
  if (threads) out.threads = threads;
  // captureMessage's text, scrubbed like an error's.
  const message = str(event.message) ?? str(obj(event.message)?.formatted) ?? str(obj(event.message)?.message);
  if (message) out.message = scrubText(message);
  if (!exception && !threads && !message) return null;
  const debugMeta = scrubDebugMeta(event.debug_meta);
  if (debugMeta) out.debug_meta = debugMeta;
  const sdk = pick(event.sdk, ['name', 'version']);
  if (sdk) out.sdk = sdk;
  // The device's model and system and the app's version, and nothing else
  // of the contexts: not the device's name ("Ada's iPhone"), its time zone,
  // locale, free memory, screen, battery or the browser's full user agent.
  const contexts = obj(event.contexts) ?? {};
  const kept: CrashEvent = {};
  const device = pick(contexts.device, ['model', 'model_id', 'family', 'manufacturer', 'brand', 'arch', 'simulator']);
  const os = pick(contexts.os, ['name', 'version', 'build', 'kernel_version']);
  const app = pick(contexts.app, ['app_version', 'app_build', 'app_identifier', 'build_type']);
  const browser = pick(contexts.browser, ['name', 'version']);
  const runtime = pick(contexts.runtime, ['name', 'version']);
  if (device) kept.device = device;
  if (os) kept.os = os;
  if (app) kept.app = app;
  if (browser) kept.browser = browser;
  if (runtime) kept.runtime = runtime;
  if (Object.keys(kept).length) out.contexts = kept;
  // An empty user with no IP: the SDKs' "{{auto}}" asks the server to fill
  // in the sender's address, and an explicit null is what tells it not to.
  out.user = { ip_address: null };
  return out as unknown as T;
}

/** Breadcrumbs (taps, page addresses, requests, console lines) are a log of
 * what the person did: none are kept. For the SDKs' beforeBreadcrumb. */
export function dropBreadcrumb(): null {
  return null;
}
