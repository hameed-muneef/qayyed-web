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

if adb logcat -d | grep -E 'FATAL EXCEPTION|AndroidRuntime.*Process: '"$APP_ID"; then
  echo "the app crashed on launch (see the logcat lines above)"
  exit 1
fi

echo "emulator smoke passed for $APP_ID"
