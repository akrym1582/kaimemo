#!/usr/bin/env bash
set -euo pipefail
mode=${1:-e2e}
app=jp.kaimemo.$mode
out=$PWD/evidence/$mode
mkdir -p "$out"
cleanup(){
 status=$?
 set +e
 adb shell pkill -INT screenrecord
 sleep 2
 if ((status)); then
   adb pull /sdcard/test.mp4 "$out/failure.mp4"
   adb logcat -d -s ReactNativeJS:E AndroidRuntime:E > "$out/logcat.txt"
   adb exec-out screencap -p > "$out/failure.png"
 fi
 if [[ -n ${worker:-} ]]; then kill -- -"$worker"; fi
 adb reverse --remove tcp:8787
 echo "$status" > "$out/exit-code.txt"
 exit "$status"
}
trap cleanup EXIT
adb logcat -c
export MAESTRO_CLI_NO_ANALYTICS=1
adb shell locksettings set-disabled true
adb shell input keyevent 82
adb shell settings put system font_scale 1.0
adb shell cmd uimode night no
adb shell wm size reset
adb shell wm size > "$out/device.txt"
adb shell wm density >> "$out/device.txt"
sleep 5
if [[ $mode == e2e ]]; then
 setsid pnpm dev:api > "${RUNNER_TEMP:-$PWD}/worker.log" 2>&1 &
 worker=$!
 curl --retry 30 --retry-connrefused --retry-delay 1 --max-time 5 --cacert .tls/ca.crt -fsS https://127.0.0.1:8787/health | grep -q '"ok":true'
 adb reverse tcp:8787 tcp:8787
 apk=apps/mobile/android/app/build/outputs/apk/release/app-release.apk
 banner='ローカル試験・同期なし'
else
 apk=preview/kaimemo.apk
 banner='デモ・同期なし'
fi
adb install "$apk"
adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
sleep 1
flows=$PWD/.maestro
cd "$out"
run_flow() {
 local flow=$1
 maestro test --test-output-dir "$out" --format junit --output "$flow.xml" -e APP_ID="$app" -e BANNER="$banner" "$flows/$flow.yaml"
 # Maestro versions may nest PNGs in a timestamped folder.
 find "$out" -mindepth 2 -name '*.png' -exec cp -n {} "$out/" \;
}
run_flow home
for screenshot in home history empty list restored; do test -s "$screenshot.png"; done
adb shell wm size 880x1760
adb shell settings put system font_scale 1.4
adb shell cmd uimode night yes
sleep 5
run_flow small
test -s small-dark-large.png
test -s small-list.png
if [[ $mode == e2e ]]; then
 adb reverse --remove tcp:8787
 adb shell settings put system font_scale 1.0
 adb shell wm size reset
 sleep 5
 run_flow offline
 adb reverse tcp:8787 tcp:8787
 run_flow retry
 test -s disconnected.png
 test -s reconnected.png
fi
