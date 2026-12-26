#!/usr/bin/env bash
# No Android code or installable family app. Test the signature on two dummy APK containers.
set -euo pipefail
set +x
umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tools="$ANDROID_HOME/build-tools/36.0.0"
export PREVIEW_KEYSTORE="$work/test.p12"
export PREVIEW_STORE_PASSWORD=$(openssl rand -hex 24)
keytool -genkeypair -keystore "$PREVIEW_KEYSTORE" -storepass:env PREVIEW_STORE_PASSWORD -alias family-preview -dname CN=Disposable -keyalg RSA -validity 1
keytool -exportcert -keystore "$PREVIEW_KEYSTORE" -alias family-preview -storepass:env PREVIEW_STORE_PASSWORD > "$work/public.der"
export PREVIEW_CERT_SHA256=$(sha256sum "$work/public.der"|cut -d' ' -f1|tr a-f A-F)
export PREVIEW_CERT_SHA1=$(sha1sum "$work/public.der"|cut -d' ' -f1|tr a-f A-F)
build_fixture(){
 echo "<manifest package=\"jp.kaimemo.$1\"><application/></manifest>" > "$work/AndroidManifest.xml"
 mkdir -p "$work/assets"
 echo "$2" > "$work/assets/version"
 "$tools/aapt2" link --manifest "$work/AndroidManifest.xml" -A "$work/assets" -o "$work/input.apk"
 export APPROVED_UNSIGNED_SHA256=$(sha256sum "$work/input.apk"|cut -d' ' -f1)
}
reject(){
 if bash scripts/preview-sign.sh "$work/input.apk" "$work/bad.apk";then exit 1;fi
 test ! -e "$work/bad.apk"
}
build_fixture demo 1
reject
for version in 1 2; do
 build_fixture preview "$version"
 PREVIEW_CERT_SHA256=$(printf '0%.0s' {1..64}) reject
 APPROVED_UNSIGNED_SHA256=wrong reject
 bash scripts/preview-sign.sh "$work/input.apk" "$work/$version.apk"
 "$tools/apksigner" verify --print-certs "$work/$version.apk" > "$work/$version.txt"
done
cmp "$work/1.txt" "$work/2.txt"
echo "Two fixtures signed with one test certificate. Wrong package, digest and pin rejected."
