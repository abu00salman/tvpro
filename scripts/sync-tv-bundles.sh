#!/usr/bin/env bash
set -euo pipefail

# Packages the complete, self-contained TV Pro Smart TV 2.1 application (with local
# hls.min.js + mpegts.min.js + all TV Pro engines + new official icon) directly into:
#   1. tizen/                              (Samsung Smart TV .wgt — ZERO external redirect!)
#   2. android-tv/app/src/main/assets/www/ (Android TV .apk — ZERO external redirect!)

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TARGETS=(
  "$ROOT/tizen"
  "$ROOT/android-tv/app/src/main/assets/www"
)

JS_FILES=(
  i18n.js
  storage.js
  gateway.js
  demo.js
  tmdb.js
  stream-engine.js
  xtream.js
  catalog.js
  playlist-import.js
  tv-link.js
)

for DEST in "${TARGETS[@]}"; do
  mkdir -p "$DEST/js/vendor" "$DEST/fonts"
  cp "$ROOT/tv/tv.css" "$DEST/tv.css"
  cp "$ROOT/tv/tv-polyfills.js" "$DEST/tv-polyfills.js"
  cp "$ROOT/tv/tv-spatial.js" "$DEST/tv-spatial.js"
  cp "$ROOT/tv/tv-keyboard.js" "$DEST/tv-keyboard.js"
  cp "$ROOT/tv/tv-player.js" "$DEST/tv-player.js"
  cp "$ROOT/tv/tv-app.js" "$DEST/tv-app.js"
  cp "$ROOT/tv/fonts/"*.woff2 "$DEST/fonts/"

  for f in "${JS_FILES[@]}"; do
    cp "$ROOT/js/$f" "$DEST/js/$f"
  done
  cp "$ROOT/js/vendor/hls.min.js" "$DEST/js/vendor/hls.min.js"
  cp "$ROOT/js/vendor/mpegts.min.js" "$DEST/js/vendor/mpegts.min.js"
  cp "$ROOT/js/vendor/qrcode.js" "$DEST/js/vendor/qrcode.js"
  cp "$ROOT/icons/icon-512.png" "$DEST/icon.png"

  # Rewrite relative ../js/ and ../icons/ paths to local bundled paths inside the package
  sed \
    -e 's|\.\./js/|js/|g' \
    -e 's|\.\./icons/icon-192\.png|icon.png|g' \
    "$ROOT/tv/index.html" > "$DEST/index.html"

  echo "Synced self-contained TV Pro 3.1 bundle (with fonts) -> $DEST"
done
