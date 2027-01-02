#!/bin/bash
# Earth Zoomies in Unreal: checks this Mac, builds the game and opens it.
#   bash ~/Downloads/Earth-Zoomies-Unreal-<number>/start.sh
# The first time it also makes an app, "Earth Zoomies Unreal". From then on, double-click that: it runs this file
# with --app, which opens the game without a Terminal window, and offers a newer download if there is one.
# The game itself runs it with --report, which writes send-this.txt while he flies and shows it in Finder.
# It writes only that app and the folder below. It has to work in the bash that comes with a Mac, version 3.2.

from=$(cd "$(dirname "$0")" && pwd -P)
home=$HOME/EarthZoomiesUnreal    # out of Downloads, which macOS guards, and iCloud doesn't copy it
project=$home/EarthZoomies.uproject
logs=$home/Saved/Logs
report=$home/send-this.txt
window=yes; case $1 in --app|--report) window= ;; esac

say() { [ -z "$window" ] || { echo; printf '%s\n' "$@"; }; }
ask() { # text, buttons... The last one is the answer to Return. Prints the one that was pressed.
	osascript -e 'on run argv' -e 'set choices to rest of argv' \
		-e 'return button returned of (display dialog (item 1 of argv) buttons choices default button (count of choices) with title "Earth Zoomies")' \
		-e 'end run' "$@" 2>/dev/null
}
stop() {
	if [ -n "$window" ]; then say "STOPPED: $1"; shift; [ $# -eq 0 ] || printf '%s\n' "$@"
	else ask "$(printf '%s\n' "$@")" OK >/dev/null; fi
	exit 1
}
in_terminal() { # opens a Terminal window that runs a start.sh
	mkdir -p "$home/Saved"
	printf '#!/bin/bash\nclear\nbash "%s"\n' "$1" > "$home/Saved/Earth Zoomies.command"
	chmod +x "$home/Saved/Earth Zoomies.command"
	open -a Terminal "$home/Saved/Earth Zoomies.command"
	exit
}
number() { sed -nE 's/^first flight ([0-9]+).*/\1/p' | head -1; }

# Unreal's own record of a flight has a row for each frame and hundreds of columns. This says where the time went. Nothing
# but the names and numbers of the columns gets through: the file also knows the player's name and where the camera was.
sum_up() { # a flight-*.csv
	awk -F, '
		FNR == 1 { file++ }
		/^\[/ { next }
		file == 1 { if ($1 == "EVENTS") { columns = NF; for (i = 2; i <= NF; i++) name[i] = $i }; next }
		$1 == "EVENTS" { next }
		NF > 2 {
			frames++
			for (i = 2; i <= NF && i <= columns; i++) { sum[i] += $i; if ($i + 0 > most[i]) most[i] = $i + 0 }
			if (!whole) for (i = 2; i <= columns; i++) if (name[i] == "FrameTime") whole = i
			time = $whole + 0; clock += time
			# Remember the ten longest frames, and what took long in each.
			if (time > 40 && (kept < 10 || time > long[least])) {
				at = kept < 10 ? ++kept : least
				long[at] = time; when[at] = clock / 1000; what[at] = ""
				for (n = 1; n <= 6; n++) {
					best = 0
					for (i = 2; i <= NF && i <= columns; i++) if (name[i] ~ /^(Exclusive|GPU|PSO)\// && name[i] !~ /Total|Wait/ && $i > 2 && !((frames, i) in told) && (!best || $i + 0 > $best + 0)) best = i
					if (!best) break
					told[frames, best] = 1
					what[at] = what[at] sprintf("  %s %.0f", name[best], $best)
				}
				least = 1; for (n = 2; n <= kept; n++) if (long[n] < long[least]) least = n
			}
		}
		END {
			if (!frames) exit
			printf "0 0 %d frames in %.0f s\n", frames, clock / 1000
			for (i = 2; i <= columns; i++) {
				if (name[i] ~ /^View\/|Pos[XYZ]$|^CsvProfiler\// || most[i] == 0) continue
				kind = name[i] ~ /^(Exclusive|GPU)\// ? 2 : name[i] ~ /\// ? 3 : 1
				printf "%d %012.3f %10.2f %10.2f  %s\n", kind, sum[i] / frames, sum[i] / frames, most[i], name[i]
			}
			for (n = 1; n <= kept; n++) printf "4 %012.3f long frame, %.0f ms, %.0f s in:%s\n", long[n], long[n], when[n], what[n]
		}' "$1" "$1" | sort -k1,1n -k2,2r | awk '
		$1 == "4" { if (last != 4) print "  the longest frames, and what took most of each"; last = 4; sub(/^4 [0-9.]+ /, ""); print "  " $0; next }
		/^[123] / { if (last != $1) { print "   average    largest  " ($1 == 1 ? "in milliseconds or megabytes" : $1 == 2 ? "milliseconds, by kind of work" : "counts and the rest"); shown = 0 } last = $1
			if (++shown <= ($1 == 2 ? 60 : 45)) { sub(/^[123] [0-9.]+ /, ""); print } next }
		{ sub(/^0 0 /, ""); print }'
}

# One file to send back. Keys and exact places are taken out.
write_report() { # where it stopped, and "short" to leave out what takes long to add up
	{
		echo "Earth Zoomies in Unreal, $(date)"
		echo "package $(cat "$home/package.txt" 2>/dev/null), stopped at: $1"
		sw_vers 2>&1; uname -m; sysctl -n machdep.cpu.brand_string hw.memsize 2>&1
		xcodebuild -version 2>&1; xcode-select -p 2>&1; xcrun metal --version 2>&1 | head -2
		echo "Unreal: $engine"
		echo "it may run the homes' script fast: $(codesign -d --entitlements - "$engine/Engine/Binaries/Mac/UnrealEditor.app" 2>&1 | grep -oE 'allow-jit|allow-unsigned-executable-memory' | sort -u | tr '\n' ' ')"
		df -h "$HOME" 2>&1 | tail -1
		for log in "$logs"/build.txt "$logs"/worker.txt "$logs"/make*.txt "$logs"/later.txt "$logs"/game*.txt; do
			[ -f "$log" ] || continue
			name=$(basename "$log" .txt)
			echo; echo "===== $name: what went wrong"
			grep -aE 'error:|Error:|err[0-9]+:|Fatal|Earth Zoomies: (stopped in|not on the disk)|Ensure condition|Assertion failed|[Uu]ndefined symbol|Warning: (Failed|.*[Ss]hader)|Log(Zoomies[A-Za-z]*|Material|Python|Cesium): (Warning|Error)|not made:' "$log" | sed -E 's/^\[[^]]*\]\[[^]]*\]//' | awk '!seen[$0]++' | head -400
			echo; echo "===== $name: the end of it"
			tail -n 1500 "$log"
		done
		echo; echo "===== how smooth it was"
		cat "$logs"/game*.txt 2>/dev/null | grep -aoE '(Smoothness|Freeze|Settings|Compared)[:,] .*' | tail -500
		for flight in "$home"/Saved/Profiling/Flights/flight-*.csv; do
			[ -s "$flight" ] && [ "$2" != short ] || continue
			echo; echo "===== $(basename "$flight" .csv)"; sum_up "$flight"
		done
		find "$HOME/Library/Logs/DiagnosticReports" -name 'UnrealEditor*' -newer "$home/Saved/began.txt" 2>/dev/null | tail -2 | while IFS= read -r crash; do
			echo; echo "===== crash: $crash"; head -c 200000 "$crash"
		done
	} | sed -E -e 's/AIza[0-9A-Za-z_-]+/[key]/g' -e 's/(-?[0-9]+\.[0-9]{2})[0-9]{2,}/\1/g' -e 's#[Tt]ile [0-9]+/[0-9]+#tile#g' > "$home/Saved/report-$$$2.txt" \
		&& mv -f "$home/Saved/report-$$$2.txt" "$report"
}
failed() { write_report "$1"; open -R "$report" 2>/dev/null; stop "$2" "Please send me this file, it says what happened:" "" "   $report"; }

# A long step: shows that it is alive, and keeps everything it says in a log.
long() { # name, what to look for in the log to show progress, command...
	local log=$logs/$1.txt show=$2 start line pid; shift 2
	start=$(date +%s)
	"$@" > "$log" 2>&1 < /dev/null & pid=$!
	trap 'kill $pid 2>/dev/null; echo; exit 130' INT
	while [ -n "$window" ] && kill -0 $pid 2>/dev/null; do
		line=$(tail -c 4000 "$log" 2>/dev/null | grep -aoE "$show" | tail -1 | cut -c1-60)
		printf '\r   %3d min  %-60s' $(( ($(date +%s) - start) / 60 )) "$line"
		sleep 2
	done
	say
	wait $pid
}

[ "$(uname)" = Darwin ] || stop "this is for a Mac."
mine=$(number < "$from/package.txt")

# ---- A newer download? Only the app asks, and it installs nothing without a yes.
if [ "$1" = --app ]; then
	best=${mine:-0} new=
	for one in "$HOME"/Downloads/Earth-Zoomies-Unreal*; do
		case $one in
			*.zip) found=$(unzip -p "$one" '*/package.txt' 2>/dev/null | number) ;;
			*) found=$(number 2>/dev/null < "$one/package.txt") ;;
		esac
		if [ "${found:-0}" -gt "$best" ]; then best=$found new=$one; fi
	done
	if [ -n "$new" ] && [ "$(ask "There is a newer Earth Zoomies in Downloads, number $best. You have number $mine. Install it?" "Not now" "Install")" = Install ]; then
		case $new in
			*.zip) rm -rf "$home/Saved/new"; mkdir -p "$home/Saved/new"
				unzip -q "$new" -d "$home/Saved/new" || stop "The download can't be opened. Please download it again."
				new=$(dirname "$(ls "$home"/Saved/new/*/start.sh)") ;;
		esac
		in_terminal "$new/start.sh"
	fi
fi

# ---- Unreal 5.9
engine=
right() { [ -x "$1/Engine/Build/BatchFiles/Mac/Build.sh" ] && tr -d ' \t' < "$1/Engine/Build/Build.version" | grep -q '"MinorVersion":9,'; }
while IFS= read -r place; do
	if [ -n "$place" ] && right "$place"; then engine=$place; break; fi
done <<EOF
$UNREAL
/Users/Shared/Epic Games/UE_5.9
$(cat "$HOME/Library/Application Support/Epic/UnrealEngineLauncher/LauncherInstalled.dat" "$HOME/Library/Application Support/com.epicgames.eglv2/installations.jsonl" 2>/dev/null | tr ',' '\n' | sed -nE 's/.*"(InstallLocation|dir)"[[:space:]]*:[[:space:]]*"([^"]*)".*/\2/p')
$(ps -axo command 2>/dev/null | sed -nE 's#^(/.*)/Engine/Binaries/Mac/UnrealEditor\.app/.*#\1#p')
$(mdfind "kMDItemCFBundleIdentifier == 'com.epicgames.UnrealEditor'" 2>/dev/null | sed -nE 's#^(/.*)/Engine/Binaries/Mac/UnrealEditor\.app$#\1#p')
EOF
[ -n "$engine" ] || stop "I can't find Unreal Engine 5.9 on this Mac." \
	"Open the Epic Games Launcher, then Unreal Engine, then Library. If 5.9 is there, press the small arrow" \
	"beside Launch and choose Show in Finder, and tell me the folder it opens."
editor=$engine/Engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor

if [ "$1" = --report ]; then
	write_report "still flying"
	open -R "$report"
	exit
fi

running() { ps -axo command 2>/dev/null | grep -v grep | grep -q "MacOS/UnrealEditor.*EarthZoomies.uproject"; }
! running || stop "Earth Zoomies is open in Unreal already." "Quit it, then try again."

# What was built from which package and with which Unreal, and what the setup scripts were made from.
built_from() { cat "$home/package.txt" "$engine/Engine/Build/Build.version" | cksum; }
made_from() { (cd "$home/Plugins" && cat Zoomies*/Content/Python/*_setup.py; find Zoomies*/Art ZoomiesShowcase/Content/Place -type f ! -name layout.bin -exec wc -c {} + 2>/dev/null | sort) | cksum; }
built() { [ "$(built_from)" = "$(cat "$home/Saved/built.txt" 2>/dev/null)" ]; }
made() { [ "$(made_from)" = "$(cat "$home/Saved/made.txt" 2>/dev/null)" ]; }
# The finely built land comes in square kilometers, and each takes this Mac some minutes. The first ones are made before he flies,
# the others after it. This file says how many are left.
later=$home/Saved/later.txt
make_all() { # name of the log, more words for Unreal
	local log=$1 left; shift
	long $log 'Earth Zoomies: .*' "$editor" "$project" -run=pythonscript "-script=$home/Plugins/ZoomiesCore/Content/Python/zoomies_make_all.py" \
		-unattended "$@" -nosplash -skipminspeccheck -stdout -FullStdOutLogOutput
	left=$(sed -n 's/.*Earth Zoomies: land left to make: //p' "$logs/$log.txt" | tail -1 | tr -d '\r')
	# Without the last line Unreal stopped on the way, and what was left still is.
	if [ -n "$left" ]; then echo "$left" > "$later"; elif grep -q 'Earth Zoomies: not made: ' "$logs/$log.txt"; then rm -f "$later"; fi
}

# Wonders are downloads of their own. This says one line for each that it adds. They wait for a first flight that works.
wonders=
add_wonders() { [ -z "$wonders" ] || [ ! -d "$home/Plugins/ZoomiesWonders" ] || bash "$home/Plugins/ZoomiesWonders/add_packs.sh" "$HOME/Downloads" "$home/Plugins/ZoomiesWonders/Art"; }

if [ -z "$window" ]; then
	add_wonders
	built && made && [ ! -s "$later" ] || in_terminal "$home/start.sh"
	osascript -e 'display notification "Opening. This can take a minute." with title "Earth Zoomies"' 2>/dev/null
else

# ---- Xcode
case $(xcode-select -p 2>/dev/null) in
	*.app/*) ;;
	*) app=$(ls -d /Applications/Xcode*.app 2>/dev/null | head -1)
		[ -n "$app" ] || stop "Xcode is not in Applications." "Install it from the App Store, open it once, then run this again."
		stop "this Mac isn't set to use Xcode yet." "Paste this line, press Return, type your Mac's password, then run me again:" "" "   sudo xcode-select -s \"$app\"" ;;
esac
xcrun clang --version >/dev/null 2>&1 || stop "Xcode isn't ready." "Open Xcode once, agree to its terms and let it finish installing, then run this again." "What it said: $(xcrun clang --version 2>&1 | head -3)"
xcode=$(xcodebuild -version 2>/dev/null | sed -n 's/^Xcode //p')
case $xcode in 26.4*) stop "Unreal 5.9 can't build with Xcode 26.4." "Update Xcode in the App Store, then run this again." ;; esac
xcrun metal --version >/dev/null 2>&1 || stop "Xcode's Metal Toolchain is missing. This is the 'missing the metal shaders' message." \
	"Open Xcode, then Settings, then Components, and press Get beside Metal Toolchain. Then run this again."

# ---- The project
if [ -d "$home" ] && [ ! -f "$home/package.txt" ]; then
	stop "there is a folder $home that isn't mine." "Move it or rename it, then run this again."
fi
if [ "$from" != "$home" ]; then
	have=$(number 2>/dev/null < "$home/package.txt")
	[ "${mine:-0}" -ge "${have:-0}" ] || stop "this is an older download, number $mine. You have number $have already." "Run the newest one, or double-click Earth Zoomies Unreal."
	free=$(( $(df -Pk "$HOME" | awk 'NR==2 { print $4 }') / 1048576 ))
	needed=$(( $([ -d "$home/Binaries" ] && echo 5 || echo 15) + 2 * $(ls -d "$from"/Plugins/ZoomiesShowcase/Content/Place/p_* 2>/dev/null | wc -l) ))
	[ "$free" -ge $needed ] || stop "there are only $free GB free. This needs about $needed GB."
	say "Copying the game to $home"
	mkdir -p "$home" && cp "$from/package.txt" "$home/" || stop "I couldn't write to $home."
	# Code that is gone in a newer package has to go here too. Everything made on this Mac stays, so only what changed is built again.
	rm -rf "$home/Source"
	# Unreal builds every plugin it finds here. One that this package doesn't have goes aside, with the wonders that were added to it.
	aside=$home/Saved/unused
	for plugin in "$home"/Plugins/Zoomies*; do
		[ -d "$plugin" ] && [ ! -d "$from/Plugins/$(basename "$plugin")" ] || continue
		rm -rf "$aside/$(basename "$plugin")"; mkdir -p "$aside"; mv "$plugin" "$aside/"
	done
	for plugin in "$from"/Plugins/*; do
		plugin=$(basename "$plugin")
		[ -d "$home/Plugins/$plugin" ] || [ ! -d "$aside/$plugin" ] || mv "$aside/$plugin" "$home/Plugins/"
		rm -rf "$home/Plugins/$plugin/Source" "$home/Plugins/$plugin/Content/Place"
	done
	cp -Rp "$from/." "$home/" || stop "the copy didn't work. Is the disk full?"
	case $from in "$home"/Saved/new/*) rm -rf "$home/Saved/new" ;; esac
fi
# The land comes packed, and grows from 0.2 to 3.7 GB (pack_land.py). If this stops halfway, the next start does it again.
land=$home/Plugins/ZoomiesShowcase/Content/Place
if [ -f "$land/land.tar.xz" ]; then
	say "Unpacking the land"
	/usr/bin/tar -xf "$land/land.tar.xz" -C "$land" || stop "the land couldn't be unpacked. Is the disk full? If not, please download this again."
	rm -f "$land/land.tar.xz"
fi
add_wonders
mkdir -p "$logs"
rm -f "$logs"/build.txt "$logs"/worker.txt "$logs"/make*.txt
date > "$home/Saved/began.txt"
caffeinate -i -w $$ 2>/dev/null &

# ---- Build
say "1 of 3  Building the game with Unreal 5.9 and Xcode $xcode." "        The first time takes about 10 minutes. After that it builds only what changed."
long build '\[[0-9]+/[0-9]+\] .*' "$engine/Engine/Build/BatchFiles/Mac/Build.sh" EarthZoomiesEditor Mac Development "-Project=$project" -WaitMutex -NoHotReload \
	&& grep -qaE 'Result: Succeeded|Target is up to date' "$logs/build.txt" \
	|| failed "building" "the build failed."
built_from > "$home/Saved/built.txt"
# The homes are made by a small program beside the game, because Unreal's editor may not run their script at full speed.
# Without it the game makes them itself, slowly.
worker=$home/Plugins/ZoomiesWorld/Worker/build.sh
[ ! -f "$worker" ] || long worker '.*' bash "$worker" "$home/Plugins/ZoomiesWorld/Binaries/Mac/ZoomiesPlaceWorker" \
	|| say "        The program that makes the homes couldn't be built. The game makes them itself, which takes longer."

# ---- An app to double-click from now on. Made here on this Mac, so macOS has nothing to ask.
app="/Applications/Earth Zoomies Unreal.app"
[ -w /Applications ] || app="$HOME/Applications/Earth Zoomies Unreal.app"
if [ ! -d "$app" ]; then
	mkdir -p "$(dirname "$app")"
	osacompile -o "$app" -e 'do shell script "/bin/bash \"$HOME/EarthZoomiesUnreal/start.sh\" --app > /dev/null 2>&1 &"' 2>/dev/null \
		&& cp "$home/icon.icns" "$app/Contents/Resources/applet.icns" \
		&& { plutil -remove CFBundleIconName "$app/Contents/Info.plist"; rm -f "$app/Contents/Resources/Assets.car"; codesign --force --sign - "$app"; } >/dev/null 2>&1
	[ ! -d "$app" ] || touch "$app"
fi

# ---- Materials, the flyer, music. When Unreal stops in one of them, the others are still made.
if ! made || [ -s "$home/Saved/missing.txt" ]; then
	say "2 of 3  Making the flyer, the materials, the music and the test area. This happens once and can take 10 to 25 minutes." "        Your Mac works hard meanwhile. Leave it plugged in and this window open."
	# Unreal needs the graphics chip to compile a material. If that is what it can't do, the game compiles them itself later.
	skip= try=1 draw=-AllowCommandletRendering
	while :; do
		ZOOMIES_SKIP=$skip ZOOMIES_MINUTES=12 make_all make$try $draw
		missing=$(sed -n 's/.*Earth Zoomies: not made: //p' "$logs/make$try.txt" | tail -1 | tr -d '\r')
		[ -z "$missing" ] || break
		last=$(sed -nE 's/.*Earth Zoomies: running ([A-Za-z_]+), .*/\1/p' "$logs/make$try.txt" | tail -1)
		missing="$skip $last"
		if [ -n "$draw" ]; then
			say "        Unreal stopped. Trying again without the graphics chip."
			draw= try=$((try + 1)); continue
		fi
		[ -n "$last" ] && [ $try -lt 6 ] || { missing="$missing (Unreal stopped)"; break; }
		say "        Unreal stopped while making $last. Going on without it."
		skip="$skip $last" try=$((try + 1))
	done
	made_from > "$home/Saved/made.txt"
	if [ "$missing" = nothing ]; then rm -f "$home/Saved/missing.txt"
	else
		echo "$missing" > "$home/Saved/missing.txt"
		say "        Some parts couldn't be made: $missing" "        The game opens without them, and the file for me will say why."
	fi
else
	say "2 of 3  The flyer, the materials, the music and the test area are made already."
fi
fi

# ---- Fly
say "3 of 3  Opening the game. The first time, the window can stay black or look plain for several minutes, and it will stutter." \
	"        Leave this window open until you have finished flying."
[ ! -d "$app" ] || say "        Next time, double-click Earth Zoomies Unreal in $(dirname "$app")."
mkdir -p "$logs"
[ -n "$window" ] || date > "$home/Saved/began.txt"
rm -f "$home"/Saved/Profiling/Flights/flight-*.csv
rm -f "$logs"/game*.txt
# The file is there from the first minute, also if someone closes the window or the Mac goes off in the middle of a flight.
( trap '' HUP; while sleep 60; do write_report "still flying" short; done ) > /dev/null 2>&1 & keeper=$!
disown $keeper # or bash writes "Terminated" into the window when it ends
renice 19 -p $keeper > /dev/null 2>&1 # flying comes first
trap 'kill $keeper 2>/dev/null' EXIT
trap 'write_report "the window was closed"; exit 129' HUP
# When the game stops by itself soon after opening, it opens again without the part it stopped in. If nobody can tell
# which that was, without all that it can do without: then there is only the ground, the sky and the way he flies.
part_of() { # a log of the game
	grep -aoE 'Earth Zoomies: stopped in [^ ]*-Zoomies[A-Za-z]+' "$1" | sed 's/.*-Zoomies//' | while read -r name; do
		case $name in
			Break) echo Laser; break ;;
			Sound) echo FlightSound; break ;;
			World) echo Homes; break ;;
			Flyer|Laser|Music|Pace|Terrain|Showcase|Sky) echo $name; break ;;
		esac
	done
}
was_leaving() { # a log of the game: the player had quit already, and only then something broke. Nothing to open again for
	LC_ALL=C awk '/=== Critical error|appError called|Earth Zoomies: stopped in/ { exit } /Engine exit requested/ { quit = 1; exit } END { exit !quit }' "$1"
}
called() { # a part, in words
	case $1 in
		Flyer) echo "the look of the flyer" ;; Laser) echo "the laser" ;; FlightSound) echo "the sound of flying" ;; Music) echo "the music" ;;
		Homes) echo "the homes" ;; Pace) echo "the settings for speed" ;; Terrain) echo "the hills" ;; Showcase) echo "the test area" ;; Sky) echo "the clouds" ;; *) echo "everything but the ground and flying" ;;
	esac
}
[ -n "$wonders" ] && without= || without=-NoWonders
left= try=1
while :; do
	opened=$(date +%s)
	long game$try 'Smoothness: .*' "$editor" "$project" -game -windowed -ResX=1440 -ResY=900 -nosplash -skipminspeccheck -stdout -FullStdOutLogOutput $without
	code=$?
	lasted=$(( $(date +%s) - opened ))
	broke=; ! grep -aqE '=== Critical error|appError called|Earth Zoomies: stopped in' "$logs/game$try.txt" || broke=yes
	case $code in 132|133|134|138|139) broke=yes ;; esac
	if [ -n "$broke" ] && was_leaving "$logs/game$try.txt"; then echo "Earth Zoomies: broke on the way out, code $code" >> "$logs/game$try.txt"; broke= code=0; fi
	if [ -z "$broke" ] && [ $code -eq 0 ] && [ $lasted -ge 20 ]; then break; fi
	part=$(part_of "$logs/game$try.txt")
	case " $without " in *" -No$part "*) part= ;; esac
	echo "Earth Zoomies: closed by itself after $lasted s, code $code, in: ${part:-nobody knows}, left out: ${without:-nothing}" >> "$logs/game$try.txt"
	if [ -z "$broke" ] || [ $try -ge 5 ] || [ $lasted -ge 180 ] || [ "$part$left" = "everything but the ground and flying" ]; then
		kill $keeper 2>/dev/null
		write_report "the game closed by itself, code $code"
		open -R "$report" 2>/dev/null
		stop "The game closed by itself (code $code)." "Please send me this file, it says what happened:" "" "   $report"
	fi
	if [ -n "$part" ]; then without="$without -No$part" left="${left:+$left, }$(called $part)"
	else without="-NoWonders -NoFlyer -NoLaser -NoFlightSound -NoMusic -NoHomes -NoPace -NoShowcase -NoSky" left=$(called all); fi
	try=$((try + 1))
	say "        The game stopped. Opening it again without ${left}." "        If macOS or Unreal shows a window about the crash, you can close it."
	[ -n "$window" ] || osascript -e "display notification \"Opening again without ${left}.\" with title \"Earth Zoomies\"" 2>/dev/null
done
kill $keeper 2>/dev/null
write_report "the end, code $code${left:+, left out: $left}"
[ -z "$left" ] || say "This flight was without $left, because the game stopped in it."
say "Done flying. Please send me a screenshot and this file, which holds the frame rate:" "" "   $report"

# ---- The rest of the land, when nobody is waiting for it
if [ -n "$window" ] && [ -s "$later" ]; then
	count=$(cat "$later")
	say "One more thing, and you don't have to wait for it: your Mac now makes $count more square kilometers around the test area for your next flight." \
		"You can close this window at any time. What is left goes on after the next flight."
	trap 'kill $pid 2>/dev/null; exit 129' HUP
	make_all later -AllowCommandletRendering
	[ -s "$later" ] && say "That didn't finish. It goes on after the next flight." || say "All of it is made."
fi
