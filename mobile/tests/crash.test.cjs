// What a crash report from the phone app may carry (lib/crash.ts and its
// allow-list lib/crashScrub.ts): the app's version, the device's model and
// system, and the stack. No token, email, phone number, IP address,
// request, breadcrumb or device name may survive, and the SDK must be off
// in development and in the web export.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');

// The SDK and expo-updates talk to native code: here init only records
// what it was given.
const inits = [];
const caught = [];
const stub = (request, exports) => {
  const file = require.resolve(request);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('@sentry/react-native', { init: (o) => inits.push(o), captureException: (e) => caught.push(e) });
stub('@sentry/react', { makeFetchTransport: function makeFetchTransport() {} });
stub('expo-updates', { channel: 'production' });
stub('react-native', { Platform: { OS: 'ios' } });
globalThis.__DEV__ = true;

const { crashOptions, initCrashReports, reportCaught, DSN, TUNNEL } = require('../src/lib/crash.ts');
const { scrubEvent } = require('../src/lib/crashScrub.ts');

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhZGEifQ.c2lnbmF0dXJlLXNpZ25hdHVyZQ';
const EMAIL = 'ada.obi@example.com';
const PHONE = '+234 803 123 4567';

// An event as the React Native SDK hands it to beforeSend, with personal
// data in every place it has been seen to turn up.
function rawEvent() {
  return {
    event_id: 'a1b2c3', timestamp: 1795140000, platform: 'javascript', level: 'fatal',
    release: 'com.pedshub.tools@1.0.0+9', dist: '9', environment: 'production',
    exception: { values: [{
      type: 'TypeError',
      value: `Request https://app.pedshub.com/api/notes?token=${TOKEN} failed for ${EMAIL} (${PHONE}) Bearer ${TOKEN}`,
      mechanism: { type: 'onerror', handled: false, data: { body: 'note: fever 3 days' } },
      stacktrace: { frames: [{
        filename: 'app:///main.jsbundle', function: 'save', lineno: 10, colno: 5, in_app: true,
        vars: { password: 'hunter2', email: EMAIL }, context_line: `const email = "${EMAIL}";`,
      }] },
    }] },
    user: { id: '17', email: EMAIL, ip_address: '{{auto}}', username: 'ada' },
    request: { url: `https://app.pedshub.com/api/login?token=${TOKEN}`, headers: { Authorization: `Bearer ${TOKEN}` }, data: { phone: PHONE } },
    breadcrumbs: [{ message: `signed in as ${EMAIL}` }],
    extra: { session: TOKEN }, tags: { email: EMAIL }, server_name: "Ada's iPhone",
    contexts: {
      device: { name: "Ada's iPhone", model: 'iPhone15,2', family: 'iOS', manufacturer: 'Apple', timezone: 'Africa/Lagos', free_memory: 1 },
      os: { name: 'iOS', version: '18.2', build: '22C152' },
      app: { app_version: '1.0.0', app_build: '9', device_app_hash: 'abc' },
      culture: { locale: 'en-NG' },
    },
    debug_meta: { images: [{ type: 'sourcemap', code_file: 'app:///main.jsbundle', debug_id: '6f2a0c1e-3b4d-4e5f-8a9b-0c1d2e3f4a5b' }] },
    sdk: { name: 'sentry.javascript.react-native', version: '7.11.0', integrations: ['x'] },
  };
}

test('keeps the app version, device model and system, and the stack', () => {
  const out = scrubEvent(rawEvent());
  assert.equal(out.release, 'com.pedshub.tools@1.0.0+9');
  assert.deepEqual(out.contexts.device, { model: 'iPhone15,2', family: 'iOS', manufacturer: 'Apple' });
  assert.deepEqual(out.contexts.os, { name: 'iOS', version: '18.2', build: '22C152' });
  assert.deepEqual(out.contexts.app, { app_version: '1.0.0', app_build: '9' });
  assert.deepEqual(out.exception.values[0].stacktrace.frames[0], { filename: 'app:///main.jsbundle', function: 'save', lineno: 10, colno: 5, in_app: true });
  // The source-map reference stays exact, or the stack cannot be read.
  assert.equal(out.debug_meta.images[0].debug_id, '6f2a0c1e-3b4d-4e5f-8a9b-0c1d2e3f4a5b');
});

test('sends no token, email, phone number, IP, note or person', () => {
  const out = scrubEvent(rawEvent());
  const json = JSON.stringify(out);
  for (const bad of [TOKEN, EMAIL, '803 123 4567', 'hunter2', 'Ada', '{{auto}}', 'fever', 'Lagos']) assert.ok(!json.includes(bad), bad);
  for (const k of ['request', 'breadcrumbs', 'extra', 'tags', 'server_name']) assert.ok(!(k in out), k);
  assert.deepEqual(out.user, { ip_address: null });
});

test('sends nothing for an event with no error in it', () => {
  assert.equal(scrubEvent({ event_id: 'x', contexts: {} }), null);
});

test('options: off in development and on the web, never personal data', () => {
  assert.equal(crashOptions(true, false, null).enabled, false);
  assert.equal(crashOptions(false, true, 'production').enabled, false);
  const store = crashOptions(false, false, 'production');
  for (const [k, v] of Object.entries({
    enabled: true, environment: 'production', sendDefaultPii: false, maxBreadcrumbs: 0, attachScreenshot: false,
    attachViewHierarchy: false, enableCaptureFailedRequests: false, enableAutoSessionTracking: false,
    enableAutoPerformanceTracing: false, tracesSampleRate: 0, sampleRate: 1, enableNativeCrashHandling: true,
  })) assert.equal(store[k], v, k);
  assert.equal(store.beforeBreadcrumb({ message: EMAIL }), null);
  const sent = JSON.stringify(store.beforeSend(rawEvent(), {}));
  assert.ok(!sent.includes(TOKEN) && !sent.includes(EMAIL));
});

test('starts once, with the tools-app DSN, off under the tests', () => {
  initCrashReports();
  initCrashReports();
  assert.equal(inits.length, 1);
  // No key in the app: a placeholder the Tools server replaces. Its path
  // is where the native SDKs post; JavaScript errors go by the fetch
  // transport to the tunnel, with the header the server checks.
  assert.equal(inits[0].dsn, DSN);
  assert.equal(DSN, 'https://tools_app@app.pedshub.com/api/v1/errors/app/0');
  assert.equal(inits[0].tunnel, TUNNEL);
  assert.equal(TUNNEL, 'https://app.pedshub.com/api/v1/errors/app');
  assert.equal(inits[0].transport.name, 'makeFetchTransport');
  assert.deepEqual(inits[0].transportOptions.headers, { 'X-Tools-App': '1' });
  assert.equal(inits[0].enableNativeCrashHandling, true);
  const fs = require('node:fs');
  assert.doesNotMatch(fs.readFileSync(require.resolve('../src/lib/crash.ts'), 'utf8'), /errors\.danvics\.com|[0-9a-f]{32}@/);
  assert.equal(inits[0].enabled, false);
  assert.equal(inits[0].environment, 'production');
});

test('an error a screen boundary caught is reported', () => {
  const e = new Error('boom');
  reportCaught(e);
  assert.deepEqual(caught, [e]);
});
