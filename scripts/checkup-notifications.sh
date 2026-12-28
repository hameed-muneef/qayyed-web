#!/usr/bin/env bash
# The reminder proof, on the emulator, twice.
#
# RUN 1 — a reminder set two minutes out, the app closed (process gone), the notification arriving while it is not
#         running, and the shade photographed.
# RUN 2 — the alarm cancelled when the reminder is switched off, re-registered after a reboot with the app never
#         opened, and still there after an in-place update of the app.
#
# Everything is read off the device: `dumpsys alarm` / `cmd alarm dump` for the pending alarm, `dumpsys notification`
# for the notification itself, `pidof` for whether the app is really gone. A run that cannot prove a step says so in
# its own CHECKUP line instead of claiming it.
set -uo pipefail

APP_ID="${APP_ID:-app.qayyid.web}"
APK="${APK:-android/app/build/outputs/apk/debug/app-debug.apk}"
OUT="${CHECKUP_OUT:-checkup-out}"
mkdir -p "$OUT"

say() { echo "CHECKUP $1 $2"; }

forward_devtools() {
  adb forward --remove-all >/dev/null 2>&1 || true
  local socket
  socket="$(adb shell cat /proc/net/unix 2>/dev/null | grep -o 'webview_devtools_remote_[0-9]*' | head -1 | tr -d '\r')"
  if [ -z "$socket" ]; then
    say notify-devtools '{"socket":null}'
    return 1
  fi
  adb forward tcp:9222 localabstract:"$socket" >/dev/null
  say notify-devtools "{\"socket\":\"$socket\"}"
  return 0
}

launch_app() {
  adb shell am start -n "$APP_ID/.MainActivity" -W >/dev/null 2>&1
  sleep 10
  forward_devtools || true
}

alarm_now() {
  local n
  n=$(adb shell cmd alarm dump 2>/dev/null | grep -ci qayyid || true)
  say notify-alarm "{\"step\":\"$1\",\"lines\":${n:-0}}"
}

notification_now() {
  local n
  n=$(adb shell dumpsys notification --noredact 2>/dev/null | grep -ci qayyid || true)
  say notify-notification "{\"step\":\"$1\",\"lines\":${n:-0}}"
}

shade_shot() {
  adb shell cmd statusbar expand-notifications >/dev/null 2>&1 || true
  sleep 1
  adb shell screencap -p /sdcard/shade.png >/dev/null 2>&1 && adb pull /sdcard/shade.png "$OUT/$1" >/dev/null 2>&1
  adb shell cmd statusbar collapse >/dev/null 2>&1 || true
  say notify-shade "{\"file\":\"$1\"}"
}

clean_install() {
  adb uninstall "$APP_ID" >/dev/null 2>&1 || true
  adb install -r "$APK" >/dev/null 2>&1
  say notify-install "{\"package\":\"$APP_ID\",\"apk\":\"$APK\"}"
}

# The OS dialog is what proves the app asked the OS and not the WebView. It is photographed, then the permission is
# granted from the shell so the rest of the run does not depend on tapping the right pixel.
grant_notification_permission() {
  local shown
  shown=$(adb shell dumpsys window windows 2>/dev/null | grep -ci 'permissioncontroller' || true)
  say notify-permission-dialog "{\"step\":\"$1\",\"dialogs\":${shown:-0}}"
  adb shell pm grant "$APP_ID" android.permission.POST_NOTIFICATIONS >/dev/null 2>&1 || true
  adb shell input keyevent 4 >/dev/null 2>&1 || true
  sleep 1
  adb shell dumpsys package "$APP_ID" 2>/dev/null | grep -m1 POST_NOTIFICATIONS | sed 's/^ */CHECKUP notify-permission /' || true
}

# ---------------------------------------------------------------- RUN 1
say notify-run '{"run":1}'
clean_install
launch_app
node scripts/checkup-notify.mjs enable 2 | tee "$OUT/run1-enable.log"
grant_notification_permission run1
# Saving again is what re-syncs with the permission now granted: the same reminder, the same minute.
node scripts/checkup-notify.mjs enable 2 | tee "$OUT/run1-enable-2.log"
alarm_now run1-scheduled

# The app has to be gone for the notification to prove anything: force-stop, then confirm the process is not there.
adb shell am force-stop "$APP_ID" >/dev/null 2>&1
sleep 2
say notify-closed "{\"pidof\":\"$(adb shell pidof "$APP_ID" 2>/dev/null | tr -d '\r')\"}"
notification_now run1-before-fire
say notify-wait '{"minutes":3}'
sleep 190
notification_now run1-after-fire
shade_shot run1-shade.png
say notify-closed-after "{\"pidof\":\"$(adb shell pidof "$APP_ID" 2>/dev/null | tr -d '\r')\"}"

# ---------------------------------------------------------------- RUN 2
say notify-run '{"run":2}'
clean_install
launch_app
node scripts/checkup-notify.mjs enable 4 | tee "$OUT/run2-enable.log"
grant_notification_permission run2
node scripts/checkup-notify.mjs enable 4 | tee "$OUT/run2-enable-2.log"
alarm_now run2-scheduled

# Off means off: the alarm must disappear with the reminder.
node scripts/checkup-notify.mjs disable | tee "$OUT/run2-disable.log"
sleep 3
alarm_now run2-after-disable

# Back on, then a reboot with the app never opened afterwards: the alarm has to come back by itself.
node scripts/checkup-notify.mjs enable 4 | tee "$OUT/run2-enable-3.log"
alarm_now run2-before-reboot
adb reboot >/dev/null 2>&1 || true
adb wait-for-device
sleep 45
say notify-reboot "{\"booted\":true,\"pidof\":\"$(adb shell pidof "$APP_ID" 2>/dev/null | tr -d '\r')\"}"
alarm_now run2-after-reboot
# The app has never been opened since the reboot: whatever arrives now came from the OS alarm alone.
say notify-wait '{"minutes":4,"why":"after reboot, app never opened"}'
sleep 230
notification_now run2-after-reboot-fire
shade_shot run2-shade.png

# An update replaces the package without a reboot: the same receiver has to put the alarm back.
adb install -r "$APK" >/dev/null 2>&1
sleep 20
alarm_now run2-after-update
notification_now run2-after-update

say notify-done '{"runs":2}'
