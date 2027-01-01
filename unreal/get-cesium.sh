#!/bin/sh
# Puts Cesium for Unreal, the add-on that brings in the real Earth, into Plugins/. usage: get-cesium.sh [the zip, if you have it]
# Cesium has no ready-made build for 5.9. Its zip for 5.8 holds the source and its finished libraries, so Unreal can compile it with the game.
set -e
version=2.33.0
cd "$(dirname "$0")/Plugins"
[ ! -e CesiumForUnreal ] || { echo "Plugins/CesiumForUnreal is there already. Move it away first."; exit 1; }
zip=$1 work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [ -z "$zip" ]; then
	zip=$work/cesium.zip
	curl -fL --retry 3 -o "$zip" "https://github.com/CesiumGS/cesium-unreal/releases/download/v$version/CesiumForUnreal-58-v$version.zip"
fi
# The finished parts are for 5.8 only, and the libraries for Windows and phones aren't needed.
unzip -q "$zip" -d "$work" -x '*/Binaries/*' '*/Intermediate/*' '*/lib/Windows*' '*/lib/Android*' '*/lib/iOS*'
grep -v -e '"EngineVersion"' -e '"Installed"' "$work/CesiumForUnreal/CesiumForUnreal.uplugin" > "$work/uplugin"
mv "$work/uplugin" "$work/CesiumForUnreal/CesiumForUnreal.uplugin"
mv "$work/CesiumForUnreal" .
# What we changed in it, the same folders again.
cp -R ../cesium-changes/. CesiumForUnreal/
echo "Cesium $version is in place."
