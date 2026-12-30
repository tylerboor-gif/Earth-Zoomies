#!/bin/sh
# Bundles the place builder into the Unreal plugin. Run after any change in src/ or place/.
set -e
cd "$(dirname "$0")/.."
node_modules/.bin/rolldown -c place/rolldown.config.js --log-level warn
python3 -I place/art.py
ls -l unreal/Plugins/ZoomiesWorld/Content/Place
