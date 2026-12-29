#!/usr/bin/env bash
set -euo pipefail
export EXPO_PUBLIC_MODE=${1:?manual, e2e or demo} NODE_ENV=production
case "$1" in
 offline|offline-test)
   export EXPO_PUBLIC_MODE=offline EXPO_NO_DOTENV=1
   abi=arm64-v8a
   if [[ $1 == offline-test ]];then abi=x86_64;fi ;;
 owner|regular|preview)
   # No signing secret allowed in the build job. Expo still requires independent approval.
   [[ ! -v PREVIEW_KEYSTORE && ! -v PREVIEW_STORE_PASSWORD ]]
   if [[ $EXPO_PUBLIC_MODE != preview ]]; then export EXPO_NO_DOTENV=1; fi
   abi=arm64-v8a ;;
 upgrade) test -s .tls/ca.crt; abi=x86_64 ;;
 local|manual|e2e) bash scripts/tls.sh; abi=x86_64 ;;
 demo) abi=x86_64,arm64-v8a ;;
 smoke) export EXPO_PUBLIC_MODE=demo; abi=x86_64,arm64-v8a ;;
 *) exit 2 ;;
esac
cd apps/mobile
pnpm exec expo prebuild --clean --platform android --no-install
cd android
grep -Fq gradle-9.0.0-bin.zip gradle/wrapper/gradle-wrapper.properties
if [[ $EXPO_PUBLIC_MODE == owner || $EXPO_PUBLIC_MODE == preview || $EXPO_PUBLIC_MODE == regular ]]; then
 test ! -e app/src/main/res/raw/local_ca.crt
 sed -i '/^        release {/,/^        }/s/signingConfig signingConfigs.debug/signingConfig null/' app/build.gradle
 grep -Fq 'signingConfig null' app/build.gradle
fi
if [[ $EXPO_PUBLIC_MODE == offline ]];then
 test ! -e app/src/main/res/raw/local_ca.crt
 mkdir -p app/src/main/assets
 cp ../../../fixtures/Flyer.png app/src/main/assets/
 if [[ $1 == offline ]];then
   sed -i '/^        release {/,/^        }/s/signingConfig signingConfigs.debug/signingConfig null/' app/build.gradle
   grep -Fq 'signingConfig null' app/build.gradle
 fi
fi
if [[ $EXPO_PUBLIC_MODE == demo ]]; then
 test ! -e app/src/main/res/raw/local_ca.crt
 mkdir -p app/src/main/assets
 cp ../../../fixtures/{Receipt,Flyer}.png app/src/main/assets/
 sed -i '/^android {/a\    splits { abi { enable true; reset(); include "arm64-v8a", "x86_64"; universalApk false } }' app/build.gradle
 sed -i '/^        release {/,/^        }/s/signingConfig signingConfigs.debug/signingConfig null/' app/build.gradle
