// The app config: app.json, plus where over-the-air updates come from.
//
// Over-the-air updates come from Tools' own server (tools-go's
// internal/appupdates, docs/app-updates.md there; since 2026-12-02, the owner:
// "Please move all app processes off expo"), signed with Tools' key: the app
// refuses an update whose signature does not check against
// certs/certificate.pem (RELEASING.md, "Over-the-air updates").
//
// EXPO_UPDATES_LINE=1 gives back, whole, the config the builds before the
// switch were made with: app.json's updates (Expo's server, no certificate)
// and their version (the version counts in the fingerprint), and with it
// their runtime. Only scripts/safe-update.mjs sets it, to publish to those
// builds through `eas update` until they are replaced. Never set it for a
// build.

// app.json's version when every build that asks Expo was made: iPhone
// builds 10 and 11, Google Play versionCodes 2 and 3 (GitHub's builds of
// 2026-11-29 took 1.0.2 as their store version only; their runtime was
// computed with this). Build 9 (1.0.0) is published from a checkout before
// this file (RELEASING.md).
const EXPO_LINE_VERSION = "1.0.1";

// Where every build from app.json's version on asks for updates, and the
// certificate it checks them with (`keyid` and `alg` must match what
// tools-go's `app-updates publish` signs with).
const OWN_UPDATES = {
  url: "https://app.pedshub.com/api/v1/app-updates/manifest",
  codeSigningCertificate: "./certs/certificate.pem",
  codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" },
};

module.exports = ({ config }) => {
  if (process.env.EXPO_UPDATES_LINE === "1") {
    return { ...config, version: EXPO_LINE_VERSION };
  }
  return { ...config, updates: OWN_UPDATES };
};
