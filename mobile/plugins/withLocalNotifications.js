// expo-notifications, for notifications this app posts itself only — never
// push (src/lib/notifications.ts: "Transcript ready", from the phone).
//
// The library's own config plugin does two things: on Android, the small
// status-bar icon and its colour; on iOS, the Push Notifications entitlement
// (aps-environment), which local notifications don't need and which would make
// every iPhone build need the Push Notifications capability on the App ID and a
// provisioning profile that carries it. So this takes the Android half and
// leaves the iOS half out.
//
// It is registered under the library's own name on purpose: Expo's prebuild
// applies the full expo-notifications plugin by itself whenever the package is
// installed and no plugin of that name has run — which would put
// aps-environment back. Running first under that name is what stops it.
const { createRunOncePlugin } = require("expo/config-plugins");
const { withNotificationsAndroid } = require("expo-notifications/plugin/build/withNotificationsAndroid");
const pkg = require("expo-notifications/package.json");

/** @type {import('expo/config-plugins').ConfigPlugin<{ icon?: string; color?: string }>} */
const withLocalNotifications = (config, { icon, color } = {}) =>
  withNotificationsAndroid(config, { icon: icon ?? null, color: color ?? null });

module.exports = createRunOncePlugin(withLocalNotifications, pkg.name, pkg.version);