fi
./gradlew :app:assembleRelease -PreactNativeArchitectures="$abi" --max-workers=2 --no-daemon
if [[ $EXPO_PUBLIC_MODE == owner ]];then
 trap 'echo "Owner APK check failed at line $LINENO" >&2' ERR
 apk=app/build/outputs/apk/release/app-release-unsigned.apk
 dir=../../../evidence/owner
 mkdir -p "$dir"
 aapt="$ANDROID_HOME/build-tools/36.0.0/aapt"
 "$aapt" dump badging "$apk" > "$dir/badging.txt"
 "$aapt" dump permissions "$apk" > "$dir/permissions.txt"
 "$aapt" dump xmltree "$apk" AndroidManifest.xml > "$dir/manifest.txt"
 unzip -Z1 "$apk" > "$dir/files.txt"
 grep -Fq "package: name='jp.kaimemo.preview' versionCode='5' versionName='0.5.0'" "$dir/badging.txt"
 grep -Fxq "native-code: 'arm64-v8a'" "$dir/badging.txt"
 grep -Fq "name='android.permission.CAMERA'" "$dir/permissions.txt"
 grep -Fq "name='android.permission.INTERNET'" "$dir/permissions.txt"
 if grep '^uses-permission' "$dir/permissions.txt" | grep -Ev "name='(jp.kaimemo.preview.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION|android.permission.(CAMERA|INTERNET))'";then exit 1;fi
 if grep -Eq 'barcode_ui|android.intent.action.SEND|kaimemo_trust' "$dir/manifest.txt" || grep -q '^application-debuggable' "$dir/badging.txt";then exit 1;fi
 if grep -E 'local_ca|kaimemo_trust|Receipt.png|Flyer.png|META-INF/.*[.](RSA|DSA|EC)$' "$dir/files.txt";then exit 1;fi
 if grep -Eq "PdfChecks|E: instrumentation" "$dir/manifest.txt";then exit 1;fi
 grep -Fq '/Jpan_ctc/optical/lstm_model.fb' "$dir/files.txt"
 tmp=$(mktemp)
 trap 'rm -f "$tmp"' EXIT
 unzip -p "$apk" assets/index.android.bundle > "$tmp"
 for pin in "$PREVIEW_ORIGIN" "$PREVIEW_ANDROID_CLIENT" "$PREVIEW_WEB_CLIENT" "$PREVIEW_CERT_SHA1" "$PREVIEW_CERT_SHA256";do grep -aFq "$pin" "$tmp";done
 if grep -aiEq '127[.]0[.]0[.]1:878[78]|api[.]openai[.]com|gateway[.]ai[.]cloudflare[.]com|LOCAL_TEST_JWK|AIG_RUN_TOKEN|OWNER_LUNA_CONFIG' "$tmp";then exit 1;fi
 sha256sum "$apk" | tee "$dir/unsigned.sha256"
 exit 0
fi
if [[ $EXPO_PUBLIC_MODE == offline ]];then
 apk=app-release.apk
 if [[ $1 == offline ]];then apk=app-release-unsigned.apk;fi
 cd ../../..
 bash scripts/check-offline.sh "apps/mobile/android/app/build/outputs/apk/release/$apk" "$abi"
 exit 0
fi
if [[ $EXPO_PUBLIC_MODE =~ ^(manual|preview|regular|local)$ ]];then
 dir=../../../evidence/$EXPO_PUBLIC_MODE
 mkdir -p "$dir"
 apk=app/build/outputs/apk/release/app-release.apk
 if [[ $EXPO_PUBLIC_MODE == preview || $EXPO_PUBLIC_MODE == regular ]];then
   apk=app/build/outputs/apk/release/app-release-unsigned.apk
 fi
 aapt="$ANDROID_HOME/build-tools/36.0.0/aapt"
 "$aapt" dump permissions "$apk" > "$dir/permissions.txt"
 grep -Fxq "package: jp.kaimemo.$EXPO_PUBLIC_MODE" "$dir/permissions.txt"
 grep -q "android.permission.INTERNET" "$dir/permissions.txt"
 if grep -Eq 'CAMERA|MEDIA_|EXTERNAL_STORAGE|RECORD_AUDIO' "$dir/permissions.txt";then exit 1;fi
 "$aapt" dump xmltree "$apk" AndroidManifest.xml > "$dir/manifest.txt"
 if grep -Eq 'android.intent.action.SEND|application/pdf|image/(png|jpeg)' "$dir/manifest.txt";then exit 1;fi
 unzip -Z1 "$apk" > "$dir/files.txt"
 if [[ $EXPO_PUBLIC_MODE == preview || $EXPO_PUBLIC_MODE == regular ]];then
   if grep -Eq "local_ca|kaimemo_trust" "$dir/files.txt";then exit 1;fi
   unzip -p "$apk" assets/index.android.bundle > "$dir/inspect.tmp"
   if grep -aEq '127[.]0[.]0[.]1:878[78]' "$dir/inspect.tmp";then exit 1;fi
   if [[ $EXPO_PUBLIC_MODE == regular ]]; then
     for pin in "$REGULAR_ORIGIN" "$REGULAR_ANDROID_CLIENT" "$REGULAR_WEB_CLIENT" "$REGULAR_CERT_SHA1" "$REGULAR_CERT_SHA256";do grep -aFq "$pin" "$dir/inspect.tmp";done
     "$aapt" dump badging "$apk" > "$dir/badging.txt"
     grep -Fxq "native-code: 'arm64-v8a'" "$dir/badging.txt"
     if grep -q '^application-debuggable' "$dir/badging.txt" || grep -Eq 'META-INF/.*[.](RSA|DSA|EC)$' "$dir/files.txt";then exit 1;fi
     sha256sum "$apk" > "$dir/unsigned.sha256"
   else
     grep -aFq "$PREVIEW_ORIGIN" "$dir/inspect.tmp"
   fi
   rm "$dir/inspect.tmp"
 fi
 if grep -Ei 'text_recognition|textrecognition|Receipt.png|Flyer.png' "$dir/files.txt";then exit 1;fi
