#!/usr/bin/env bash
#
# Downloads cvc5 in WebAssembly, from a release of cvc5, into wasm/:
#
#   wasm/cvc5.js  wasm/cvc5.wasm
#   wasm/manifest.json   {"version": "1.4.2", "bytes": 31055062}, for the progress of the download
#
# The build copies them to ../app/cvc5/, where the app runs them in your browser.
#
#   scripts/fetch-wasm.sh                     # cvc5 1.4.2
#   CVC5_VERSION=1.4.1 scripts/fetch-wasm.sh
#
# The GPL build, like the web service: it supports finite fields (CoCoA).

set -euo pipefail

VERSION=${CVC5_VERSION:-1.4.2}
DIR=$(cd "$(dirname "$0")/.." && pwd)/wasm

if grep -q "\"version\": \"$VERSION\"" "$DIR/manifest.json" 2>/dev/null; then
  echo "cvc5 $VERSION is already in $DIR"
  exit 0
fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
echo "downloading cvc5 $VERSION (WebAssembly)"
curl --fail --location --silent --show-error -o "$TMP/cvc5.zip" \
  "https://github.com/cvc5/cvc5/releases/download/cvc5-$VERSION/cvc5-Wasm-gpl.zip"
unzip -q "$TMP/cvc5.zip" -d "$TMP"
mkdir -p "$DIR"
cp "$TMP"/cvc5-Wasm-gpl/cvc5.js "$TMP"/cvc5-Wasm-gpl/cvc5.wasm "$DIR"/
rm -f "$DIR/version"
printf '{"version": "%s", "bytes": %s}\n' "$VERSION" "$(wc -c < "$DIR/cvc5.wasm" | tr -d ' ')" > "$DIR/manifest.json"
echo "cvc5 $VERSION is in $DIR"
