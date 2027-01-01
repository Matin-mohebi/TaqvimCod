#!/usr/bin/env bash
# make-dmg.sh — package a Neutralino macOS binary + resources.neu as a
# TaqvimCod.app inside a .dmg. Must run on macOS (uses hdiutil; sips/iconutil
# and codesign are used best-effort when available).
#
# Usage:
#   scripts/make-dmg.sh <binary> <resources.neu> <version> <arch> <output.dmg> [icon.png]
#   <arch> is "arm64" or "x64" (used for LSMinimumSystemVersion only;
#   the binary itself decides what it runs on).
#
# Example (CI):
#   scripts/make-dmg.sh desktop-raw/TaqvimCod-mac_arm64 desktop-raw/resources.neu \
#     1.9.2 arm64 TaqvimCod-v1.9.2-mac-arm64.dmg webapp/public/icons/icon-512.png
#
# The app is ad-hoc signed only (no Developer ID, no notarization), so
# Gatekeeper will warn on first launch: right-click -> Open, or
#   xattr -dr com.apple.quarantine /Applications/TaqvimCod.app
set -euo pipefail

if [ "$#" -lt 5 ] || [ "$#" -gt 6 ]; then
  echo "usage: $0 <binary> <resources.neu> <version> <arm64|x64> <output.dmg> [icon.png]" >&2
  exit 2
fi

BINARY="$1"
RESOURCES="$2"
VERSION="$3"
ARCH="$4"
OUTPUT="$5"
ICON="${6:-}"

case "$ARCH" in
  arm64) MIN_MACOS="11.0" ;;
  x64)   MIN_MACOS="10.13" ;;
  *) echo "error: arch must be arm64 or x64, got: $ARCH" >&2; exit 2 ;;
esac

for f in "$BINARY" "$RESOURCES"; do
  if [ ! -f "$f" ]; then
    echo "error: input file not found: $f" >&2
    exit 1
  fi
done
command -v hdiutil >/dev/null 2>&1 || { echo "error: hdiutil not found (run this on macOS)" >&2; exit 1; }

case "$OUTPUT" in
  /*) ;;
  *) OUTPUT="$PWD/$OUTPUT" ;;
esac
mkdir -p "$(dirname "$OUTPUT")"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

APP="$WORK/stage/TaqvimCod.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

# resources.neu must sit next to the binary, hence Contents/MacOS/.
install -m 0755 "$BINARY"    "$APP/Contents/MacOS/TaqvimCod"
install -m 0644 "$RESOURCES" "$APP/Contents/MacOS/resources.neu"

# Best-effort .icns from the PNG icon (needs sips + iconutil, both stock).
ICON_PLIST=""
if [ -n "$ICON" ] && [ -f "$ICON" ] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  ICONSET="$WORK/TaqvimCod.iconset"
  mkdir -p "$ICONSET"
  for size in 16 32 64 128 256 512; do
    sips -z "$size" "$size" "$ICON" --out "$ICONSET/icon_${size}x${size}.png" >/dev/null 2>&1 || true
    double=$((size * 2))
    sips -z "$double" "$double" "$ICON" --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null 2>&1 || true
  done
  if iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/TaqvimCod.icns" 2>/dev/null; then
    ICON_PLIST="	<key>CFBundleIconFile</key>
	<string>TaqvimCod</string>"
  else
    echo "warning: iconutil failed; building .dmg without a custom icon" >&2
  fi
fi

cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleName</key>
	<string>TaqvimCod</string>
	<key>CFBundleDisplayName</key>
	<string>TaqvimCod</string>
	<key>CFBundleIdentifier</key>
	<string>ir.matin.taqvimcod</string>
	<key>CFBundleVersion</key>
	<string>${VERSION}</string>
	<key>CFBundleShortVersionString</key>
	<string>${VERSION}</string>
	<key>CFBundleExecutable</key>
	<string>TaqvimCod</string>
	<key>CFBundlePackageType</key>
	<string>APPL</string>
${ICON_PLIST}
	<key>LSMinimumSystemVersion</key>
	<string>${MIN_MACOS}</string>
	<key>NSHighResolutionCapable</key>
	<true/>
</dict>
</plist>
EOF

# Ad-hoc signature: arm64 code must carry at least an ad-hoc signature to
# run at all. This is NOT Developer ID signing/notarization (Gatekeeper
# will still warn); best-effort so a codesign hiccup doesn't kill the build.
if command -v codesign >/dev/null 2>&1; then
  codesign --force --deep --sign - "$APP" 2>/dev/null \
    || echo "warning: ad-hoc codesign failed; continuing unsigned" >&2
fi

# Drag-to-install layout: app + /Applications symlink.
ln -s /Applications "$WORK/stage/Applications"

rm -f "$OUTPUT"
hdiutil create -volname "TaqvimCod" -srcfolder "$WORK/stage" \
  -ov -format UDZO "$OUTPUT"
echo "Built $OUTPUT (version ${VERSION}, ${ARCH})"
