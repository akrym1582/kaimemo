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
 if [[ -n ${state:-} && -f $state/worker.log ]]; then
   # Only fixed synthetic routes and status codes, even on a failed UI assertion.
   grep -Ex 'fixture status (200|400)' "$state/issuer.log" > "$out/fixture-status.txt"
   grep -Eo 'POST /(auth/(challenge|google|refresh)|v1/logout|enroll/(challenge|request)) [0-9]{3}' "$state/worker.log" > "$out/auth-status.txt"
 fi
 if [[ -n ${worker:-} ]]; then kill -CONT -- -"$worker" || true; kill -- -"$worker"; fi
 if [[ -n ${issuer:-} ]]; then kill "$issuer"; adb reverse --remove tcp:8788; fi
 adb reverse --remove tcp:8787
 echo "$status" > "$out/exit-code.txt"
 exit "$status"
}
trap cleanup EXIT
adb logcat -c
export MAESTRO_CLI_NO_ANALYTICS=1
adb shell locksettings set-disabled true
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell input keyevent 82
adb shell settings put system font_scale 1.0
adb shell cmd uimode night no
adb shell wm size reset
adb shell wm size > "$out/device.txt"
adb shell wm density >> "$out/device.txt"
sleep 5
if [[ $mode == manual ]];then export MANUAL_TEST=yes;fi
if [[ $mode == e2e || $mode == local ]]; then export REGULAR_TEST=yes; fi
if [[ $mode == e2e || $mode == manual || $mode == local ]]; then
 # Verify the device settings after the preceding demo on PR runs.
 test "$(adb shell settings get system font_scale)" = 1.0
 if grep -q 'Override size' "$out/device.txt";then exit 1;fi
 adb shell cmd uimode night > "$out/theme.txt"
 grep -qi 'night mode: no' "$out/theme.txt"
 source scripts/local-test.sh
 adb reverse tcp:8788 tcp:8788
 adb reverse tcp:8787 tcp:8787
 apk=apps/mobile/android/app/build/outputs/apk/release/app-release.apk
 banner='ローカル試験・同期なし'
else
 adb shell cmd connectivity airplane-mode enable
 adb shell svc wifi disable
 test "$(adb shell settings get global airplane_mode_on)" = 1
 echo 'Airplane mode on before installation, Wi-Fi off' > "$out/network.txt"
 apk=preview/kaimemo-x86_64.apk
 if [[ $mode == offline ]];then apk=apps/mobile/android/app/build/outputs/apk/release/app-release.apk;fi
 "$ANDROID_HOME/build-tools/36.0.0/aapt" dump xmltree "$apk" AndroidManifest.xml > "$out/manifest-check.tmp"
 if grep -Fq 'android.intent.action.SEND"' "$out/manifest-check.tmp"; then exit 1; fi
 echo "Demo has no SEND filter" > "$out/share-check.txt"
 rm "$out/manifest-check.tmp"
 banner='デモ・同期なし'
fi
adb install "$apk"
adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
sleep 1
project=$PWD
flows=$PWD/.maestro
cd "$out"
run_flow() {
 local flow=$1
 local stamp
 stamp=$(TZ=Asia/Tokyo date +%Y%m%d%H%M)
 local comparison="今回 100gあたり42.3円" savings="予想 88円お得"
 if ((stamp < 202612010900 || stamp > 202701312359));then
   comparison="対象日時外 ・ 割安判定なし"
   savings="$comparison"
 fi
 maestro test -e DRAFT_ID="${receipt_draft_id:-review-2}" -e COMPARISON="$comparison" -e SAVINGS="$savings" --test-output-dir "$out" --format junit --output "$flow.xml" -e APP_ID="$app" -e BANNER="$banner" "$flows/$flow.yaml"
 # Maestro versions may nest PNGs in a timestamped folder.
 find "$out" -mindepth 2 -name '*.png' -exec cp -n {} "$out/" \;
}
if [[ $mode == offline ]];then
 adb shell pm grant "$app" android.permission.CAMERA
 adb push "$project/fixtures/Vision.png" /sdcard/Download/Vision.png
 adb shell touch /sdcard/Download/Vision.png
 adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/Vision.png
 run_flow photo-start
 node "$project/scripts/photo-check.mjs" gesture
 run_flow photo-preview
 node "$project/scripts/photo-check.mjs" verify > pixels.txt
 run_flow photo-save
 # Remove this test fixture from the disposable emulator before connected picker tests.
 adb shell rm -f /sdcard/Download/Vision.png
 adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/Vision.png
 test "$(adb shell settings get global airplane_mode_on)" = 1
 adb exec-out "head -c 16 /data/data/$app/files/SQLite/sample.db" | node -e '
 const b=require("node:fs").readFileSync(0)
 if(b.length!==16||b.toString().startsWith("SQLite format 3"))process.exit(1)
 console.log("Encrypted database header check passed")' > database-check.txt
 exit 0
