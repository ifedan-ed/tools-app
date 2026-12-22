// The QR scanner's edges that need no phone: a build without the camera
// module (lib/qrCamera.ts), the store build that brings it (app.json), and a
// sign-in link opened while signed out (lib/linkAfterSignIn.ts). The scanner
// on the screen is e2e/qr-scan.spec.js.
require('./ts-hook.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');

let native = null;   // what the phone answers for ExpoCamera
let loaded = 0;      // times the camera package was loaded
let packaged = true; // whether the package is in the JavaScript at all
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === 'expo') return { requireOptionalNativeModule: (name) => (name === 'ExpoCamera' ? native : null) };
  if (request === 'expo-camera') {
    loaded += 1;
    if (!packaged) throw new Error("Cannot find module 'expo-camera'");
    return { CameraView: 'CameraView', useCameraPermissions: () => [] };
  }
  if (request === 'react-native') return { Linking: {}, Platform: { OS: 'ios' } };
  if (request === 'expo-router') return { router: {} };
  return load.call(this, request, ...rest);
};

function fresh() {
  const file = require.resolve('../src/lib/qrCamera.ts');
  delete require.cache[file];
  loaded = 0;
  return require(file).qrCamera;
}

test('a build without the camera module never loads the package: typing only', () => {
  native = null;
  const qrCamera = fresh();
  assert.equal(qrCamera(), null);
  assert.equal(loaded, 0);
});

test('a build with it has the camera, loaded once; a missing package is no crash', () => {
  native = {};
  let qrCamera = fresh();
  assert.equal(qrCamera().CameraView, 'CameraView');
  qrCamera();
  assert.equal(loaded, 1);
  packaged = false;
  qrCamera = fresh();
  assert.equal(qrCamera(), null);
  packaged = true;
});

test('the store build: the module, one sentence for photos and scanning, no recording asked for', () => {
  const app = require('../app.json').expo;
  const plugin = (name) => app.plugins.find((p) => Array.isArray(p) && p[0] === name)[1];
  const camera = plugin('expo-camera');
  assert.match(camera.cameraPermission, /take a photo.*scan the code on a computer you are signing in to/);
  // Each plugin writes the iPhone's one sentence, so they must be the same.
  assert.equal(plugin('expo-image-picker').cameraPermission, camera.cameraPermission);
  assert.equal(plugin('expo-audio').microphonePermission, camera.microphonePermission);
  assert.equal(camera.recordAudioAndroid, false);
});

test('a link opened signed out is shown once, after signing in, and not when old', () => {
  const { KeptLink, KEEP_MS } = require('../src/lib/linkAfterSignIn.ts');
  const URL = 'pedai://qr/XKX74N6F';
  const signedOut = (order) => { const k = new KeptLink(); order.forEach((step) => step(k)); return k; };
  const out = (k) => assert.equal(k.session(true, false, 0), null);
  const link = (k) => k.opened(URL, 0);
  // The app started by the link, read before or after the stored sign-in; and running already.
  for (const order of [[link, out], [out, link]]) {
    const k = signedOut(order);
    assert.equal(k.session(true, true, 1000), 'XKX74N6F');
    assert.equal(k.session(true, false, 2000), null);
    assert.equal(k.session(true, true, 3000), null, 'once');
  }
  assert.equal(signedOut([out, link]).session(true, true, KEEP_MS), null, 'old');
  const other = signedOut([out]);
  for (const url of [null, 'pedai://record?start=1', 'https://app.pedshub.com/qr/XKX74N6F']) other.opened(url, 0);
  assert.equal(other.session(true, true, 1), null);
  // Signed in already: the router opened it, and it does not come back later.
  const inside = new KeptLink();
  inside.opened(URL, 0);
  assert.equal(inside.session(true, true, 0), null);
  inside.opened(URL, 0);
  inside.session(true, false, 1);
  assert.equal(inside.session(true, true, 2), null);
});

test('the web link opens the approval screen; any other address goes on as it came', () => {
  const { redirectSystemPath } = require('../src/app/+native-intent.tsx');
  const go = (path) => redirectSystemPath({ path, initial: true });
  assert.equal(go('https://app.pedshub.com/qr#XKX74N6F'), '/qr/XKX74N6F');
  for (const path of ['pedai://qr/XKX74N6F', 'pedai://record?start=1', 'https://pedshub.com/qr#XKX74N6F', '/notes', '']) assert.equal(go(path), path);
});
