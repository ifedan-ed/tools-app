# PedsHub Tools for iPhone and Android

The PedsHub Tools app ("PedsHub Clinical Tools" on the App Store), for
clinicians: an assistant that answers with its sources, a scribe that turns
a recorded visit into a note, calculators, and pediatric reference such as
vital signs, milestones, vaccine schedules and equipment sizes. The
calculators and reference tables are in the app and work offline.

- [App Store](https://apps.apple.com/app/id6819115848)
- [Google Play](https://play.google.com/store/apps/details?id=com.pedshub.tools)

It is an Expo (SDK 57) and React Native project in TypeScript.

## Layout

| | |
|---|---|
| `src/app/` | the screens (Expo Router) |
| `src/components/`, `src/lib/` | what the screens are made of; the API client, recording, saved data |
| `src/shared/`, `src/reference/` | calculator code and reference tables, the same as the website's |
| `modules/`, `plugins/` | the app's own native code, with [selectable text](modules/rich-text/README.md), and its build settings |
| `tests/`, `e2e/` | unit tests, and browser tests of the screens |
| `fastlane/` | the store build |

## Running

With Node 22, and Xcode or Android Studio for the native build:

```sh
npm ci
npx expo run:ios        # or: npx expo run:android
```

This builds the app for a simulator or emulator and starts it. Expo Go
cannot run all of it, because of the native modules. After the first build
`npm start` is enough.

The app talks to `https://app.pedshub.com` (`src/lib/session.tsx`), so you
need an account there to sign in.

## Checking

```sh
npm run typecheck
npm run lint
node --test $(grep -L "public['/]\|safe-update\|RELEASING\|docs/" tests/*.test.cjs)
npx playwright install chromium    # once
npm run e2e                        # the browser build, against a stand-in server
```

The `node --test` line leaves out the tests that read the website's files,
which are not in this copy; plain `npm test` runs those too, and they fail.
The scripts `types`, `e2e:device` and `update:safe`, and
`scripts/sync-shared.js`, do not work here either.

## Store builds

GitHub Actions makes them with fastlane, started by hand: see the
[main README](../README.md#store-builds).