fi
if [[ $mode == demo ]];then
 run_flow demo-entry
 run_flow demo-scan
 adb shell pkill -INT screenrecord || true
 sleep 2
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 run_flow demo-offer
 adb shell wm size 880x1760
 adb shell settings put system font_scale 1.4
 adb shell cmd uimode night yes
 sleep 5
 adb shell wm size > dark-device.txt
 adb shell settings get system font_scale >> dark-device.txt
 adb shell cmd uimode night >> dark-device.txt
 run_flow demo-small
 test "$(adb shell settings get global airplane_mode_on)" = 1
 adb exec-out "head -c 16 /data/data/$app/files/SQLite/sample.db" | node -e '
 const b=require("node:fs").readFileSync(0)
 if(b.length!==16||b.toString().startsWith("SQLite format 3"))process.exit(1)
 console.log("Encrypted database header check passed")' > database-check.txt
 for image in home demo-entry review raw saved history offer price list dark restored deleted reset;do test -s "$image.png";done
 exit 0
fi
if [[ $mode == local ]];then
 run_flow regular-home
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/revoke.mjs"
 run_flow regular-denied
 # The separate HTTPS receiver saw a control from Android. Neither body nor headers may follow.
 {
   echo "control $(grep -cx control "$state/issuer.log" || true)"
   echo "trap $(grep -cx trap "$state/issuer.log" || true)"
   grep -Eo '(GET|POST) /network-check/(302|307) (302|307)' "$state/worker.log"
 } > redirect-check.txt
 grep -qx "control 1" redirect-check.txt
 grep -qx "trap 0" redirect-check.txt
 for method in GET POST; do
   for code in 302 307; do grep -qx "$method /network-check/$code $code" redirect-check.txt; done
 done
 for image in consent single last expired; do test -s "$image.png"; done
 exit 0
