# PedsHub Tools — the phone app

PedsHub Tools ("PedsHub Clinical Tools" in the stores) is the phone app for
this server, for iPhone and Android, built with Expo (SDK 57) and React Native.
What the app does and how it behaves offline, while recording and at its
limits: [`docs/mobile-app.md`](../docs/mobile-app.md). Every limit and timer,
the app's included: [`docs/limits.md`](../docs/limits.md).

```sh
npm ci
npx expo start            # dev server (Expo Go or a dev build)
npx tsc --noEmit          # typecheck
npx expo lint             # lint
npx expo export -p web    # web build, for screenshot tours
node scripts/sync-shared.js   # refresh the copies of the web's calculator math and tables
npm test                  # the app's logic against the website's own code (note pages in jsdom, chart tooltips, one recording at a time)
npm run e2e               # browser build + the browser tests in e2e/ (once: npx playwright install chromium)
```

Run `npm test`, `npx tsc --noEmit` and `npx expo lint` before calling a change
done, and `npm run e2e` when a screen changed.

The browser tests (`e2e/`) run the app's browser build at phone size with
the server's answers stubbed in each test: the tools and calculators against
the web's own numbers, Bedside, the schedules, photos and spoken questions in
the Assistant (Chromium's fake microphone), the Scribe's note types, Create
image, image Share, typing speed and one recording at a time, and an answer
streamed a few characters at a time from a local server (`e2e/stream.spec.js`:
no raw markdown in any frame, the end the same words as the answer kept;
`SHOTS_DIR=…` keeps a screenshot of its steps).
`e2e/selection.spec.js` drags across an answer, the exam guide and a BMI
result to select part of a paragraph, and checks an answer's Copy.
On GitHub, `tools/public-app-mirror/public-mirror.sh` with `BRANCH=<branch>`
and `--push` sends a branch to the public copy, whose workflow "App checks" runs
these, an Android debug build and the check that the newest store build can
still take the branch's JavaScript.
`e2e/approve-signin.spec.js` is the one that runs against a real tools-go
instead (`QR_SITE`, `QR_APP_TOKEN`; skipped without them).

## Selecting and copying text

Reading text can be selected in part with the phone's own long press and
handles: an answer's paragraphs, headings and list items, the take home, the
Sources sheet's passages, the tools' reference text (exam guide, milestones,
schedules, vital signs, equipment, resus drugs) and the calculators' results,
and the Scribe's Don't miss and checks. Labels, buttons, fields and list rows
are not selectable, nor is any text inside something tapped (a card's
header): a long press there would also tap it. Each paragraph is selected on
its own; tables, code, pictures and drawn formulas are drawn as before. A
Sources passage cut to six lines is selectable once Show all opens it.

`src/components/ReadingText.tsx` does it: on the phones a selectable
paragraph is the app's own native text view, `modules/rich-text` (an Expo
module in Swift and Kotlin, shared unchanged with the danitex apps; its README
says how it works; `tests/rich-text-checksum.test.cjs` fails when this copy
no longer matches the hash in its `CHECKSUM`, so the copies stay identical), and in the browser build React Native's selectable Text.
Links and citation numbers in a paragraph are runs of its text that the
system itself treats as links, so VoiceOver and TalkBack find and open them;
a citation in a paragraph is a run of text rather than a pill. Every run has
a font size and a colour (a run without a size is refused, never drawn at
0). A paragraph takes its words' width, as a Text does (a calculator's value
in its row), an answer's paragraph its column's. A heading in an answer is a
heading to VoiceOver and TalkBack: its text view carries the heading trait. The module is native code:
both phones need a new build for it.

