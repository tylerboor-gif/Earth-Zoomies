#!/bin/bash
# Makes the download that opens on a Mac.   package.sh <flyer-art.zip> <number> <folder for the zip>
# Needs get-cesium.sh and place/build.sh to have run. Takes only files that Git knows, plus the parts named here.
set -euo pipefail
art=$(realpath "$1") number=$2 name=Earth-Zoomies-Unreal-$2 out=$(realpath "$3")/Earth-Zoomies-Unreal-$2.zip
cd "$(dirname "$0")/.."
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
[ -z "$(git status --porcelain -- .)" ] || { echo "Commit first: the package takes what Git has."; exit 1; }
to=$work/$name; mkdir "$to"

# The wonders stay out until something in the game leads to them; they are 0.9 GB.
git ls-files -z -- . ':!:Tools' ':!:*/Tests/*' ':!:*/Tools/*' ':!:Plugins/ZoomiesWonders' ':!:first-flight' ':!:.gitignore' ':!:*/.gitignore' ':!:get-cesium.sh' ':!:README.md' ':!:*/README.md' \
	| xargs -0 cp --parents -pt "$to"
sed -i '/"ZoomiesWonders"/d' "$to/EarthZoomies.uproject"
sed -i '/ZoomiesWonders/d' "$to/Config/DefaultGame.ini"
# With their old dates, a newer package doesn't make a Mac build everything again.
touch -r EarthZoomies.uproject "$to/EarthZoomies.uproject"; touch -r Config/DefaultGame.ini "$to/Config/DefaultGame.ini"
cp -p first-flight/start.sh first-flight/icon.icns "$to/"
sed "s/<number>/$number/g" "first-flight/READ ME.txt" > "$to/READ ME.txt"
echo "first flight $number $(git rev-parse --short HEAD)" > "$to/package.txt"

for part in Plugins/ZoomiesWorld/Art Plugins/ZoomiesWorld/Content/Place; do
	[ -d "$part" ] || { echo "$part is missing: run place/build.sh"; exit 1; }
	mkdir -p "$to/$part" && cp -Rp "$part/." "$to/$part/"
done
unzip -q "$art" -d "$to/Plugins/ZoomiesFlyer"
(cd Plugins && find CesiumForUnreal \( -name Intermediate -o -name Binaries -o -name 'Linux-*' \) -prune -o -type f -print0 | xargs -0 cp --parents -pt "$to/Plugins")
find "$to" \( -name '.DS_Store' -o -name '__pycache__' -o -name '__MACOSX' \) -prune -exec rm -rf {} +

# Nothing private may leave.
if grep -rlaE 'AIza[0-9A-Za-z_-]{30}|gh[pousr]_[0-9A-Za-z]{30}|github_pat_|BEGIN [A-Z ]*PRIVATE KEY' "$to"; then echo "There is a key in the files above."; exit 1; fi
rm -f "$out"; (cd "$work" && zip -qry -7 "$out" "$name")
echo "$out: $(du -h "$out" | cut -f1), $(cd "$to" && find . -type f | wc -l) files, $(du -sh "$to" | cut -f1) unpacked"
