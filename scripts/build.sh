#!/usr/bin/env bash
set -euo pipefail
export EXPO_PUBLIC_MODE=${1:?e2e or demo} NODE_ENV=production
case "$1" in
 e2e) bash scripts/tls.sh; abi=x86_64 ;;
 demo) abi=x86_64,arm64-v8a ;;
 smoke) export EXPO_PUBLIC_MODE=demo; abi=x86_64 ;;
 *) exit 2 ;;
esac
cd apps/mobile
pnpm exec expo prebuild --clean --platform android --no-install
cd android
grep -Fq gradle-9.0.0-bin.zip gradle/wrapper/gradle-wrapper.properties
if [[ $EXPO_PUBLIC_MODE == demo ]]; then
 test ! -e app/src/main/res/raw/local_ca.crt
fi
if [[ $1 == demo ]]; then
 sed -i '/^        release {/,/^        }/s/signingConfig signingConfigs.debug/signingConfig null/' app/build.gradle
fi
./gradlew :app:assembleRelease -PreactNativeArchitectures="$abi" --max-workers=2 --no-daemon
if [[ $1 == smoke ]]; then
 mkdir -p ../../../preview
 cp app/build/outputs/apk/release/app-release.apk ../../../preview/kaimemo.apk
elif [[ $1 == demo ]]; then
 mkdir -p ../../../preview
 tools="$ANDROID_HOME/build-tools/36.0.0"
 export PREVIEW_PASSWORD=$(openssl rand -hex 24)
 keydir=$(mktemp -d)
 trap 'rm -f "$keydir/preview.jks"' EXIT
 keytool -genkeypair -keystore "$keydir/preview.jks" -alias sample -keyalg RSA -keysize 3072 -validity 365 -dname CN=KaimemoDemo -storepass:env PREVIEW_PASSWORD
 apk=../../../preview/kaimemo.apk
 "$tools/apksigner" sign --ks "$keydir/preview.jks" --ks-pass env:PREVIEW_PASSWORD --out "$apk" app/build/outputs/apk/release/app-release-unsigned.apk
 "$tools/apksigner" verify "$apk"
 unzip -Z1 "$apk" > "$keydir/files"
 grep -q '^lib/arm64-v8a/' "$keydir/files"
 grep -q '^assets/index.android.bundle' "$keydir/files"
 cd ../../../preview
 sha256sum kaimemo.apk > SHA256SUMS
 cp ../docs/demo.md .
 git rev-parse HEAD > commit.txt
fi