`tests/reading-text-render.test.cjs` draws the answers, the Sources sheet and
the tools' screens in Node (`tests/native-render.cjs`: the real components,
the markdown library and the rich text module's JavaScript, stand-ins for the
native views) and checks each of these; `tests/rich-text-module.test.cjs`
checks the module itself. On the phones, the e2e builds' screen
`src/app/e2e-richtext.tsx` (pedai://e2e-richtext) and the Maestro flow
`.maestro/rich-text.yaml` check selection, Copy and a link tap; it runs on
its own, with no sign-in, through `.eas/workflows/rich-text-walk.yml`.

An answer's Copy (and the take home's) gives the words without Markdown
marks: citations as the numbers the chips show and the cited sources listed
at the end, lists spaced as on the screen, no gap where a picture was left
out (`src/lib/answerPlain.ts`). A translated answer copies the translation,
numbered as shown, with the sources it dropped still listed. The website's
Copy still gives the raw Markdown.

## Builds and over-the-air updates

**Read [RELEASING.md](RELEASING.md) first.** Store builds (TestFlight, Google
Play) are made with fastlane on GitHub's runners from a public copy of the
app's code alone (github.com/ifedan-ed/tools-app, made by
`tools/public-app-mirror/public-mirror.sh --push`), started by ops-ansible's
`apps.yml -e apps=tools -e kind=store` and each recorded there so updates
target it like an EAS build (RELEASING.md, "Store builds on GitHub"). The
Android test APK and the device tests still run on Expo's servers (EAS
project `@danvicss-team/pedai`, `.eas/workflows/`), where **a build spends
paid build credit: ask the owner before starting one.** An over-the-air update does not build and needs no asking.

Over-the-air updates come from Tools' own server since 1.0.3
(`https://app.pedshub.com/api/v1/app-updates/manifest`, tools-go's
`internal/appupdates`), signed with Tools' key and checked by the app
against `certs/certificate.pem` (`app.config.js`). Publish them with
`scripts/publish-update.sh` (a `--dry-run` first). The builds before 1.0.3
still ask Expo: `npm run update:safe -- --message "what changed"` serves
them, never a bare `eas update`. RELEASING.md, "Over-the-air updates" and
section 1.

Over-the-air updates (`expo-updates`): the app never waits for
one while it opens. Once the first screen is up it asks and downloads behind
it, and the update starts at the next start; coming back after 5 minutes or
more away, on a tab's own page with nothing busy, it puts a waiting update
in at once. The runtime version is the
native fingerprint, so an update only reaches builds whose native layer it
fits; a change that adds or upgrades a native package, or any `app.json`
change, needs a new build. `fingerprint.config.js` leaves out what never
touches the native layer (package.json scripts, `.gitignore`, `eas.json`), so
editing those doesn't strand installed phones built with that file.
`npm run update:safe` checks the fingerprint against each installed build line
of the builds that ask Expo (iPhone builds 11, 10 and 9, the Google Play
bundle, the APKs) and publishes only
where it matches, lists older builds it can't reach ("older build, not
targeted") with a warning, and refuses a `node_modules` with a second copy of
an Expo package, or a broken one in a folder above this one — see the troubleshooting in the repository's
[README](../README.md#troubleshooting).

## Crash reports

The app sends its crashes to PedsHub's own crash collector, GlitchTip
project tools-app (`src/lib/crash.ts`, with `@sentry/react-native` and its
Expo plugin), through the Tools server, which checks and counts them and
forwards them with the project's DSN (tools-go docs/frontdoor.md, "Crash
reports"). The app holds no key, only a placeholder DSN:

- JavaScript errors go by the SDK's fetch transport to
  `https://app.pedshub.com/api/v1/errors/app`, with the header `X-Tools-App: 1`.
- Native crashes are sent by the native SDKs, on the next start, to
  `https://app.pedshub.com/api/v1/errors/app/api/0/envelope/` (the address
  the placeholder DSN `https://tools_app@app.pedshub.com/api/v1/errors/app/0`
  gives); its key `tools_app` marks them.

- A report carries the app's version and build, the update channel (its
  environment), the phone's model and system version, and the error's stack.
- Nothing about the person or their patients: no name, email, phone number,
  account ID, IP address, token, request, note, recording or device name, and
  no breadcrumbs, screenshots, view trees, sessions or performance traces.
  JavaScript errors pass through `scrubEvent` (`src/lib/crashScrub.ts`), which
  builds each report from an allow-list. The collector scrubs again.