fi
if [[ $EXPO_PUBLIC_MODE != demo ]]; then exit 0; fi
mkdir -p ../../../preview
tools="$ANDROID_HOME/build-tools/36.0.0"
# One disposable key per run. No signing secret is passed to PR code.
(
 export PREVIEW_PASSWORD=$(openssl rand -hex 24)
 keydir=$(mktemp -d)
 trap 'rm -f "$keydir/preview.jks"' EXIT
 keytool -genkeypair -keystore "$keydir/preview.jks" -alias sample -keyalg RSA -keysize 3072 -validity 365 -dname CN=KaimemoDemo -storepass:env PREVIEW_PASSWORD
 for arch in x86_64 arm64-v8a;do
   "$tools/apksigner" sign --ks "$keydir/preview.jks" --ks-pass env:PREVIEW_PASSWORD --out "../../../preview/kaimemo-$arch.apk" "app/build/outputs/apk/release/app-$arch-release-unsigned.apk"
 done
)
cd ../../../preview
cp ../docs/demo.md .
git rev-parse HEAD > commit.txt
sha256sum kaimemo-arm64-v8a.apk > SHA256SUMS
for apk in kaimemo-{arm64-v8a,x86_64}.apk;do
 arch=${apk#kaimemo-}
 arch=${arch%.apk}
 dir=../evidence/demo
 mkdir -p "$dir"
 "$tools/apksigner" verify --print-certs "$apk" > "$arch.txt"
 stat -c '%n %s bytes' "$apk" >> "$arch.txt"
 "$tools/aapt" dump badging "$apk" > "$dir/$arch.badging"
 grep -E "^package: name='jp.kaimemo.demo' .*versionName='0.2.0'|^sdkVersion:|^native-code:" "$dir/$arch.badging" >> "$arch.txt"
 grep -q "^package: name='jp.kaimemo.demo' .*versionName='0.2.0'" "$arch.txt"
 unzip -Z1 "$apk" > "$dir/$arch.files"
 test "$(awk -F/ '/^lib\//{print $2}' "$dir/$arch.files" | sort -u)" = "$arch"
 for name in Receipt.png Flyer.png;do unzip -p "$apk" "assets/$name" | cmp - "../fixtures/$name";done
 unzip -p "$apk" assets/index.android.bundle > "$dir/bundle.tmp"
 grep -aqF 'Offline demo' "$dir/bundle.tmp"
 if grep -aEq '127[.]0[.]0[.]1:878[78]|session[.]refresh|apps[.]googleusercontent[.]com' "$dir/bundle.tmp";then exit 1;fi
 rm "$dir/bundle.tmp"
 "$tools/aapt" dump xmltree "$apk" AndroidManifest.xml > "$dir/$arch.manifest"
 if grep -Eq 'android.intent.action.SEND|exp\+kaimemo|kaimemo_trust' "$dir/$arch.manifest";then exit 1;fi
 "$tools/aapt" dump permissions "$apk" > "$dir/$arch.permissions"
 if grep '^uses-permission' "$dir/$arch.permissions" | grep -vF "name='jp.kaimemo.demo.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION'";then exit 1;fi
 sha256sum "$apk" >> "$arch.txt"
 cp "$arch.txt" "$dir/"
done
cmp <(grep 'certificate SHA-256 digest' arm64-v8a.txt) <(grep 'certificate SHA-256 digest' x86_64.txt)
cmp <(unzip -p kaimemo-arm64-v8a.apk assets/index.android.bundle) <(unzip -p kaimemo-x86_64.apk assets/index.android.bundle)
