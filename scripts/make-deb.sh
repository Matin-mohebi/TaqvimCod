#!/usr/bin/env bash
# make-deb.sh — package the Neutralino Linux binary + resources.neu as a .deb.
#
# Usage:
#   scripts/make-deb.sh <binary> <resources.neu> <version> <icon.png> <output.deb>
#
# Example (CI):
#   scripts/make-deb.sh webapp/desktop-dist/TaqvimCod/TaqvimCod-linux_x64 \
#     webapp/desktop-dist/TaqvimCod/resources.neu 1.9.2 \
#     webapp/public/icons/icon-512.png taqvimcod_1.9.2_amd64.deb
#
# Layout inside the package:
#   /usr/lib/taqvimcod/TaqvimCod      Neutralino binary
#   /usr/lib/taqvimcod/resources.neu  must stay next to the binary
#   /usr/bin/taqvimcod                wrapper script (execs the real binary,
#                                     so resources.neu is found next to it)
#   /usr/share/applications/taqvimcod.desktop
#   /usr/share/icons/hicolor/512x512/apps/taqvimcod.png
#
# Requires: dpkg-deb (preinstalled on GitHub ubuntu runners).
set -euo pipefail

if [ "$#" -ne 5 ]; then
  echo "usage: $0 <binary> <resources.neu> <version> <icon.png> <output.deb>" >&2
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
command -v dpkg-deb >/dev/null 2>&1 || { echo "error: dpkg-deb not found" >&2; exit 1; }

# Resolve output to an absolute path before we cd anywhere.
case "$OUTPUT" in
  /*) ;;
  *) OUTPUT="$PWD/$OUTPUT" ;;
esac
mkdir -p "$(dirname "$OUTPUT")"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
ROOT="$STAGE/pkg"

mkdir -p "$ROOT/DEBIAN" \
         "$ROOT/usr/lib/taqvimcod" \
         "$ROOT/usr/bin" \
         "$ROOT/usr/share/applications" \
         "$ROOT/usr/share/icons/hicolor/512x512/apps" \
         "$ROOT/usr/share/pixmaps"

install -m 0755 "$BINARY"    "$ROOT/usr/lib/taqvimcod/TaqvimCod"
install -m 0644 "$RESOURCES" "$ROOT/usr/lib/taqvimcod/resources.neu"
install -m 0644 "$ICON"      "$ROOT/usr/share/icons/hicolor/512x512/apps/taqvimcod.png"
install -m 0644 "$ICON"      "$ROOT/usr/share/pixmaps/taqvimcod.png"

cat > "$ROOT/usr/bin/taqvimcod" <<'EOF'
#!/bin/sh
exec /usr/lib/taqvimcod/TaqvimCod "$@"
EOF
chmod 0755 "$ROOT/usr/bin/taqvimcod"

cat > "$ROOT/usr/share/applications/taqvimcod.desktop" <<'EOF'
[Desktop Entry]
Type=Application
Name=TaqvimCod
Name[fa]=تقویم کد
Comment=Persian (Jalali) calendar
Comment[fa]=تقویم شمسی
Exec=taqvimcod
Icon=taqvimcod
Terminal=false
Categories=Office;Calendar;
StartupWMClass=TaqvimCod
EOF
chmod 0644 "$ROOT/usr/share/applications/taqvimcod.desktop"

INSTALLED_SIZE="$(du -sk "$ROOT/usr" | cut -f1)"

# Neutralino's Linux binary links GTK 3 + WebKit2GTK. Newer distros ship
# libwebkit2gtk-4.1-0, older ones (e.g. Ubuntu 22.04) libwebkit2gtk-4.0-37.
cat > "$ROOT/DEBIAN/control" <<EOF
Package: taqvimcod
Version: ${VERSION}
Section: utils
Priority: optional
Architecture: amd64
Depends: libgtk-3-0, libwebkit2gtk-4.1-0 | libwebkit2gtk-4.0-37
Installed-Size: ${INSTALLED_SIZE}
Maintainer: TaqvimCod maintainers
Description: TaqvimCod — Persian (Jalali) calendar
 Desktop build of TaqvimCod (Neutralino shell around the web app):
 Jalali calendar with holidays, occasions and date conversion.
EOF
chmod 0644 "$ROOT/DEBIAN/control"

# mktemp -d is 0700 and umasks vary; dpkg-deb rejects a control directory
# outside 0755-0775, so normalise directory permissions explicitly.
find "$ROOT" -type d -exec chmod 0755 {} +

# --root-owner-group needs dpkg >= 1.19; available on GitHub ubuntu runners.
dpkg-deb --root-owner-group --build "$ROOT" "$OUTPUT"
echo "Built $OUTPUT"
