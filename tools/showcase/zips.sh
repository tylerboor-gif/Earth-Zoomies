#!/bin/bash
# One zip for each finished piece and one for what they share: what package.sh takes.   zips.sh <Content/Place> <folder for the zips> [pieces]
set -e
place=$(realpath "$1"); mkdir -p "$2"; to=$(realpath "$2"); shift 2; cd "$place"
for piece in "${@:-$(ls -d Shared p_*)}"; do for one in $piece; do
	rm -f "/tmp/$one.zip"; zip -q -r "/tmp/$one.zip" "$one" -x '*.tmp' '*/T_ground_kind.png'; cp "/tmp/$one.zip" "$to/$one.zip.new"; mv "$to/$one.zip.new" "$to/$one.zip"; rm "/tmp/$one.zip"; du -m "$to/$one.zip"
done; done
