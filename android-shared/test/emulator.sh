#!/bin/bash
# The real app on an emulator: takes newer screens by itself, survives broken and damaged ones, works offline, keeps its storage.
#   emulator.sh <app.apk> <package> <page.html>
set -eu; apk=$1; pkg=$2; page=$3; here=$(dirname "$0"); port=8099; mkdir -p shots
node "$here/server.mjs" "$page" $port & server=$!; trap 'adb logcat -d -s Screens:* AndroidRuntime:E | tail -60; kill $server' EXIT; sleep 1
offer() { curl -fsS "http://127.0.0.1:$port/offer?name=$1&kind=$2"; }
start() { adb shell am force-stop $pkg; adb logcat -c; adb shell am start -W -n $pkg/.MainActivity >/dev/null; }
see() { for i in $(seq 1 60); do adb logcat -d -s Screens:* | grep -q "$1" && { echo "ok  $2"; return; }; sleep 1; done; echo "::error::Not seen: $2 ($1)"; exit 1; }
never() { if adb logcat -d -s Screens:* | grep -q "$1"; then echo "::error::Should not happen: $2"; exit 1; fi; }
adb install -r "$apk" >/dev/null; adb shell pm grant $pkg android.permission.POST_NOTIFICATIONS 2>/dev/null || true
B=$(offer B good)
start; see "open built-in" "first start: the screens inside the app"; see "works $B" "a new installation takes the newest screens at once"; adb exec-out screencap -p > "shots/$pkg-1.png"
C=$(offer C needs-login)
start; see "works $B" "B is used again"; see "checked 1" "C is fetched in the background"; never "open $C" "C while the app is open"
start; see "open $C" "the next start opens C"; see "works $C" "C works, and what was saved on the phone is still there"
D=$(offer D broken)
start; see "checked 1" "D (broken) is fetched"
start; see "open $D" "D is tried"; see "does not work $D" "D is recognised as broken"; see "open $C" "C comes back by itself"; see "works $C" "C works again"; adb exec-out screencap -p > "shots/$pkg-2.png"
start; see "open $C" "C stays"; see "checked 0" "D is not fetched again"
offer E damaged >/dev/null; start; see "checked 0" "half a download is not used"
curl -fsS "http://127.0.0.1:$port/off" >/dev/null; start; see "works $C" "without the server: opens as usual"; see "not reachable" "and tries again later"
echo "ALL OK $pkg"
