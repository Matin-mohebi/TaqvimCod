#!/usr/bin/env bash
# make-appimage.sh — package the Neutralino Linux binary + resources.neu
# as an AppImage.
#
# Usage:
#   scripts/make-appimage.sh <binary> <resources.neu> <version> <icon.png> <output.AppImage>
#
# Example (CI):
#   scripts/make-appimage.sh webapp/desktop-dist/TaqvimCod/TaqvimCod-linux_x64 \
#     webapp/desktop-dist/TaqvimCod/resources.neu 1.9.2 \
#     webapp/public/icons/icon-512.png TaqvimCod-v1.9.2-linux-x64.AppImage
#
# appimagetool (and the type2 runtime it embeds) are downloaded at pinned
# versions and verified against pinned SHA-256 digests before use. Bump the
# version and its digest together. Set APPIMAGETOOL=/path/to/appimagetool to
# use a local copy instead of downloading (digest check is then skipped).
#
# NOTE: the AppImage does NOT bundle GTK/WebKit2GTK — the host still needs
# libgtk-3-0 and libwebkit2gtk-4.1-0 (or 4.0) installed, same as the zip.
# The .deb declares those as dependencies; the AppImage cannot.
set -euo pipefail

if [ "$#" -ne 5 ]; then
  echo "usage: $0 <binary> <resources.neu> <version> <icon.png> <output.AppImage>" >&2
  exit 2
fi

BINARY="$1"
RESOURCES="$2"
VERSION="$3"
ICON="$4"
OUTPUT="$5"

for f in "$BINARY" "$RESOURCES" "$ICON"; do
  if [ ! -f "$f" ]; then
    echo "error: input file not found: $f" >&2
    exit 1
  fi
done

case "$OUTPUT" in
  /*) ;;
  *) OUTPUT="$PWD/$OUTPUT" ;;
esac
mkdir -p "$(dirname "$OUTPUT")"

# --- Pinned tools -----------------------------------------------------------
APPIMAGETOOL_VERSION="1.9.1"
APPIMAGETOOL_URL="https://github.com/AppImage/appimagetool/releases/download/${APPIMAGETOOL_VERSION}/appimagetool-x86_64.AppImage"
APPIMAGETOOL_SHA256="ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0"

# Left to itself appimagetool downloads the type2 runtime from a moving
# "continuous" tag and embeds it in the result. Pin it too; if the pinned
# runtime cannot be fetched/verified we warn and let appimagetool use its
# default rather than failing the whole release build.
APPIMAGE_RUNTIME_VERSION="20251108"
APPIMAGE_RUNTIME_URL="https://github.com/AppImage/type2-runtime/releases/download/${APPIMAGE_RUNTIME_VERSION}/runtime-x86_64"
APPIMAGE_RUNTIME_SHA256="2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

fetch_pinned() {
  # $1 = destination, $2 = url, $3 = expected sha256
  curl -fsSL --retry 3 -o "$1.part" "$2"
  echo "${3}  $1.part" | sha256sum -c - >/dev/null
  mv "$1.part" "$1"
}

if [ -n "${APPIMAGETOOL:-}" ]; then
  echo "Using local appimagetool: $APPIMAGETOOL (digest check skipped)"
else
  APPIMAGETOOL="$WORK/appimagetool-x86_64.AppImage"
  echo "Downloading appimagetool ${APPIMAGETOOL_VERSION} (pinned, sha256-verified)..."
  fetch_pinned "$APPIMAGETOOL" "$APPIMAGETOOL_URL" "$APPIMAGETOOL_SHA256"
  chmod +x "$APPIMAGETOOL"
fi

RUNTIME_ARGS=()
if fetch_pinned "$WORK/runtime-x86_64" "$APPIMAGE_RUNTIME_URL" "$APPIMAGE_RUNTIME_SHA256" 2>/dev/null; then
  chmod +x "$WORK/runtime-x86_64"
  RUNTIME_ARGS=(--runtime-file "$WORK/runtime-x86_64")
  echo "Using pinned type2 runtime ${APPIMAGE_RUNTIME_VERSION}."
else
  echo "warning: could not fetch/verify pinned type2 runtime ${APPIMAGE_RUNTIME_VERSION};" >&2
  echo "warning: appimagetool will fetch its default runtime instead." >&2
fi

# --- AppDir -----------------------------------------------------------------
APPDIR="$WORK/TaqvimCod.AppDir"
mkdir -p "$APPDIR/usr/bin" \
         "$APPDIR/usr/share/applications" \
         "$APPDIR/usr/share/icons/hicolor/512x512/apps"

# resources.neu must sit next to the binary.
install -m 0755 "$BINARY"    "$APPDIR/usr/bin/TaqvimCod"
install -m 0644 "$RESOURCES" "$APPDIR/usr/bin/resources.neu"
install -m 0644 "$ICON"      "$APPDIR/taqvimcod.png"
install -m 0644 "$ICON"      "$APPDIR/usr/share/icons/hicolor/512x512/apps/taqvimcod.png"

cat > "$APPDIR/taqvimcod.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=TaqvimCod
Name[fa]=تقویم کد
Comment=Persian (Jalali) calendar
Comment[fa]=تقویم شمسی
Exec=TaqvimCod
Icon=taqvimcod
Terminal=false
Categories=Office;Calendar;
StartupWMClass=TaqvimCod
EOF
cp "$APPDIR/taqvimcod.desktop" "$APPDIR/usr/share/applications/taqvimcod.desktop"

cat > "$APPDIR/AppRun" <<'EOF'
#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
exec "$HERE/usr/bin/TaqvimCod" "$@"
EOF
chmod 0755 "$APPDIR/AppRun"
find "$APPDIR" -type d -exec chmod 0755 {} +

# --appimage-extract-and-run: appimagetool is itself an AppImage and CI
# runners have no FUSE. ARCH tells it which runtime/arch to embed.
ARCH=x86_64 "$APPIMAGETOOL" --appimage-extract-and-run \
  "${RUNTIME_ARGS[@]}" "$APPDIR" "$OUTPUT"
chmod +x "$OUTPUT"
echo "Built $OUTPUT (version ${VERSION})"
