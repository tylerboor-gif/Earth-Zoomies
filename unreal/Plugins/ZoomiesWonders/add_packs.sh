#!/bin/bash
# Puts downloaded wonders in place.   add_packs.sh <folder to look in> <Art folder>
# Takes Wonder-<Name>.zip, and the folder that Safari makes of one. What is there already is left alone, so it can run at
# every start. Says one line for each wonder it adds, and nothing otherwise. Has to work in the Mac's bash 3.2.
from=$1 art=$2
[ -d "$from" ] && [ -n "$art" ] || exit 0
new=
trap '[ -z "$new" ] || rm -rf "$new"' EXIT
for one in "$from"/Wonder-*; do
	size=
	case $one in
		*.zip) [ -f "$one" ] || continue
			book=$(unzip -Z1 "$one" 2>/dev/null | grep -E '^([a-z]+)/\1\.json$' | head -1)
			[ -n "$book" ] || echo "$(basename "$one") is damaged or not finished. Please download it again."
			[ -n "$book" ] && size=$(unzip -p "$one" "$book" 2>/dev/null | wc -c | tr -d ' ') ;;
		*) [ -d "$one" ] || continue
			for file in "$one"/*/*.json; do
				[ -f "$file" ] && book=$(basename "$(dirname "$file")")/$(basename "$file") && size=$(wc -c < "$file" | tr -d ' ')
			done ;;
	esac
	[ "${size:-0}" -gt 0 ] || continue
	wonder=${book%%/*}
	[ "$size" != "$(cat "$art/$wonder/.size" 2>/dev/null)" ] || continue
	# Into a folder beside it first: a half finished copy must not look like a wonder.
	new=$art/.new; rm -rf "$new"; mkdir -p "$new" || exit 1
	case $one in
		*.zip) unzip -q "$one" -d "$new" 2>/dev/null ;;
		*) cp -Rp "$one/." "$new/" ;;
	esac || { echo "$(basename "$one") is damaged or not finished. Please download it again."; rm -rf "$new"; continue; }
	[ -f "$new/$book" ] || { rm -rf "$new"; continue; }
	mkdir -p "$art/stone"
	[ ! -d "$new/stone" ] || cp -Rp "$new/stone/." "$art/stone/" || exit 1
	rm -rf "${art:?}/$wonder"
	mv "$new/$wonder" "$art/$wonder" && echo "$size" > "$art/$wonder/.size" && echo "Added a wonder: $wonder"
	rm -rf "$new"
done
exit 0