- An error a screen's error boundary catches is reported too
  (`src/app/_layout.tsx`).
- Off in development and in the browser build. Tests: `tests/crash.test.cjs`.

The SDK is native, so phones get it with the next store build only; an
over-the-air update cannot add it.

Source maps, so a report's stack reads as source:

- Store builds upload them by themselves when `SENTRY_AUTH_TOKEN` is set (on
  GitHub a secret of the public copy's `release` environment; on EAS the
  project's production and preview environments); the iPhone build fails
  without it. The e2e profile skips the upload
  (`SENTRY_DISABLE_AUTO_UPLOAD`).
- Over-the-air updates: `npm run update:safe` sends each update's maps after
  publishing, when `SENTRY_AUTH_TOKEN` is set in the shell.

## Integrated tests on EAS (Maestro, `.maestro/`)

The e2e build (`eas.json` "e2e") on an Android emulator and an iPhone
simulator, signed in as the test account against the real server. No flow
asks for a note to be written (a paid model call). `chat-keyboard.yaml` (the
Assistant's keyboard, with screenshots) asks one chat question only when the
run's environment has `MAESTRO_ASK_MODEL=yes` (a job-level `env` in the
workflow); its chat is deleted after.

```sh
T=$(mktemp); scripts/test-session.sh 120 > "$T"     # a session for e2e-user@ped-ai.test
scripts/e2e.sh "$T"                                  # store it as an EAS secret, run and wait
scripts/test-session.sh --end "$(cat "$T")"; rm "$T"
```

`.eas/workflows/e2e-ios-rerun.yml` replays the flows on an iPhone build EAS
already has, without building (RELEASING.md).

The start-up walk (`.maestro/start/start.yaml`) films the first start after
installing, a signed-in cold start and, on Android, an offline cold start and
one on a slow network (EDGE): `.eas/workflows/start.yml` builds the branch
first, `start-rerun.yml` takes existing build IDs. `scripts/start-frames.py
FILM OUT_DIR` cuts a film into stretches with their times (a blank screen is
named with its colour) and a contact sheet to look at.

## Approving a computer's sign-in

More, then Approve a sign-in: the person scans the QR code on the Tools
website with the camera, or types the code under it; the app shows the two words, the browser and system,
its address and whether it is this phone's network, and the person approves
or denies (`src/components/ApproveSignIn.tsx`, `src/lib/approveSignin.ts`;
tools-go `docs/signin.md`, "Signing in with the phone"). Only this app's
own session can approve. The QR holds `pedai://qr/<code>`, the app's own
address: the phone's camera opens the app at the same screen with the code
read (`src/app/(app)/qr/[code].tsx`), and approving still waits for the
tap. Opened while signed out, the code is kept in memory and its screen comes
up after signing in (`src/lib/linkAfterSignIn.ts`).

The scanner (`src/components/QrScanner.tsx`) is the PedsHub app's, with its
wording and look. It asks for the camera when Scan the QR code is pressed,
takes only `pedai://qr/<code>`, says so for any other QR and carries on (what
that holds is never opened), and offers Settings when the camera is refused.
It needs `expo-camera`, in store builds from 1.0.6 on. `src/lib/qrCamera.ts`
looks for the module before loading the package, so an older build sent this
JavaScript shows the typed code only. `e2e/qr-scan.spec.js` runs the screen
with a stand-in camera (`src/lib/qrCamera.web.ts`); reading a real code
takes a real phone.

## Sign-in

The app signs in on its own screen (`src/app/signin.tsx`) through the
server's `/api/auth/signin/*` steps with `"app": true` (tools-go
`internal/signin`); the answer carries the phone's session token, kept in the
Keychain / Keystore.

The signed-in answer also carries `known_device`, which the app keeps in the
same secure store, one per server, and sends back with every sign-in step.
With it the phone's wrong tries count apart from anyone else's, so someone
guessing the password elsewhere cannot lock the owner out on their own phone.
It stays through sign-out; without it a sign-in counts as from a new device.
