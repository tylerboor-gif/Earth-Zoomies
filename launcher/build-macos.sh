#!/usr/bin/env bash
set -euo pipefail

launcher_dir="$(cd -- "$(dirname -- "$0")" && pwd)"
repo_dir="$(dirname -- "$launcher_dir")"
output_dir="${1:-$repo_dir/dist}"
mkdir -p "$output_dir"
output_dir="$(cd -- "$output_dir" && pwd)"
go_bin="${EARTH_ZOOMIES_GO:-go}"

if [[ ! -r "$repo_dir/dist/index.html" ]]; then
  printf 'Build the game with npm run build first.\n' >&2
  exit 1
fi
if ! "$go_bin" version >/dev/null 2>&1; then
  printf 'Install Go and set EARTH_ZOOMIES_GO to its executable if needed.\n' >&2
  exit 1
fi

staging="$(mktemp -d "${TMPDIR:-/tmp}/earth-zoomies-macos.XXXXXXXX")"
trap 'rm -rf -- "$staging"' EXIT
app="$staging/Earth Zoomies.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/game"
cp "$launcher_dir/Info.plist" "$app/Contents/Info.plist"
cp -R "$repo_dir/dist/." "$app/Contents/Resources/game/"
rm -f -- "$app/Contents/Resources/game/Earth-Zoomies-macOS.zip"
mkdir -p "$app/Contents/Resources/game/licenses"
cp "$("$go_bin" env GOROOT)/LICENSE" "$app/Contents/Resources/game/licenses/Go.txt"

cd "$launcher_dir"
CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 "$go_bin" build -buildvcs=false -trimpath -ldflags='-s -w' -o "$staging/arm64" .
CGO_ENABLED=0 GOOS=darwin GOARCH=amd64 "$go_bin" build -buildvcs=false -trimpath -ldflags='-s -w' -o "$staging/amd64" .
"$go_bin" run ./tools/packageapp \
  -intel "$staging/amd64" -arm "$staging/arm64" \
  -executable "$app/Contents/MacOS/Earth Zoomies" \
  -texture "$repo_dir/public/world/blue-marble.jpg" \
  -icon "$app/Contents/Resources/Earth Zoomies.icns"
chmod 755 "$app/Contents/MacOS/Earth Zoomies"

# Seal the whole bundle with an ad-hoc signature. Go signs only the Apple Silicon
# binary, and macOS can report a downloaded app without a sealed bundle as damaged.
if command -v codesign >/dev/null 2>&1; then
  codesign --force --sign - "$app"
elif command -v rcodesign >/dev/null 2>&1; then
  rcodesign sign "$app"
else
  printf 'Warning: the app bundle is not signed. Install rcodesign, or build on a Mac.\n' >&2
fi

cp "$launcher_dir/Read Me.txt" "$staging/Read Me.txt"
(
  cd "$staging"
  zip -q -r "$staging/Earth-Zoomies-macOS.zip" "Earth Zoomies.app" "Read Me.txt"
)
mv -f -- "$staging/Earth-Zoomies-macOS.zip" "$output_dir/Earth-Zoomies-macOS.zip"
printf 'Created %s\n' "$output_dir/Earth-Zoomies-macOS.zip"
