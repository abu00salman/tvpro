#!/usr/bin/env bash
# Same optional Tizen Studio profile approach used by RaM TV.
set -euo pipefail
: "${TIZEN_PROFILE:?Set TIZEN_PROFILE to your existing Samsung TV certificate profile}"
command -v tizen >/dev/null || { echo "Tizen Studio CLI is required"; exit 1; }
cd "$(dirname "$0")/.."
python3 scripts/package-tv.py
tizen package -t wgt -s "$TIZEN_PROFILE" -- build/samsung
mv build/samsung/*.wgt dist/TVPro-Samsung.wgt
unzip -l dist/TVPro-Samsung.wgt | grep -E 'author-signature.xml|signature1.xml'
