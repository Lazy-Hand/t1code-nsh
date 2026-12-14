#!/bin/sh
# Installs the local environment server where the app looks for it.
#
# NSH packages carry no executables (assets are images, fonts and sounds), so a
# packaged app finds the sidecar at ~/.local/bin/t1code-nsh-server. Build it
# first (cargo build --release --manifest-path server/Cargo.toml) or pass a
# binary: ./server/install.sh path/to/t1code-nsh-server
set -eu

repo=$(cd "$(dirname "$0")/.." && pwd)
binary=${1:-"$repo/server/target/release/t1code-nsh-server"}
target="${HOME}/.local/bin/t1code-nsh-server"

if [ ! -f "$binary" ]; then
  echo "no server binary at $binary" >&2
  echo "build it with: cargo build --release --manifest-path server/Cargo.toml" >&2
  exit 1
fi

mkdir -p "${HOME}/.local/bin"
cp "$binary" "$target"
chmod +x "$target"
echo "installed $target"
