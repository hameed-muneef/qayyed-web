#!/usr/bin/env bash
# Runs the debug APK on an Android emulator and fails if the app does not come up.
# Called by .github/workflows/android-emulator-smoke.yml inside the emulator runner.
set -euo pipefail

APP_ID="${APP_ID:-app.qayyid.web}"
OUT="${SMOKE_OUT:-smoke-out}"
APK="${APK:-android/app/build/outputs/apk/debug/app-debug.apk}"

mkdir -p "$OUT"

if [ ! -f "$APK" ]; then
  echo "APK not found at $APK"
  exit 1
fi

adb install -r "$APK"
adb shell am start -n "$APP_ID/.MainActivity" -W
sleep 10

adb shell screencap -p /sdcard/smoke.png
adb pull /sdcard/smoke.png "$OUT/smoke.png"

adb shell dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity' > "$OUT/resumed.txt" || true
if ! grep -q "$APP_ID" "$OUT/resumed.txt"; then
  echo "the app is not the resumed activity after launch:"
  cat "$OUT/resumed.txt"
  exit 1
fi

# The recognizer diagnostic: which Arabic locales this emulator offers, and which one the book's country resolved to.
# An emulator's list says nothing about a real phone's list; it is printed so the fallback is visible in the log.
echo "--- recognizer locales ---"
# The line is written by the WebView a moment after launch, so it is looked for three times before giving up. This step
# never fails the job: the diagnostic is a convenience, not a check.
for attempt in 1 2 3; do
  if adb logcat -d | grep -F '[voice-locale]'; then
    break
  fi
  if [ "$attempt" = "3" ]; then
    echo "no [voice-locale] diagnostic in logcat after 3 attempts"
  else
    sleep 3
  fi
done
echo "--- end recognizer locales ---"

if adb logcat -d | grep -E 'FATAL EXCEPTION|AndroidRuntime.*Process: '"$APP_ID"; then
  echo "the app crashed on launch (see the logcat lines above)"
  exit 1
fi

echo "emulator smoke passed for $APP_ID"

# A comment on this file only, so the emulator smoke gate runs on this commit as well: the parser change itself
# touches no path that smoke watches.

# Touched so this branch runs the smoke gate too: .gitignore alone is outside the smoke path filter.
