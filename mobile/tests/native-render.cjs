// Draws the app's real components in Node, as the iPhone (or Android) would
// lay out their text, so a test can walk what was drawn: react-dom/server's
// renderToStaticMarkup over a small stand-in for react-native, read back with
// jsdom.
//
// What is real: the app's components (through ts-hook.cjs), the markdown
// library's renderer (its dist is JSX, compiled here as it loads), and the
// iPhone text view's own JavaScript (@bsky.app/react-native-uitextview: the
// part that decides which run gets which style). Only the native views are
// stand-ins, each drawn as an element that records what native would get:
//
// - <rn-block>: the UITextView a selectable block becomes on the iPhone;
// - <rn-run>: one of its runs, with the style the native run is given (as
//   JSON in data-style), its press handler and accessibility props;
// - <rn-text>, <rn-view>, <rn-pressable>: React Native's Text, View and
//   Pressable (any other react-native export is a plain <rn-view>).
//
// Anything else the app imports that needs a phone (expo-image, the web
// view, routing) is a stand-in that draws its children; see REAL.
require('./ts-hook.cjs');
const fs = require('fs');
const Module = require('module');
const path = require('path');
const ts = require('typescript');
const React = require('react');
// Loaded before the stand-ins are in place: they are Node's own, not the app's.
const { renderToStaticMarkup } = require('react-dom/server');
const { JSDOM } = require('jsdom');

/** The platform the stand-in reports (Platform.OS); set before rendering. */
const platform = { OS: 'ios' };

/** The screen reader the stand-in AccessibilityInfo reports; `setScreenReader` tells the app as the phone would. */
let screenReaderListener = null;
function setScreenReader(on) {
  if (screenReaderListener) screenReaderListener(on);
}

// ── react-native ────────────────────────────────────────────────────────
function flatten(style) {
  if (!style) return {};
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
  return { ...style };
}

/** A host element of the stand-in: its React Native props as data attributes, its children as they are. */
function host(tag) {
  return function Host({ children, style, ...props }) {
    const attrs = { 'data-style': JSON.stringify(flatten(style)) };
    for (const key of ['accessibilityRole', 'accessibilityLabel', 'selectable', 'numberOfLines', 'testID']) {
      if (props[key] !== undefined && props[key] !== null) attrs[`data-${key.toLowerCase()}`] = String(props[key]);
    }
    if (props.onPress) attrs['data-onpress'] = 'true';
    if (props.onLongPress) attrs['data-onlongpress'] = 'true';
    const kids = typeof children === 'function' ? children({ pressed: false }) : children;
    return React.createElement(tag, attrs, kids);
  };
}

const Text = host('rn-text');
const View = host('rn-view');
const Pressable = host('rn-pressable');
const noop = () => {};
/** A react-native object (Keyboard, Linking…) with every call the stand-in doesn't name answering harmlessly. */
const lenient = (object) => new Proxy(object, { get: (t, key) => (key in t ? t[key] : () => ({ remove: noop })) });
const named = {
  Text, View, Pressable,
  ScrollView: View, Modal: ({ visible, children }) => (visible === false ? null : React.createElement(View, null, children)),
  TouchableOpacity: Pressable, TouchableHighlight: Pressable, TouchableWithoutFeedback: Pressable,
  ActivityIndicator: View, Image: View, TextInput: View, FlatList: View, KeyboardAvoidingView: View, SafeAreaView: View,
  StyleSheet: { create: (s) => s, flatten, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {} },
  Platform: { get OS() { return platform.OS; }, select: (o) => (platform.OS in o ? o[platform.OS] : o.default), Version: 18 },
  AccessibilityInfo: {
    isScreenReaderEnabled: () => Promise.resolve(false),
    isReduceMotionEnabled: () => Promise.resolve(false),
    addEventListener: (event, fn) => { if (event === 'screenReaderChanged') screenReaderListener = fn; return { remove: noop }; },
    announceForAccessibility: noop,
  },
  Linking: { openURL: () => Promise.resolve() },
  Keyboard: { dismiss: noop, addListener: () => ({ remove: noop }) },
  Dimensions: { get: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }), addEventListener: () => ({ remove: noop }) },
  useWindowDimensions: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
  Animated: { View, Text, Value: class { constructor(v) { this.v = v; } interpolate() { return this; } setValue() {} }, timing: () => ({ start: noop }), loop: () => ({ start: noop, stop: noop }) },
  Easing: new Proxy({}, { get: () => () => noop }),
};
// Any other export: a component name draws as a View; a hook or helper answers nothing.
const reactNative = new Proxy(named, {
  get: (t, key) => {
    if (key in t) return typeof t[key] === 'object' && t[key] && !Array.isArray(t[key]) ? lenient(t[key]) : t[key];
    if (typeof key !== 'string') return undefined;
    return /^[A-Z]/.test(key) ? View : () => undefined;
  },
});

