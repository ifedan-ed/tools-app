# PedsHub Tools phone app

The source of the PedsHub Tools app for iPhone and Android: pediatric
clinical reference, calculators, a clinical assistant and visit notes for
clinicians, built with Expo and React Native. The app is in `mobile/`.

## Running

```sh
cd mobile
npm ci
npx expo run:ios        # or: npx expo run:android
```

[mobile/README.md](mobile/README.md) says more: the layout, the server the
app talks to, and the checks that work in this copy.

## Store builds

The workflow "Phone apps" (`.github/workflows/phone-apps.yml`) builds the
app for iPhone, Android or both, signs it with the store keys kept in the
repository's secrets and uploads it to TestFlight or a Google Play track. It
runs only when started by hand. The steps are in `mobile/fastlane/Fastfile`.
Each uploaded build is recorded as a release of this repository.

## Checks

A branch pushed here runs "App checks" (`.github/workflows/app-checks.yml`):
types, lint, unit and browser tests, and test builds for Android and the
iPhone simulator. Nothing is signed or published.

This repository is a copy made from the app's own repository, where it is
developed. Changes are not taken here. To report a problem with the
app, open an issue here.
