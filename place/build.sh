#!/bin/sh
# Bundles the place builder into the Unreal plugin. Run after any change in src/ or place/.
set -e
cd "$(dirname "$0")/.."
# Lindens and birches without the loose lumps of bark in their crowns. Takes a minute and a half, so only once.
clean=node_modules/.cache/trees
if [ ! -s $clean/trees.bin ] || [ public/world/plants/trees.bin -nt $clean/trees.bin ] || [ place/clean_bark.py -nt $clean/trees.bin ]; then
  mkdir -p $clean
  python3 -I place/clean_bark.py public/world/plants $clean
fi
node_modules/.bin/rolldown -c place/rolldown.config.js --log-level warn
python3 -I place/art.py
ls -l unreal/Plugins/ZoomiesWorld/Content/Place
