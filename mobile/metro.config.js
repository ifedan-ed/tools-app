// getSentryExpoConfig is Expo's own default config plus one step: it writes
// a debug id into each bundle and its source map, by which the crash
// collector matches a report's minified stack to the map uploaded for that
// very bundle (README, "Crash reports").
const { getSentryExpoConfig } = require("@sentry/react-native/metro");

module.exports = getSentryExpoConfig(__dirname);
