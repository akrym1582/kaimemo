#!/usr/bin/env bash
set -euo pipefail
root=$PWD
work=$(mktemp -d)
cd "$work"
tools="$ANDROID_HOME/build-tools/36.0.0"
platform="$ANDROID_HOME/platforms/android-35/android.jar"
if [[ ! -f $platform ]];then platform="$ANDROID_HOME/platforms/android-36/android.jar";fi
mkdir assets
cp "$root"/fixtures/Flyer.{pdf,png} assets/
javac --release 11 -cp "$platform" -d . "$root/scripts/share/Sender.java"
"$tools/d8" --min-api 30 --lib "$platform" jp/kaimemo/fixture/*.class
"$tools/aapt2" link -I "$platform" --manifest "$root/scripts/share/AndroidManifest.xml" -A assets -o raw.apk
zip -q raw.apk classes.dex
"$tools/zipalign" -f 4 raw.apk sender.apk
keytool -genkeypair -keystore disposable.jks -alias sender -keyalg RSA -validity 1 -dname CN=Synthetic -storepass disposable
"$tools/apksigner" sign --ks disposable.jks --ks-pass pass:disposable sender.apk
adb install sender.apk
