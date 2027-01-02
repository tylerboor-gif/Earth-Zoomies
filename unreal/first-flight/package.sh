#!/bin/bash
# Makes the download that opens on a Mac.   package.sh <flyer-art.zip> <number> <folder for the zip> <folder with the finely built land>
# That folder holds Shared.zip and one zip for each piece, such as p_0_0.zip, written by tools/showcase.
# Needs get-cesium.sh and place/build.sh to have run. Takes only files that Git knows, plus the parts named here.
set -euo pipefail
art=$(realpath "$1") number=$2 name=Earth-Zoomies-Unreal-$2 out=$(realpath "$3")/Earth-Zoomies-Unreal-$2.zip land=$(realpath "$4")
cd "$(dirname "$0")/.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
[ -z "$(git status --porcelain -- .)" ] || { echo "Commit first: the package takes what Git has."; exit 1; }
to=$work/$name; mkdir "$to"

# The quest waits for a first flight that works, like the wonders (see start.sh).
# The wonders themselves are downloads of their own, 1.3 GB together. start.sh adds the ones it finds in Downloads.
git ls-files -z -- . ':!:Plugins/ZoomiesQuest' ':!:Tools' ':!:*/Tests/*' ':!:*/Tools/*' ':!:first-flight' ':!:.gitignore' ':!:*/.gitignore' ':!:get-cesium.sh' ':!:cesium-changes' ':!:README.md' ':!:*/README.md' \
	| xargs -0 cp --parents -pt "$to"
cp -p first-flight/start.sh first-flight/app.applescript first-flight/icon.icns "$to/"
sed "s/<number>/$number/g" "first-flight/READ ME.txt" > "$to/READ ME.txt"
echo "first flight $number $(git rev-parse --short HEAD)" > "$to/package.txt"

for part in Plugins/ZoomiesWorld/Art Plugins/ZoomiesWorld/Content/Place; do
	[ -d "$part" ] || { echo "$part is missing: run place/build.sh"; exit 1; }
	mkdir -p "$to/$part" && cp -Rp "$part/." "$to/$part/"
done
unzip -q "$art" -d "$to/Plugins/ZoomiesFlyer"
fine=$to/Plugins/ZoomiesShowcase/Content/Place
for piece in "$land"/*.zip; do unzip -q "$piece" -d "$fine"; done
for piece in Shared/{Trees.zsm,Small.zsm,card.jpg} p_0_0/layout.bin; do [ -s "$fine/$piece" ] || { echo "$piece is missing in $land"; exit 1; }; done
for piece in "$fine"/p_*; do for part in layout.bin Homes.zsm Ground.zsm T_ground_tint.jpg T_ground_kind.png; do [ -s "$piece/$part" ] || { echo "$piece has no $part"; exit 1; }; done; done
python3 first-flight/pack_land.py "$fine" "$work/land.tar.xz"
find "$fine" \( -name '*.zsm' -o -name '*.bin' \) -delete; mv "$work/land.tar.xz" "$fine/"
(cd Plugins && find CesiumForUnreal \( -name Intermediate -o -name Binaries -o -name 'Linux-*' \) -prune -o -type f -print0 | xargs -0 cp --parents -pt "$to/Plugins")
find "$to" \( -name '.DS_Store' -o -name '__pycache__' -o -name '__MACOSX' \) -prune -exec rm -rf {} +

# Nothing private may leave.
if grep -rlaE 'AIza[0-9A-Za-z_-]{30}|gh[pousr]_[0-9A-Za-z]{30}|github_pat_|BEGIN [A-Z ]*PRIVATE KEY' "$to"; then echo "There is a key in the files above."; exit 1; fi
rm -f "$out"; (cd "$work" && zip -qry -7 "$out" "$name")
echo "$out: $(du -h "$out" | cut -f1), $(cd "$to" && find . -type f | wc -l) files, $(du -sh "$to" | cut -f1) unpacked"
