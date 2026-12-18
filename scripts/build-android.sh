#!/usr/bin/env bash
set -euo pipefail

# Build 鼠窝 Nest Android APK from the web bundle in this repo + android/ shell.
# Required: Node dependencies installed (npm ci), JDK 17+, Android SDK 35 + build-tools 35.
# Optional signing env: KEYSTORE_PATH, KEYSTORE_PASSWORD, KEY_ALIAS, KEY_PASSWORD.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION_NAME="${VERSION_NAME:-$(sed -nE "s/.*APP_VERSION = '([^']+)'.*/\1/p" public/app.js | head -1)}"
VERSION_CODE="${VERSION_CODE:-$(sed -nE 's/.*APP_VERSION_CODE = ([0-9]+).*/\1/p' public/app.js | head -1)}"
BUNDLE_STAMP="${BUNDLE_STAMP:-${VERSION_NAME}-$(date -u +%Y%m%d%H%M%S)}"
OUT_DIR="${OUT_DIR:-$ROOT/dist}"
ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"

if [[ -z "$VERSION_NAME" || -z "$VERSION_CODE" ]]; then
  echo "Could not read APP_VERSION / APP_VERSION_CODE from public/app.js" >&2
  exit 1
fi
if [[ -z "$ANDROID_SDK_ROOT" ]]; then
  echo "ANDROID_SDK_ROOT / ANDROID_HOME is not set" >&2
  exit 1
fi

BUILD_TOOLS="$(ls -d "$ANDROID_SDK_ROOT"/build-tools/* 2>/dev/null | sort -V | tail -1 || true)"
ANDROID_JAR="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
MIPUSH_JAR="$ROOT/android/libs/MiPush_SDK_Client_6_0_1-C.jar"
if [[ ! -d "$BUILD_TOOLS" || ! -f "$ANDROID_JAR" || ! -f "$MIPUSH_JAR" ]]; then
  echo "Android SDK 35 is required (platforms/android-35 and build-tools/35.x)" >&2
  exit 1
fi

AAPT2="$BUILD_TOOLS/aapt2"
D8="$BUILD_TOOLS/d8"
ZIPALIGN="$BUILD_TOOLS/zipalign"
APKSIGNER="$BUILD_TOOLS/apksigner"
if [[ ! -x "$D8" ]]; then
  D8="$(command -v d8 || true)"
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/nest-android.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
STAGE="$WORK/project"
mkdir -p "$STAGE/src" "$STAGE/gen" "$STAGE/obj" "$STAGE/dex" "$STAGE/assets" "$WORK/lib/arm64-v8a" "$OUT_DIR"

cp -R android/src/. "$STAGE/src/"
cp -R android/res "$STAGE/res"
cp android/AndroidManifest.xml "$STAGE/AndroidManifest.xml"
cp android/assets/cacert.pem "$STAGE/assets/cacert.pem"
cp android/libs/arm64-v8a/*.so "$WORK/lib/arm64-v8a/"

cat > "$STAGE/src/com/shuwo/nest/BuildInfo.java" <<EOF
package com.shuwo.nest;

final class BuildInfo {
    static final String APP_VERSION = "${VERSION_NAME}";
    static final String BUNDLE_STAMP = "${BUNDLE_STAMP}";
    private BuildInfo() {
    }
}
EOF

echo "[android] packing web assets (version ${VERSION_NAME} / ${VERSION_CODE}, stamp ${BUNDLE_STAMP})"
(cd "$ROOT" && zip -r -q -D "$STAGE/assets/nest-app.zip" package.json node_modules public server)

echo "[android] compiling resources"
"$AAPT2" compile --dir "$STAGE/res" -o "$WORK/compiled.zip"
"$AAPT2" link \
  -o "$WORK/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$STAGE/AndroidManifest.xml" \
  -R "$WORK/compiled.zip" \
  --java "$STAGE/gen" \
  --auto-add-overlay \
  --min-sdk-version 26 \
  --target-sdk-version 35 \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  -A "$STAGE/assets"

echo "[android] compiling Java"
javac -encoding UTF-8 -source 8 -target 8 -Xlint:-options \
  -classpath "$ANDROID_JAR:$MIPUSH_JAR" \
  -d "$STAGE/obj" \
  $(find "$STAGE/src" "$STAGE/gen" -name '*.java')

echo "[android] dexing"
"$D8" --release --lib "$ANDROID_JAR" --min-api 26 --output "$STAGE/dex" $(find "$STAGE/obj" -name '*.class') "$MIPUSH_JAR"

UNSIGNED="$STAGE/unsigned.apk"
cp "$WORK/base.apk" "$UNSIGNED"
cp "$STAGE"/dex/classes*.dex "$STAGE/"
(cd "$STAGE" && zip -q -D "$UNSIGNED" classes*.dex)
(cd "$WORK" && zip -r -q -D "$STAGE/unsigned.apk" lib/arm64-v8a)

ALIGNED="$STAGE/aligned.apk"
"$ZIPALIGN" -f 4 "$UNSIGNED" "$ALIGNED"

APK_BASE="Nest-v${VERSION_NAME}"
if [[ -n "${KEYSTORE_PATH:-}" && -n "${KEYSTORE_PASSWORD:-}" && -n "${KEY_ALIAS:-}" && -n "${KEY_PASSWORD:-}" ]]; then
  OUT_APK="$OUT_DIR/${APK_BASE}.apk"
  echo "[android] signing ${OUT_APK}"
  "$APKSIGNER" sign \
    --ks "$KEYSTORE_PATH" \
    --ks-key-alias "$KEY_ALIAS" \
    --ks-pass "pass:${KEYSTORE_PASSWORD}" \
    --key-pass "pass:${KEY_PASSWORD}" \
    --v1-signing-enabled false \
    --v2-signing-enabled true \
    --v3-signing-enabled true \
    --out "$OUT_APK" "$ALIGNED"
  "$APKSIGNER" verify --print-certs "$OUT_APK" > "$WORK/certs.txt"
  CERT_SHA256="$(sed -nE 's/.*SHA-256 digest: ([0-9a-f]+).*/\1/p' "$WORK/certs.txt" | head -1)"
  if [[ -n "${EXPECTED_CERT_SHA256:-}" && "$CERT_SHA256" != "$EXPECTED_CERT_SHA256" ]]; then
    echo "Signing certificate mismatch: got $CERT_SHA256, expected $EXPECTED_CERT_SHA256" >&2
    exit 1
  fi
  SIGNED="true"
else
  OUT_APK="$OUT_DIR/${APK_BASE}-unsigned.apk"
  cp "$ALIGNED" "$OUT_APK"
  CERT_SHA256=""
  SIGNED="false"
  echo "[android] signing skipped (KEYSTORE_PATH etc. not set); wrote unsigned APK"
fi

SHA256="$(sha256sum "$OUT_APK" | awk '{print $1}')"
SIZE="$(stat -c%s "$OUT_APK")"
echo "[android] done: $OUT_APK (${SIZE} bytes, sha256 ${SHA256})"
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  {
    echo "apk_path=$OUT_APK"
    echo "apk_name=$(basename "$OUT_APK")"
    echo "sha256=$SHA256"
    echo "size=$SIZE"
    echo "version_name=$VERSION_NAME"
    echo "version_code=$VERSION_CODE"
    echo "signed=$SIGNED"
    echo "cert_sha256=$CERT_SHA256"
  } >> "$GITHUB_OUTPUT"
fi