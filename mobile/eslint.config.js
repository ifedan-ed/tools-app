// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    // src/shared: copies of the web's own files, kept byte-identical.
    // modules/*/src/__tests__: a shared module's own Jest tests, copied with
    // it unchanged (modules/rich-text, from danitex); this app runs its own
    // node tests of the module instead (tests/rich-text-module.test.cjs).
    ignores: ["dist/*", "src/shared/*", "modules/*/src/__tests__/*"],
  },
  {
    // The browser tests (e2e/) are not app code: Playwright runs them in
    // Node, as CommonJS, so Node's own globals are there (Buffer for stubbed
    // file bodies, __dirname for paths, process for settings). Expo's config
    // only knows the app's globals and called each of these undefined.
    files: ["e2e/**/*.js"],
    languageOptions: {
      sourceType: "commonjs",
      globals: { Buffer: "readonly", __dirname: "readonly", process: "readonly" },
    },
  },
]);
