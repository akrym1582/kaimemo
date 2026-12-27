#!/usr/bin/env bash
set -euo pipefail
apk=$1
arch=$2
dir=evidence/offline
mkdir -p "$dir"
tools="$ANDROID_HOME/build-tools/36.0.0"
"$tools/aapt" dump badging "$apk" > "$dir/badging.txt"
"$tools/aapt" dump permissions "$apk" > "$dir/permissions.txt"
"$tools/aapt" dump xmltree "$apk" AndroidManifest.xml > "$dir/manifest.txt"
grep -Fq "package: name='jp.kaimemo.offline' versionCode='3' versionName='0.3.0'" "$dir/badging.txt"
grep -Fxq "native-code: '$arch'" "$dir/badging.txt"
grep -Fq "name='android.permission.CAMERA'" "$dir/permissions.txt"
if grep '^uses-permission' "$dir/permissions.txt" | grep -Ev "name='(jp.kaimemo.offline.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION|android.permission.CAMERA)'";then exit 1;fi
if grep -Eq 'barcode_ui|android.intent.action.SEND|kaimemo_trust|exp\+kaimemo' "$dir/manifest.txt" || grep -q '^application-debuggable' "$dir/badging.txt";then exit 1;fi
unzip -Z1 "$apk" > "$dir/files.txt"
if grep -E 'local_ca|kaimemo_trust|Receipt.png' "$dir/files.txt";then exit 1;fi
grep -Fxq "lib/$arch/libmlkit_google_ocr_pipeline.so" "$dir/files.txt"
grep -Fq '/Jpan_ctc/optical/lstm_model.fb' "$dir/files.txt"
unzip -p "$apk" assets/Flyer.png | cmp - fixtures/Flyer.png
tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
unzip -p "$apk" assets/index.android.bundle > "$tmp"
grep -aqF 'Offline demo' "$tmp"
if grep -aiEq '127[.]0[.]0[.]1:878[78]|session[.]refresh|apps[.]googleusercontent[.]com|workers[.]dev|api[.]openai[.]com|OPENAI_API_KEY|LOCAL_TEST_JWK' "$tmp";then exit 1;fi
sha256sum < "$tmp" > "$dir/bundle.sha256"
sha256sum "$apk" > "$dir/apk.sha256"
if [[ $arch == arm64-v8a ]];then
 "$tools/zipalign" -c -P 16 4 "$apk"
 if "$tools/apksigner" verify "$apk" 2>"$dir/signature.txt";then exit 1;fi
 grep -i 'No .*signatures\|Missing META-INF/MANIFEST.MF' "$dir/signature.txt"
else
 "$tools/apksigner" verify --print-certs "$apk" > "$dir/test-signature.txt"
fi