// ── The iPhone text view's native parts ─────────────────────────────────
const RNUITextViewNative = host('rn-block');
const RNUITextViewChildNative = host('rn-run');
function RunNative(props) {
  // The native run draws `text`, not children.
  return React.createElement(RNUITextViewChildNative, props, props.text);
}

// ── Stand-ins for what needs a phone ────────────────────────────────────
// A stand-in module: any export, any property of one, and anything one
// returns is the stand-in again, so setup code at the top of an app module
// (a listener registered, a store made) runs through harmlessly; drawn as a
// component, it draws its children.
const REACT_STATICS = new Set(['prototype', 'defaultProps', 'contextTypes', 'childContextTypes', 'contextType', 'getDerivedStateFromProps', 'propTypes', '$$typeof', 'then', 'toJSON']);
const stub = new Proxy(() => {}, {
  get: (_target, key) => {
    if (key === '__esModule') return true;
    if (key === 'displayName') return 'Stub';
    if (key === Symbol.toPrimitive) return () => '';
    if (typeof key === 'symbol' || REACT_STATICS.has(key)) return undefined;
    return stub;
  },
  apply: (_target, _this, args) => {
    // React calls a function component with two arguments (props, and a
    // second it keeps for refs); setup code calls with what it needs.
    const props = args[0];
    if (args.length === 2 && props && typeof props === 'object') {
      return props.children == null || typeof props.children === 'function' ? null : React.createElement(View, null, props.children);
    }
    return stub;
  },
  construct: () => ({}),
});

/** Packages the app or its two text libraries load for real; any other package they import (expo-*, the web view, routing, storage) is the stand-in. */
const REAL = ['react', 'markdown-it', '@ronradtke/react-native-markdown-display', '@bsky.app/react-native-uitextview'];
const isPackage = (request) => !/^(\.|\/|@\/|node:)/.test(request) && !Module.builtinModules.includes(request);
const packageName = (request) => request.split('/').slice(0, request.startsWith('@') ? 2 : 1).join('/');
/** Whether `file` is the app's own code or one of its two text libraries (whose phone-only imports are stood in for). */
const appSide = (file) => !!file && (file.startsWith(path.join(__dirname, '..', 'src')) || /node_modules[\\/](@ronradtke[\\/]react-native-markdown-display|@bsky\.app[\\/]react-native-uitextview)[\\/]/.test(file));

/** What a stood-in request resolves to, and the module it loads as. */
const FAKES = new Map([
  ['@rn/react-native', reactNative],
  ['@rn/uitextview-native', { __esModule: true, default: RNUITextViewNative }],
  ['@rn/uitextview-child-native', { __esModule: true, default: RunNative }],
  ['@rn/stub', stub],
]);

const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (request === 'react-native') return '@rn/react-native';
  if (isPackage(request) && appSide(parent?.filename) && !REAL.includes(packageName(request))) return '@rn/stub';
  if (/RNUITextViewChildNativeComponent$/.test(request)) return '@rn/uitextview-child-native';
  if (/RNUITextViewNativeComponent$/.test(request)) return '@rn/uitextview-native';
  return resolve.call(this, request, parent, ...rest);
};
const load = Module._load;
Module._load = function (request, parent, isMain) {
  const resolved = (() => { try { return Module._resolveFilename(request, parent, isMain); } catch { return null; } })();
  if (resolved && FAKES.has(resolved)) return FAKES.get(resolved);
  return load.call(this, request, parent, isMain);
};

// The markdown library ships JSX in its .js files (Metro compiles it on the phone): compile it here as it loads.
const jsLoader = require.extensions['.js'];
require.extensions['.js'] = (module, filename) => {
  if (!/react-native-markdown-display[\\/]dist[\\/]/.test(filename)) return jsLoader(module, filename);
  const out = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, allowJs: true },
  });
  module._compile(out.outputText, filename);
};

// ── Drawing and reading back ────────────────────────────────────────────

/** Draws `element` and returns its document, for querying the rn-* elements. */
function render(element) {
  const html = renderToStaticMarkup(element);
  return new JSDOM(`<body>${html}</body>`).window.document.body;
}

/** An element's recorded style. */
const styleOf = (el) => JSON.parse(el.getAttribute('data-style') || '{}');

module.exports = { platform, setScreenReader, render, styleOf, React, SRC: path.join(__dirname, '..', 'src') };
