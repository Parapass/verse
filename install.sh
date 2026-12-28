#!/bin/sh
# Installs or updates Verse on Linux and macOS, without npm:
#   curl -fsSL https://raw.githubusercontent.com/Parapass/verse/main/install.sh | sh
# Removes it: the same line, ending in | sh -s uninstall
# Everything it downloads goes into one folder of its own.
set -eu

VERSION=0.6.4
NODE=24.24.0

fail() {
  echo "Verse: $1" >&2
  exit 1
}

fetch() {
  curl -fsSL --proto '=https' --retry 2 -o "$2" "$1" || fail "Could not download $1"
}

sha256() {
  if command -v sha256sum >/dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

# Sets $node: yours if it is new enough, otherwise a copy just for Verse.
find_node() {
  if [ -z "${VERSE_OWN_NODE:-}" ] && command -v node >/dev/null &&
    node -e 'process.exit(parseInt(process.versions.node) >= 22 ? 0 : 1)' 2>/dev/null; then
    node=node
    return
  fi
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) system=linux-x64 sum=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937 ;;
    Linux-aarch64) system=linux-arm64 sum=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8 ;;
    Darwin-x86_64) system=darwin-x64 sum=584e8ea7a28ae61bd74d550c23883026b6febf7c0def35588a0ff62128875272 ;;
    Darwin-arm64) system=darwin-arm64 sum=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14 ;;
    *) fail 'Install Node.js 22 or later first: https://nodejs.org' ;;
  esac
  node="$dir/node-$NODE"
  [ -x "$node" ] && return
  echo 'Downloading Node.js for Verse...'
  fetch "https://nodejs.org/dist/v$NODE/node-v$NODE-$system.tar.gz" "$temp/node.tgz"
  [ "$(sha256 "$temp/node.tgz")" = "$sum" ] || fail 'The Node.js download is damaged. Try again.'
  tar -xzf "$temp/node.tgz" -C "$temp" "node-v$NODE-$system/bin/node"
  rm -f "$dir"/node-*
  mv "$temp/node-v$NODE-$system/bin/node" "$node"
}

main() {
  action="${1:-install}"
  [ $# -eq 0 ] || shift
  case "$action" in install | uninstall | status) ;; *) fail 'Use install, uninstall or status.' ;; esac
  [ "$(id -u)" != 0 ] || fail 'Run this as yourself, not as root.'

  dir="${XDG_DATA_HOME:-$HOME/.local/share}/verse-installer"
  mkdir -p "$dir"
  temp="$(mktemp -d "$dir/temp-XXXXXX")"
  trap 'rm -rf "$temp"' EXIT
  trap 'exit 1' HUP INT TERM

  find_node
  if [ "$action" = install ] || [ ! -f "$dir/package/cli.cjs" ]; then
    echo "Downloading Verse $VERSION..."
    if [ -n "${VERSE_PACKAGE:-}" ]; then
      cp "$VERSE_PACKAGE" "$temp/verse.tgz"
    else
      fetch "https://github.com/Parapass/verse/releases/download/v$VERSION/verse-deezer-cli-$VERSION.tgz" "$temp/verse.tgz"
    fi
    tar -xzf "$temp/verse.tgz" -C "$temp"
    rm -rf "$dir/package"
    mv "$temp/package" "$dir/package"
  fi

  "$node" "$dir/package/cli.cjs" "$action" "$@"
  if [ "$action" = uninstall ]; then rm -rf "$dir"; fi
}

# At the end, so that half a download does nothing.
main "$@"
