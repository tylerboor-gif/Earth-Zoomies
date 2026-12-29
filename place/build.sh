#!/bin/sh
# Bundles the place builder into the Unreal plugin. Run after any change in src/ or place/.
set -e
cd "$(dirname "$0")/.."
out=unreal/Plugins/ZoomiesWorld/Content/Place
mkdir -p "$out"
for name in builder; do
  node_modules/.bin/rolldown "place/$name.js" --format iife --minify --file "$out/$name.js" --log-level warn
done
ls -l "$out"
python3 -I place/art.py
