#!/usr/bin/env bash
# Runs the packaged debug app on the emulator and asks it what it kept.
#
# Two passes: the first completes the first run and records one row through the sheet; then the process is killed and
# the app is relaunched, and the second pass reads the book back. Everything it sees is printed as CHECKUP lines.
set -euo pipefail

APP_ID="${APP_ID:-app.qayyid.web}"
APK="${APK:-android/app/build/outputs/apk/debug/app-debug.apk}"
OUT="${CHECKUP_OUT:-checkup-out}"
mkdir -p "$OUT"

adb install -r "$APK"
adb shell am start -n "$APP_ID/.MainActivity" -W
sleep 8

# The WebView's DevTools socket, forwarded so the driver can talk to the page.
DEVTOOLS_SOCKET="$(adb shell cat /proc/net/unix | grep -o 'webview_devtools_remote_[0-9]*' | head -1 | tr -d '\r')"
if [ -z "$DEVTOOLS_SOCKET" ]; then
  echo "no WebView DevTools socket: the debug build is not exposing one"
  exit 1
fi
adb forward tcp:9222 localabstract:"$DEVTOOLS_SOCKET"
echo "CHECKUP forwarded $DEVTOOLS_SOCKET"

node scripts/checkup-android.mjs seed | tee "$OUT/seed.log"
# A probe that could not reach the surface it checks is not a report: the run fails, so an unproven screen is never
# counted as green. Everything else the legs print stays a report.
if grep -q 'CHECKUP probe-failure' "$OUT/seed.log"; then
  echo "a leg's probe failed on the device: see the probe-failure line above"
  exit 1
fi
adb shell screencap -p /sdcard/1.png && adb pull /sdcard/1.png "$OUT/1-after-save.png" >/dev/null
# The last screen the legs leave open is the automatic-backup card: the key it hands over, its copy button, and the
# write-now button. A card nobody has seen is not done, so it is captured here.
adb shell screencap -p /sdcard/3.png && adb pull /sdcard/3.png "$OUT/3-backup-card.png" >/dev/null

# Kill the process, not just the screen: the book has to survive the app being stopped.
adb shell am force-stop "$APP_ID"
sleep 2
adb shell am start -n "$APP_ID/.MainActivity" -W
sleep 8
adb forward --remove-all
DEVTOOLS_SOCKET="$(adb shell cat /proc/net/unix | grep -o 'webview_devtools_remote_[0-9]*' | head -1 | tr -d '\r')"
adb forward tcp:9222 localabstract:"$DEVTOOLS_SOCKET"

node scripts/checkup-android.mjs relaunch | tee "$OUT/relaunch.log"
adb shell screencap -p /sdcard/2.png && adb pull /sdcard/2.png "$OUT/2-after-relaunch.png" >/dev/null

# The names the share sheet receives: a statement and a receipt, read off the app's cache afterwards.
node scripts/checkup-android.mjs share-names | tee "$OUT/share-names.log"
adb shell screencap -p /sdcard/6.png && adb pull /sdcard/6.png "$OUT/6-share-names.png" >/dev/null

# The help section on the phone: settings -> «مساعدة», every topic, one search, and the bridge from the ask screen.
node scripts/checkup-android.mjs help | tee "$OUT/help.log"
adb shell screencap -p /sdcard/5.png && adb pull /sdcard/5.png "$OUT/5-help.png" >/dev/null

# The microphone with the network off: the panel must stop saying «جارٍ الاستماع» by itself and say that the
# transcription needs a connection. The network is cut at the device, not in the page, so the recognizer is really
# offline the way it was on his phone.
adb shell svc wifi disable || true
adb shell svc data disable || true
adb shell cmd connectivity airplane-mode enable || true
sleep 3
node scripts/checkup-android.mjs mic-offline | tee "$OUT/mic-offline.log"
adb shell screencap -p /sdcard/4.png && adb pull /sdcard/4.png "$OUT/4-mic-offline.png" >/dev/null
adb shell cmd connectivity airplane-mode disable || true
adb shell svc wifi enable || true
adb shell svc data enable || true

echo "checkup finished"
