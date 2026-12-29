#!/bin/bash
# The simulator app opened on the iPhone Duo and led through its own links,
# with the example server beside it. sim-walk.sh APP.tgz SCHEME SIGNIN name=link ...
# Pictures of the outer display go to shots/: the simulator cannot be
# opened by a script, so the open sizes are checked in the browser build. Run by the iPhone Duo workflow.
set -uo pipefail
tgz=$1 scheme=$2 signin=$3; shift 3
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p app shots && tar -xzf "$tgz" -C app
app=$(ls -d app/*.app); bundle=$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")
node "$here/sim-server.js" > shots/server.log 2>&1 & server=$!
trap 'kill $server' EXIT
id=$(xcrun simctl create duo com.apple.CoreSimulator.SimDeviceType.iPhone-Duo)
xcrun simctl bootstatus "$id" -b
xcrun simctl io "$id" enumerate > shots/displays.txt 2>&1
xcrun simctl install "$id" "$app" || exit 1
# The app's own links open without "Open in ...?".
xcrun simctl spawn "$id" defaults write com.apple.launchservices.schemeapproval "com.apple.CoreSimulator.CoreSimulatorBridge-->$scheme" -string "$bundle"
shot() { xcrun simctl io "$id" screenshot --display=1 "shots/$1.png" 2>/dev/null || echo "no picture: $1"; }
walk() {
  for step in "$@"; do
    xcrun simctl openurl "$id" "$scheme://${step#*=}" || echo "not opened: $step"
    sleep 7; shot "$pose-${step%%=*}"
  done
}
xcrun simctl launch "$id" "$bundle" || exit 1
sleep 20; shot start
xcrun simctl openurl "$id" "$scheme://$signin"; sleep 8
pose=first; walk "$@"
# Still running, never crashed.
xcrun simctl spawn "$id" launchctl list | grep "$bundle" || { echo "the app is not running"; exit 1; }
find ~/Library/Logs/DiagnosticReports -name '*.ips' -newer "$tgz" | grep -iE "pedshub|tools" && { echo "a crash was logged"; exit 1; }
exit 0