fi
if [[ $mode == manual ]];then
 export NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt"
 adb shell wm size 880x1760
 adb shell settings put system font_scale 1.4
 adb shell cmd uimode night yes
 adb shell wm size > enrollment-device.txt
 adb shell wm density >> enrollment-device.txt
 adb shell settings get system font_scale >> enrollment-device.txt
 adb shell cmd uimode night >> enrollment-device.txt
 grep -q 'Override size: 880x1760' enrollment-device.txt
 grep -qx '1.4' enrollment-device.txt
 grep -qi 'night mode: yes' enrollment-device.txt
 run_flow manual-enroll
 adb shell am force-stop "$app"
 adb shell wm size reset
 adb shell settings put system font_scale 1.0
 adb shell cmd uimode night no
 # Disposable local B only. No app-facing approval endpoint.
 (
   cd "$project"
   tag=$(node -e 'console.log(require("node:crypto").createHash("sha256").update("google:B").digest("base64url"))')
   pnpm --filter @kaimemo/api exec wrangler d1 execute DB --config wrangler.manual.jsonc --local --persist-to "$state/db" --command "INSERT INTO pilot SELECT slot,'https://accounts.google.com',subject_tag FROM enrollment WHERE slot=2 AND subject_tag='$tag' AND expires>unixepoch();" >/dev/null
 )
 run_flow manual-start
 node "$project/scripts/ledger-peer.mjs" seed > ledger.txt
 run_flow open
 adb reverse --remove tcp:8787
 run_flow ledger
 run_flow cold-offline
 adb reverse tcp:8787 tcp:8787
 adb shell pkill -INT screenrecord || true
 sleep 2
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 run_flow resume
 node "$project/scripts/ledger-peer.mjs" check >> ledger.txt
 adb exec-out "head -c 16 /data/data/$app/files/SQLite/*.db" | node -e '
 const b=require("node:fs").readFileSync(0)
 if(b.length!==16||b.toString().startsWith("SQLite format 3"))process.exit(1)
 console.log("Encrypted database header check passed")' > database-check.txt
 if [[ -n ${UPGRADE_APK:-} ]];then
   adb shell dumpsys package "$app" | grep 'versionCode=2 ' > update.txt
   before=$(adb shell "sha256sum /data/data/$app/files/SQLite/*.db")
   if [[ -n ${PRIOR_APK:-} ]];then
     adb install -r "$PRIOR_APK"
     adb shell dumpsys package "$app" | grep 'versionCode=4 ' >> update.txt
     test -n "$before" && test "$before" = "$(adb shell "sha256sum /data/data/$app/files/SQLite/*.db")" || exit 1
     run_flow owner-prior
     before=$(adb shell "sha256sum /data/data/$app/files/SQLite/*.db")
   fi
   adb install -r "$UPGRADE_APK"
   adb shell dumpsys package "$app" | grep 'versionCode=5 ' >> update.txt
   test -n "$before" && test "$before" = "$(adb shell "sha256sum /data/data/$app/files/SQLite/*.db")" || exit 1
   echo 'Encrypted DB unchanged before first launch' >> update.txt
   run_flow owner-update
   adb shell am instrument -w jp.kaimemo.manual/jp.kaimemo.device.PdfChecks | tee pdf-checks.txt
   grep -q "isolated-no-internet invalid oversized six-pages deadline recovered-page-3" pdf-checks.txt
   grep -q "upright rotated transpose redaction own-markers-only" pdf-checks.txt
   gzip -dc "$project/fixtures/Dense.pdf.gz" > "$state/Flyer.pdf"
   stat -c %s "$state/Flyer.pdf" | tee flyer-bytes.txt
   (( $(cat flyer-bytes.txt) > 7200000 && $(cat flyer-bytes.txt) <= 8388608 ))
   adb push "$state/Flyer.pdf" /sdcard/Download/Flyer.pdf
   adb shell touch /sdcard/Download/Flyer.pdf
   adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/Flyer.pdf
   adb shell pkill -INT screenrecord || true
   sleep 2
   adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
   node "$project/scripts/ledger-peer.mjs" deals-history >> ledger.txt
   run_flow owner-deals
   adb shell pkill -INT screenrecord || true
   sleep 2
   adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
   # Start after the offline tests. Keep only status codes, never paths, IDs or payloads.
   offset=$(wc -l < "$state/worker.log")
   adb logcat -c
   run_flow owner-dense
   tail -n "+$((offset+1))" "$state/worker.log" | grep -Eo 'GET /v1/families/[0-9a-f-]+/changes [0-9]{3}' | awk '{print "changes", $3}' > dense-sync.txt
   failures=$(adb logcat -d -s ReactNativeJS:E | grep -c LedgerPollFailed || true)
   echo "poll failures $failures" >> dense-sync.txt
   # Initial sync, at least one periodic poll and a cold restart.
   [[ $failures == 0 ]] && (( $(grep -cx 'changes 200' dense-sync.txt) >= 3 )) || exit 1
   # Keep the foreground app alive until after collecting its memory snapshot.
   adb shell pidof -s "$app" > flyer-pid.txt
   adb shell dumpsys meminfo "$(tr -d '[:space:]' < flyer-pid.txt)" | grep -E 'TOTAL PSS|TOTAL RSS|Java Heap:|Native Heap:' > flyer-memory.txt
   grep -q "TOTAL PSS" flyer-memory.txt
   adb shell am force-stop "$app"
   for shot in dense-original dense-ocr dense-reference dense-pack dense-reopened deals-home deals-original deals-review deals-basket deals-savings deals-verified deals-added deals-restored;do test -s "$shot.png";done
   node "$project/scripts/ledger-peer.mjs" deals >> ledger.txt
   test -s upgraded.png && test -s intake.png || exit 1
 fi
 node "$project/scripts/revoke.mjs"
 if [[ -n ${UPGRADE_APK:-} ]];then run_flow owner-revoked;else run_flow revoked;fi
 test -z "$(adb shell "find /data/data/$app/files/SQLite -name '*.db*'")"
 echo "Local registration removed on revocation" >> database-check.txt
 for screenshot in entry-dark pending pending-action before-grant start authenticated family ledger keyboard manual queued cold-offline synced prices shared-list revoked;do test -s "$screenshot.png";done
 exit 0
fi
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
 adb shell cmd uimode night no
 sleep 3
 run_flow device
 for image in consent automatic signed-out reopened; do test -s "$image.png"; done
 adb shell pkill -INT screenrecord || true
 sleep 2
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/ledger-peer.mjs" seed > ledger.txt
 run_flow open
 adb reverse --remove tcp:8787
 run_flow ledger
 run_flow cold-offline
 test -s cold-offline.png
 adb reverse tcp:8787 tcp:8787
 run_flow return-online
 test -s return-online.png
 run_flow resume
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/ledger-peer.mjs" check >> ledger.txt
 # Only the stopped, disposable e2e app. Preserve its Keystore session.
 adb shell am force-stop jp.kaimemo.e2e
 adb shell 'rm -f /data/data/jp.kaimemo.e2e/files/SQLite/*.db*'
 test -z "$(adb shell "find /data/data/$app/files/SQLite -name '*.db*'")"
 run_flow refetch
 adb shell pkill -INT screenrecord || true
 sleep 2
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 adb shell pm grant jp.kaimemo.e2e android.permission.CAMERA
 cp "$project/fixtures/Receipt.png" "$out/fixture.png"
 adb push "$out/fixture.png" /sdcard/Download/Receipt.png
 adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/Receipt.png
 run_flow receipt-camera
 adb reverse --remove tcp:8787
 adb shell cmd connectivity airplane-mode enable
 adb shell svc wifi disable
 adb shell cmd connectivity airplane-mode > airplane.txt
 grep -qi enabled airplane.txt
 run_flow receipt-image
 adb shell cmd connectivity airplane-mode disable
 adb shell svc wifi enable
 adb reverse tcp:8787 tcp:8787
 run_flow receipt-save
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/ledger-peer.mjs" receipt >> ledger.txt
 run_flow shutter
 adb shell pkill -INT screenrecord || true
 sleep 2
 (cd "$project" && bash scripts/share/build.sh)
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 cp "$project"/fixtures/Flyer.{png,pdf} "$out/"
 run_flow share-open
 share_file(){
   adb shell am start -W -n jp.kaimemo.fixture/.Sender --es kind "$1"
 }
 share_file png
 run_flow share-cancel
 share_file pdf
 run_flow flyer-read
 adb reverse --remove tcp:8787
 # Removing adb reverse alone leaves pooled TLS connections live.
 kill -STOP -- -"$worker"
 run_flow flyer-offline
 kill -CONT -- -"$worker"
 curl --cacert "$project/.tls/ca.crt" -fsS --max-time 10 https://127.0.0.1:8787/health | grep -q '"ok":true'
 adb reverse tcp:8787 tcp:8787
 adb shell pkill -INT screenrecord || true
 sleep 2
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 run_flow flyer-retry
 adb shell pkill -INT screenrecord || true
 sleep 2
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 for kind in mime denied mismatch;do
   share_file "$kind"
   run_flow share-invalid
   cp share-invalid.xml "share-$kind.xml"
   adb exec-out screencap -p > "share-$kind.png"
   adb shell am force-stop jp.kaimemo.e2e
 done
 rm share-invalid.xml
 share_file png
 run_flow flyer-image
 for screenshot in set-offer one-item unit-price foreground-share share-cancelled flyer-image flyer-duplicate;do test -s "$screenshot.png";done
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/ledger-peer.mjs" flyer >> ledger.txt
 for screenshot in original-deleted reedit reedited share flyer-ocr two-pages page-failed page-retry offers offer-detail offer-source offer-list;do test -s "$screenshot.png";done
 test -s captured.png
 for screenshot in intake camera picker masked original recognized ai-offline candidate tax corrected saved archive initial; do test -s "$screenshot.png"; done
 for screenshot in ledger keyboard manual queued synced prices shared-list refetched; do test -s "$screenshot.png"; done
 adb shell pkill -INT screenrecord || true
 sleep 2
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 for name in Batch11 Batch12; do
   adb push "$project/fixtures/$name.png" "/sdcard/Download/$name.png"
   adb shell touch "/sdcard/Download/$name.png"
   adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Download/$name.png"
 done
 run_flow receipt-batch
 for screenshot in picker selection waiting consent ready partial confirm total;do test -s "batch-$screenshot.png";done
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/ledger-peer.mjs" batch >> ledger.txt
 for name in Split13 Split14;do
   adb push "$project/fixtures/$name.png" "/sdcard/Download/$name.png"
   adb shell touch "/sdcard/Download/$name.png"
   adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Download/$name.png"
 done
 for phase in first remaining;do
   adb shell pkill -INT screenrecord || true
   sleep 2
   adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
   adb shell am force-stop "$app"
   run_flow receipt-$phase
   NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/ledger-peer.mjs" "$phase" >> ledger.txt
 done
 for screenshot in zoom raw ocr-edit masked consent one-checked first restored candidate-edit final;do test -s "split-$screenshot.png";done
 adb shell pkill -INT screenrecord || true
 sleep 2
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 adb push "$project/fixtures/Vision.png" /sdcard/Download/Vision.png
 adb shell touch /sdcard/Download/Vision.png
 adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/Vision.png
 run_flow luna
 for name in settings picker original mask preview consent candidate restart total;do test -s "luna-$name.png";done
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/ledger-peer.mjs" vision >> ledger.txt
 grep -Eo 'POST /v1/families/[0-9a-f-]+/luna [0-9]{3} [^)]*\)' "$state/worker.log" | sed -E 's@families/[^/]+/@families/:id/@' > luna-status.txt
 test "$(grep -c '/luna 200 ' luna-status.txt)" = 6
 run_flow deals
 test -s deal-consent.png && test -s deal-history.png || exit 1
 test "$(grep -cE "POST /v1/families/[0-9a-f-]+/luna 200 " "$state/worker.log")" = 7
 adb shell pkill -INT screenrecord || true
 sleep 2
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 adb push "$project/fixtures/trio/Trio.jpg" /sdcard/Download/Trio.jpg
 adb shell touch /sdcard/Download/Trio.jpg
 adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/Trio.jpg
 run_flow regions
 for name in preview consent three corners adjust zoom scroll crops drafts text results edit;do test -s "regions-$name.png";done
 grep -Eo 'POST /v1/families/[0-9a-f-]+/luna [0-9]{3}' "$state/worker.log" | awk '{print "luna", $3}' > regions-status.txt
 # Seven earlier successes + one detection + three separate, approved extractions.
 test "$(grep -cx 'luna 200' regions-status.txt)" = 11
 adb shell pkill -INT screenrecord || true
 sleep 2
 adb shell screenrecord --size 540x1168 /sdcard/test.mp4 &
 run_flow names-train
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/product-name-peer.mjs" learn > name-peer.txt
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/ledger-peer.mjs" product-name >> ledger.txt
 for phase in other repeat; do
   adb push "$project/fixtures/names/Name-$phase.png" "/sdcard/Download/Name-$phase.png"
   adb shell touch "/sdcard/Download/Name-$phase.png"
   adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Download/Name-$phase.png"
   receipt_draft_id=review-2
   if [[ $phase == repeat ]]; then receipt_draft_id=review-3; fi
   run_flow "names-$phase"
 done
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/ledger-peer.mjs" applied-name >> ledger.txt
 adb reverse --remove tcp:8787
 run_flow names-forget-offline
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/product-name-peer.mjs" offline >> name-peer.txt
 adb reverse tcp:8787 tcp:8787
 run_flow names-forget-online
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/product-name-peer.mjs" deleted >> name-peer.txt
 for name in opt-in saved other-shop suggestion applied applied-saved removed-offline removed; do test -s "names-$name.png"; done
 test "$(grep -cE "POST /v1/families/[0-9a-f-]+/luna 200 " "$state/worker.log")" = 13
 # The emulator was booted with adb root. Inspect only the synthetic DB header.
 adb exec-out "head -c 16 /data/data/$app/files/SQLite/*.db" | node -e '
 const bytes=require("node:fs").readFileSync(0)
 if(bytes.length!==16 || bytes.toString().startsWith("SQLite format 3")) process.exit(1)
 console.log("Encrypted database header check passed")
 ' > database-check.txt
 NODE_EXTRA_CA_CERTS="$project/.tls/ca.crt" node "$project/scripts/revoke.mjs"
 run_flow revoked
 test -z "$(adb shell "find /data/data/$app/files/SQLite -name '*.db*'")"
 echo "Local registration removed on revocation" >> database-check.txt
 for screenshot in sign-in device family reopened revoked; do test -s "$screenshot.png"; done
fi
