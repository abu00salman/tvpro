#!/usr/bin/env bash
set -euo pipefail

# Builds and signs a lean, zero-bloat Android TV Leanback APK directly using Android SDK tools
# (aapt2 + javac + d8 + zipalign + apksigner) — fast, deterministic, and immune to Maven rate limits.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/android-sdk}}"
BT="$(ls -d "$SDK"/build-tools/* | sort -V | tail -n 1)"
PLAT="$(ls -d "$SDK"/platforms/android-3* | sort -V | tail -n 1)"
AJAR="$PLAT/android.jar"

OUT_DIR="${OUT_DIR:-$SCRIPT_DIR/out}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/gen" "$WORK/obj" "$WORK/dex" "$OUT_DIR"

KEYSTORE="${RELEASE_STORE_FILE:-$WORK/release.keystore}"
STOREPASS="${RELEASE_STORE_PASSWORD:-tvpro-release}"
KEYALIAS="${RELEASE_KEY_ALIAS:-tvpro}"
KEYPASS="${RELEASE_KEY_PASSWORD:-tvpro-release}"

if [ ! -f "$KEYSTORE" ]; then
  keytool -genkeypair -noprompt \
    -keystore "$KEYSTORE" \
    -alias "$KEYALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$STOREPASS" \
    -keypass "$KEYPASS" \
    -dname "CN=TV Pro, OU=TV Pro TV, O=TV Pro, L=, ST=, C="
fi

# Ensure local self-contained TV assets are freshly synced before packaging
bash "$SCRIPT_DIR/../scripts/sync-tv-bundles.sh"

"$BT/aapt2" compile --dir "$SCRIPT_DIR/app/src/main/res" -o "$WORK/res.zip"
sed 's/<manifest /<manifest package="app.tvpro.tv" android:versionCode="5" android:versionName="3.1.0" /' \
  "$SCRIPT_DIR/app/src/main/AndroidManifest.xml" > "$WORK/AndroidManifest.xml"

"$BT/aapt2" link \
  -I "$AJAR" \
  --manifest "$WORK/AndroidManifest.xml" \
  -A "$SCRIPT_DIR/app/src/main/assets" \
  --min-sdk-version 22 \
  --target-sdk-version 34 \
  --java "$WORK/gen" \
  -o "$WORK/unsigned.apk" \
  "$WORK/res.zip"

javac -source 8 -target 8 -Xlint:-options -cp "$AJAR" -d "$WORK/obj" \
  "$WORK/gen/app/tvpro/tv/R.java" \
  "$SCRIPT_DIR/app/src/main/java/app/tvpro/tv/MainActivity.java"

"$BT/d8" --release --min-api 22 --lib "$AJAR" --output "$WORK/dex" "$WORK"/obj/app/tvpro/tv/*.class
(cd "$WORK/dex" && zip -q "$WORK/unsigned.apk" classes.dex)

"$BT/zipalign" -f -p 4 "$WORK/unsigned.apk" "$WORK/aligned.apk"
"$BT/apksigner" sign \
  --ks "$KEYSTORE" \
  --ks-key-alias "$KEYALIAS" \
  --ks-pass "pass:$STOREPASS" \
  --key-pass "pass:$KEYPASS" \
  --out "$OUT_DIR/TV-Pro-android-tv.apk" \
  "$WORK/aligned.apk"

"$BT/apksigner" verify --verbose "$OUT_DIR/TV-Pro-android-tv.apk"
ls -lh "$OUT_DIR/TV-Pro-android-tv.apk"
