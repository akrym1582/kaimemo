#!/usr/bin/env bash
# Offline signing primitive. No release job or production key is configured.
set -euo pipefail
set +x
umask 077
: "${PREVIEW_KEYSTORE:?}" "${PREVIEW_STORE_PASSWORD:?}" "${PREVIEW_CERT_SHA256:?}" "${PREVIEW_CERT_SHA1:?}" "${APPROVED_UNSIGNED_SHA256:?}"
tools="${ANDROID_HOME:?}/build-tools/36.0.0"
input=${1:?unsigned apk}
output=${2:?new signed apk}
[[ ! -e $output && ! -L $output && $PREVIEW_CERT_SHA256 =~ ^[A-F0-9]{64}$ && $PREVIEW_CERT_SHA1 =~ ^[A-F0-9]{40}$ ]]
repo=$(cd "$(dirname "$0")/.." && pwd -P)
[[ -f $PREVIEW_KEYSTORE && $(realpath "$PREVIEW_KEYSTORE") != "$repo/"* ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$input" "$work/input.apk"
[[ $(sha256sum "$work/input.apk" | cut -d' ' -f1) == "$APPROVED_UNSIGNED_SHA256" ]]
"$tools/aapt" dump badging "$work/input.apk" > "$work/info"
grep -q "^package: name='jp[.]kaimemo[.]preview' " "$work/info"
if grep -q '^application-debuggable' "$work/info";then exit 1;fi
# Never sign with an unexpected alias or fingerprint.
keytool -exportcert -keystore "$PREVIEW_KEYSTORE" -alias family-preview -storepass:env PREVIEW_STORE_PASSWORD > "$work/cert.der"
[[ $(sha256sum "$work/cert.der"|cut -d' ' -f1) == "${PREVIEW_CERT_SHA256,,}" ]]
[[ $(sha1sum "$work/cert.der"|cut -d' ' -f1) == "${PREVIEW_CERT_SHA1,,}" ]]
"$tools/apksigner" sign --ks "$PREVIEW_KEYSTORE" --ks-key-alias family-preview --ks-pass env:PREVIEW_STORE_PASSWORD --out "$work/result.apk" "$work/input.apk"
"$tools/apksigner" verify --print-certs "$work/result.apk" > "$work/report"
grep -Fxq "Signer #1 certificate SHA-256 digest: ${PREVIEW_CERT_SHA256,,}" "$work/report"
grep -Fxq "Signer #1 certificate SHA-1 digest: ${PREVIEW_CERT_SHA1,,}" "$work/report"
test "$(grep -c 'certificate SHA-256 digest:' "$work/report")" = 1
ln "$work/result.apk" "$output" 2>/dev/null || (set -C; cat "$work/result.apk" > "$output")
