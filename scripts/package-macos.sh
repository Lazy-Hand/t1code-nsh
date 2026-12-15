#!/usr/bin/env bash
# Package the macOS desktop app + both server binaries into one .pkg
# (optionally wrapped in a .dmg).
#
# NSH packages carry no executables, so the Rust sidecars travel
# beside the .app in the pkg payload and install to /usr/local/bin;
# the app discovers them there (see serverBinaryCandidates /
# sidecarBinaryCandidates) and copies them into its data dir.
#
# Usage:
#   scripts/package-macos.sh [--dmg] [--skip-build]
#                            [--sign "Developer ID Installer: Name (TEAMID)"]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

DMG=0
SKIP_BUILD=0
SIGN_IDENTITY=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dmg) DMG=1 ;;
    --skip-build) SKIP_BUILD=1 ;;
    --sign)
      SIGN_IDENTITY="${2:?--sign needs an identity}"
      shift
      ;;
    -h|--help)
      echo "usage: scripts/package-macos.sh [--dmg] [--skip-build] [--sign 'Developer ID Installer: …']"
      exit 0
      ;;
    *)
      echo "unknown arg: $1" >&2
      exit 2
      ;;
  esac
  shift
done

VERSION="$(python3 -c 'import json; print(json.load(open("nsh.json"))["version"])')"
DIST="$ROOT/dist"
PKGROOT="$DIST/pkgroot"

if [ "$SKIP_BUILD" -ne 1 ]; then
  echo "== building server (release)"
  cargo build --release --manifest-path server/Cargo.toml
  echo "== building browser server (release)"
  cargo build --release --manifest-path ext/browser-server/Cargo.toml
fi
for bin in server/target/release/t1code-nsh-server ext/browser-server/target/release/t1code-browser-server; do
  if [ ! -f "$bin" ]; then
    echo "missing binary: $bin (build first or drop --skip-build)" >&2
    exit 1
  fi
done

echo "== packaging app (nsh package --target macos)"
nsh package --target macos
APP_PATH="$(find .nsh/out -maxdepth 3 -name '*.app' -type d | head -n 1)"
if [ -z "$APP_PATH" ]; then
  echo "no .app found under .nsh/out:" >&2
  ls -la .nsh/out >&2
  exit 1
fi
echo "app: $APP_PATH"

echo "== assembling pkg payload"
rm -rf "$PKGROOT"
mkdir -p "$PKGROOT/Applications" "$PKGROOT/usr/local/bin"
ditto --norsrc "$APP_PATH" "$PKGROOT/Applications/$(basename "$APP_PATH")"
ditto --norsrc server/target/release/t1code-nsh-server "$PKGROOT/usr/local/bin/t1code-nsh-server"
ditto --norsrc ext/browser-server/target/release/t1code-browser-server "$PKGROOT/usr/local/bin/t1code-browser-server"
chmod +x "$PKGROOT/usr/local/bin/t1code-nsh-server" "$PKGROOT/usr/local/bin/t1code-browser-server"
# Strip extended attributes so pkgbuild does not embed AppleDouble ('._*') files.
xattr -cr "$PKGROOT" 2>/dev/null || true
find "$PKGROOT" -name '._*' -delete

mkdir -p "$DIST"
PKG="$DIST/t1code-nsh-${VERSION}.pkg"
SIGN_ARGS=()
if [ -n "$SIGN_IDENTITY" ]; then
  SIGN_ARGS=(--sign "$SIGN_IDENTITY" --timestamp)
fi
echo "== building pkg: $PKG"
pkgbuild --root "$PKGROOT" \
  --identifier com.example.t1codensh \
  --version "$VERSION" \
  --install-location / \
  ${SIGN_ARGS[@]+"${SIGN_ARGS[@]}"} \
  "$PKG"

if [ "$DMG" -eq 1 ]; then
  echo "== wrapping in DMG"
  DMGDIR="$DIST/dmg"
  rm -rf "$DMGDIR"
  mkdir -p "$DMGDIR"
  cp "$PKG" "$DMGDIR/"
  hdiutil create -volname "T3 Code NSH" -srcfolder "$DMGDIR" -ov "$DIST/T3-Code-NSH-${VERSION}.dmg"
fi

echo "done: $PKG"
echo "install: sudo installer -pkg \"$PKG\" -target /"