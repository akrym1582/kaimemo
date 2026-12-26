#!/usr/bin/env bash
set -euo pipefail
export EXPO_PUBLIC_MODE=${1:?e2e or demo} NODE_ENV=production
case "$1" in
 e2e) bash scripts/tls.sh; abi=x86_64 ;;
 demo) abi=x86_64,arm64-v8a ;;
 smoke) export EXPO_PUBLIC_MODE=demo; abi=x86_64,arm64-v8a ;;
 *) exit 2 ;;
esac
cd apps/mobile
pnpm exec expo prebuild --clean --platform android --no-install
cd android
grep -Fq gradle-9.0.0-bin.zip gradle/wrapper/gradle-wrapper.properties
if [[ $EXPO_PUBLIC_MODE == demo ]]; then
 test ! -e app/src/main/res/raw/local_ca.crt
 mkdir -p app/src/main/assets
 cp ../../../fixtures/{Receipt,Flyer}.png app/src/main/assets/
fi
if [[ $EXPO_PUBLIC_MODE == demo ]]; then
 sed -i '/^android {/a\    splits { abi { enable true; reset(); include "arm64-v8a", "x86_64"; universalApk false } }' app/build.gradle
 if [[ $1 == demo ]]; then sed -i '/^        release {/,/^        }/s/signingConfig signingConfigs.debug/signingConfig null/' app/build.gradle;fi
fi
./gradlew :app:assembleRelease -PreactNativeArchitectures="$abi" --max-workers=2 --no-daemon
if [[ $EXPO_PUBLIC_MODE != demo ]]; then exit 0; fi
mkdir -p ../../../preview
tools="$ANDROID_HOME/build-tools/36.0.0"
if [[ $1 == smoke ]]; then
 for arch in x86_64 arm64-v8a;do cp "app/build/outputs/apk/release/app-$arch-release.apk" "../../../preview/kaimemo-$arch.apk";done
else
 export PREVIEW_PASSWORD=$(openssl rand -hex 24)
 keydir=$(mktemp -d)
 trap 'rm -f "$keydir/preview.jks"' EXIT
 keytool -genkeypair -keystore "$keydir/preview.jks" -alias sample -keyalg RSA -keysize 3072 -validity 365 -dname CN=KaimemoDemo -storepass:env PREVIEW_PASSWORD
 for arch in x86_64 arm64-v8a;do
   "$tools/apksigner" sign --ks "$keydir/preview.jks" --ks-pass env:PREVIEW_PASSWORD --out "../../../preview/kaimemo-$arch.apk" "app/build/outputs/apk/release/app-$arch-release-unsigned.apk"
 done
fi
cd ../../../preview
cp ../docs/demo.md .
git rev-parse HEAD > commit.txt
sha256sum kaimemo-arm64-v8a.apk > SHA256SUMS
for apk in *.apk;do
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
 "$tools/aapt" dump permissions "$apk" > "$dir/$arch.permissions"
 if grep -F "name='android.permission." "$dir/$arch.permissions";then exit 1;fi
 cp "$arch.txt" "$dir/"
done
if [[ $EXPO_PUBLIC_MODE == demo ]];then
 cmp <(grep 'certificate SHA-256 digest' arm64-v8a.txt) <(grep 'certificate SHA-256 digest' x86_64.txt)
 cmp <(unzip -p kaimemo-arm64-v8a.apk assets/index.android.bundle) <(unzip -p kaimemo-x86_64.apk assets/index.android.bundle)
fi
