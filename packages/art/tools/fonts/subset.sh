#!/usr/bin/env bash
# One-time font subsetting (not part of the regular build; the output is committed).
# Usage: tools/fonts/subset.sh <dir with the downloaded TTFs>
# Needs fonttools (pyftsubset). Sources and hashes: ATTRIBUTION.md.
# WOFF (zlib) rather than WOFF2 so no brotli module is needed; the files are ~13 KiB each.
# OFL: Titan One has the Reserved Font Name "Titan", so the subset (a modified
# version) is renamed; Atkinson Hyperlegible is renamed too, for consistency.
set -euo pipefail
# Fixed timestamps (fontTools honours SOURCE_DATE_EPOCH) so re-running gives identical bytes.
export SOURCE_DATE_EPOCH=1704067200
SRC="$1"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../fonts"
PY="$(head -1 "$(command -v pyftsubset)" | sed 's/^#!//')"
U="U+0020-007E,U+00A0-00FF,U+00D7,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2022,U+2026,U+2212"
TMP="$(mktemp -d)"
sub() {
  pyftsubset "$SRC/$1" --unicodes="$U" --layout-features='kern,liga,tnum,lnum' \
    --flavor=woff --no-hinting --desubroutinize --name-IDs='*' --output-file="$TMP/f.woff"
  "$PY" "$HERE/rename-font.py" "$TMP/f.woff" "$OUT/$2" "$3" "$4"
}
sub TitanOne-Regular.ttf lg-display-regular.woff "LG Display" Regular
sub AtkinsonHyperlegible-Regular.ttf lg-text-regular.woff "LG Text" Regular
sub AtkinsonHyperlegible-Bold.ttf lg-text-bold.woff "LG Text" Bold
rm -rf "$TMP"
