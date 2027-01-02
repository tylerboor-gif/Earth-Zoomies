#!/bin/bash
# Earth Zoomies in Unreal: checks this Mac, builds the game and opens it.
#   bash ~/Downloads/Earth-Zoomies-Unreal-<number>/start.sh
# It also makes an app, "Earth Zoomies Unreal" (app.applescript). From then on, double-click that: it asks this file with
# --newer, --install, --ready and --close, shows what it answers in front of everything else, and opens the game with --fly.
# Apps from before number 9 run it with --app, which does all of that by itself, without a Terminal window.
# The game itself runs it with --report, which writes send-this.txt while he flies and shows it in Finder.
# It writes only that app and the folder below. It has to work in the bash that comes with a Mac, version 3.2.

from=$(cd "$(dirname "$0")" && pwd -P)
home=$HOME/EarthZoomiesUnreal    # out of Downloads, which macOS guards, and iCloud doesn't copy it
project=$home/EarthZoomies.uproject
logs=$home/Saved/Logs
report=$home/send-this.txt
flag=$1
window=yes silent=; case $1 in --app|--fly|--report) window= ;; --newer|--install|--ready|--close) window= silent=yes ;; esac

note() { [ ! -d "$home/Saved" ] || { mkdir -p "$logs" && echo "$(date '+%m-%d %H:%M:%S') ${flag:-window} $1" >> "$logs/app.txt"; } 2>/dev/null; }
say() { [ -z "$window" ] || { echo; printf '%s\n' "$@"; }; }
ask() { # text, buttons... The last one is the answer to Return. Prints the one that was pressed.
	osascript -e 'on run argv' -e 'set choices to rest of argv' -e 'try' -e 'tell me to activate' -e 'end try' \
		-e 'return button returned of (display dialog (item 1 of argv) buttons choices default button (count of choices) with title "Earth Zoomies")' \
		-e 'end run' "$@" 2>/dev/null
}
stop() {
	note "stopped: $1"
	if [ -n "$window" ]; then say "STOPPED: $1"; shift; [ $# -eq 0 ] || printf '%s\n' "$@"
	elif [ -n "$silent" ]; then printf '%s\n' "$@" >&2 # the app shows it
	else ask "$(printf '%s\n' "$@")" OK >/dev/null; fi
	exit 1
}
in_terminal() { # opens a Terminal window that runs a start.sh
	mkdir -p "$home/Saved"
	printf '#!/bin/bash\nclear\nbash "%s"\n' "$1" > "$home/Saved/Earth Zoomies.command"
	chmod +x "$home/Saved/Earth Zoomies.command"
	note "a Terminal window for $1"
	open -a Terminal "$home/Saved/Earth Zoomies.command" || stop "Terminal doesn't open."
	exit
}
number() { sed -nE 's/^first flight ([0-9]+).*/\1/p' | head -1; }

# One start works in that folder at a time, until it opens the game. A second one would copy over the code that the first one
# is building and throw away its log. On 2027-01-01 that made a build that was fine look like a failed one.
turn=$home/Saved/starting.txt
other_start() {
	local pid; pid=$(cat "$turn" 2>/dev/null)
	[ -n "$pid" ] && [ "$pid" != $$ ] && ps -p "$pid" -o command= 2>/dev/null | grep -q 'start\.sh'
}
still_building() { ps -ax -o command= 2>/dev/null | grep -v grep | grep -q 'UnrealBuildTool\.dll.*EarthZoomies\.uproject'; }
only_one() {
	! other_start || stop "Earth Zoomies is being prepared in another Terminal window already." "Let that one finish. It opens the game by itself." "If it has stopped moving, close that window, then try again."
	! still_building || stop "Unreal is still building Earth Zoomies for an earlier start." "Give it some minutes, then try again. If that doesn't help, restart your Mac."
}
take_turn() {
	local i
	for i in 1 2; do
		if (set -C; echo $$ > "$turn") 2>/dev/null; then trap end_turn EXIT; return; fi
		only_one
		rm -f "$turn" # left by one that was closed
	done
}
end_turn() { [ "$(cat "$turn" 2>/dev/null)" != $$ ] || rm -f "$turn"; }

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
		echo; echo "===== how long the installs took"; cat "$logs/times.txt" 2>/dev/null
		for log in "$logs"/app.txt "$logs"/build*.txt "$logs"/worker.txt "$logs"/make*.txt "$logs"/later.txt "$logs"/game*.txt; do
			[ -f "$log" ] || continue
			name=$(basename "$log" .txt)
			echo; echo "===== $name: what went wrong"
			grep -aE 'error:|Error:|err[0-9]+:|Fatal|Earth Zoomies: (stopped in|not on the disk)|Ensure condition|Assertion failed|[Uu]ndefined symbol|Warning: (Failed|.*[Ss]hader)|Log(Zoomies[A-Za-z]*|Material|Python|Cesium): (Warning|Error)|not made:' "$log" | sed -E 's/^\[[^]]*\]\[[^]]*\]//' | awk '!seen[$0]++' | head -400
			echo; echo "===== $name: the end of it"
			tail -n 1500 "$log"
		done
		# Unreal's build program keeps a longer log of its own, one for each copy that runs at the same time.
		[ "$1" != building ] || find "$HOME/Library/Application Support/Epic/UnrealBuildTool" -name 'Log*.txt' ! -name '*backup*' -newer "$home/Saved/began.txt" 2>/dev/null | while IFS= read -r log; do
			echo; echo "===== $log: what went wrong"
			grep -aE 'error|Error|Exception|Failed|Result:' "$log" | awk '!seen[$0]++' | head -200
			echo; echo "===== $log: the end of it"
			tail -n 400 "$log"
		done
		echo; echo "===== how smooth it was"
		cat "$logs"/game*.txt 2>/dev/null | grep -aoE '(Smoothness|Freeze|Settings|Compared)[:,] .*' | tail -500
		for flight in "$home"/Saved/Profiling/Flights/flight-*.csv; do
			[ -s "$flight" ] && [ "$2" != short ] || continue
			echo; echo "===== $(basename "$flight" .csv)"; sum_up "$flight"
		done
		find "$HOME/Library/Logs/DiagnosticReports" \( -name 'UnrealEditor*' -o -name 'dotnet*' \) -newer "$home/Saved/began.txt" 2>/dev/null | tail -2 | while IFS= read -r crash; do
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
	took=$(basename "$log" .txt)
	trap 'kill $pid 2>/dev/null; echo; exit 130' INT
	while [ -n "$window" ] && kill -0 $pid 2>/dev/null; do
		line=$(tail -c 4000 "$log" 2>/dev/null | grep -aoE "$show" | tail -1 | cut -c1-60)
		printf '\r   %3d min  %-60s' $(( ($(date +%s) - start) / 60 )) "$line"
		sleep 2
	done
	say
	wait $pid; result=$?
	clock "$took" $start
	return $result
}
clock() { echo "$1: $(( $(date +%s) - $2 )) s" >> "$logs/times.txt"; } # a step and when it began. What it took goes into the report

[ "$(uname)" = Darwin ] || stop "this is for a Mac."
mine=$(number < "$from/package.txt")
case $flag in --report|--close|--fly) ;; *) only_one ;; esac

# ---- A newer download? Only the app asks, and it installs nothing without a yes.
find_newer() { # sets best, its number, and new, where it is
	local one found
	best=${mine:-0} new=
	for one in "$HOME"/Downloads/Earth-Zoomies-Unreal*; do
		case $one in
			*.zip) found=$(unzip -p "$one" '*/package.txt' 2>/dev/null | number) ;;
			*) found=$(number 2>/dev/null < "$one/package.txt") ;;
		esac
		if [ "${found:-0}" -gt "$best" ]; then best=$found new=$one; fi
	done
	shut=; ls "$HOME/Downloads" >/dev/null 2>&1 || shut=yes
	note "number ${mine:-unknown}, in Downloads: ${new:-nothing newer}${shut:+, macOS keeps it shut}"
	question="There is a newer Earth Zoomies in Downloads, number $best. You have number $mine. Install it?"
}
install() { # a zip or a folder
	local new=$1
	case $new in
		*.zip) rm -rf "$home/Saved/new"; mkdir -p "$home/Saved/new"
			unzip -q "$new" -d "$home/Saved/new" || stop "The download can't be opened. Please download it again."
			new=$(dirname "$(ls "$home"/Saved/new/*/start.sh)") ;;
	esac
	in_terminal "$new/start.sh"
}
case $1 in
	--newer) find_newer
		if [ -n "$new" ]; then printf '%s\n' "$question" "$new"
		elif [ -n "$shut" ] && [ ! -f "$home/Saved/told.txt" ]; then # once is enough, he can fly without it
			echo "macOS doesn't let this app look into Downloads, so it can't find newer versions. You can allow it in System Settings, Privacy & Security, Files and Folders."
			date > "$home/Saved/told.txt"
		fi
		exit ;;
	--install) install "$2" ;;
	--app) find_newer; [ -z "$new" ] || [ "$(ask "$question" "Not now" "Install")" != Install ] || install "$new" ;;
esac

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

# Unreal can hang on its way out, without a window that anybody could close.
running() { ps -ax -o pid= -o command= 2>/dev/null | grep -v grep | grep "MacOS/UnrealEditor.*EarthZoomies.uproject" | awk '{ print $1 }'; }
close_it() {
	local pids i; pids=$(running)
	note "closes $pids"
	kill $pids 2>/dev/null
	for i in 1 2 3 4 5 6; do [ -n "$(running)" ] || return 0; sleep 1; done
	kill -9 $(running) 2>/dev/null; sleep 1
	[ -z "$(running)" ] || stop "Earth Zoomies can't be closed." "Restart your Mac, then try again."
}
open_already="Earth Zoomies is open already, or an earlier flight hangs without a window."
if [ "$1" = --close ]; then close_it; exit; fi
# After a flight a window may still be making the rest of the land and the wonders. Whoever wants to fly comes first: that goes on afterwards.
if ps -ax -o command= 2>/dev/null | grep -v grep | grep "MacOS/UnrealEditor.*EarthZoomies.uproject" | grep -q -e '-run=pythonscript'; then close_it; fi
if [ -n "$(running)" ]; then
	if [ "$1" = --ready ]; then note running; echo running; exit
	elif [ -n "$window" ]; then
		say "$open_already" "Press Return to close it and go on. Or close this window to keep it."
		read -r _ < /dev/tty 2>/dev/null || stop "Earth Zoomies is open in Unreal already." "Quit it, then try again."
		close_it
	elif [ "$(ask "$open_already Close it and open a new one?" "Leave it" "Close it")" = "Close it" ]; then close_it
	else exit; fi
fi

# What was built from which package and with which Unreal, and what the setup scripts were made from.
built_from() { cat "$home/package.txt" "$engine/Engine/Build/Build.version" | cksum; }
made_from() { (cd "$home/Plugins" && cat Zoomies*/Content/Python/*_setup.py; find Zoomies*/Art ZoomiesShowcase/Content/Place -type f ! -name layout.bin -exec wc -c {} + 2>/dev/null | sort) | cksum; }
built() { [ "$(built_from)" = "$(cat "$home/Saved/built.txt" 2>/dev/null)" ]; }
made() { [ "$(made_from)" = "$(cat "$home/Saved/made.txt" 2>/dev/null)" ]; }
# The finely built land comes in square kilometers, and each of them takes this Mac some minutes, as each wonder does. The first ones
# are made before he flies, the others after it. This file says in words what is left.
later=$home/Saved/later.txt
make_all() { # name of the log, more words for Unreal
	local log=$1; shift
	long $log 'Earth Zoomies: .*' "$editor" "$project" -run=pythonscript "-script=$home/Plugins/ZoomiesCore/Content/Python/zoomies_make_all.py" \
		-unattended "$@" -nosplash -skipminspeccheck -stdout -FullStdOutLogOutput
	tr -d '\r' < "$logs/$log.txt" | sed -nE -e 's/.*Earth Zoomies: land left to make: ([0-9]+)$/\1 more square kilometers around the test area/p' \
		-e 's/.*Earth Zoomies: wonders left to make: ([0-9]+)$/\1 more wonders/p' > "$later.new"
	# Without the last line Unreal stopped on the way, and what was left still is.
	if [ -s "$later.new" ]; then mv -f "$later.new" "$later"; elif grep -q 'Earth Zoomies: not made: ' "$logs/$log.txt"; then rm -f "$later"; fi
	rm -f "$later.new"
}

# Wonders are downloads of their own. This says one line for each that it adds.
wonders=yes
add_wonders() { [ -z "$wonders" ] || [ ! -d "$home/Plugins/ZoomiesWonders" ] || bash "$home/Plugins/ZoomiesWonders/add_packs.sh" "$HOME/Downloads" "$home/Plugins/ZoomiesWonders/Art"; }

if [ -z "$window" ]; then
	add_wonders
	built && made && [ ! -s "$later" ] || in_terminal "$home/start.sh"
	if [ "$1" = --ready ]; then echo yes; exit; fi
	note "opens the game"
	[ "$1" = --fly ] || osascript -e 'display notification "Opening. This can take a minute." with title "Earth Zoomies"' 2>/dev/null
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
land=$home/Plugins/ZoomiesShowcase/Content/Place
unpack() { # The land comes packed, and grows from 0.2 to 3.7 GB (pack_land.py). If this stops halfway, the next start does it again.
	[ -f "$land/land.tar.xz" ] || return 0
	say "Unpacking the land"
	/usr/bin/tar -xf "$land/land.tar.xz" -C "$land" || stop "the land couldn't be unpacked. Is the disk full? If not, please download this again."
	rm -f "$land/land.tar.xz"
}
# An update (make_update.py) holds only what is new, and the sizes and names of all files. This lists what neither it nor this Mac has.
sizes() { (cd "$1" && find . -type f -exec wc -c {} + 2>/dev/null | sed -nE 's#^ *([0-9]+) \./#\1 #p' | LC_ALL=C sort); }
missing() { { sizes "$from"; [ ! -d "$home/Plugins" ] || sizes "$home"; } | LC_ALL=C sort -u | LC_ALL=C comm -13 - "$work/files.txt"; }
began=$(date +%s)
if [ "$from" != "$home" ]; then
	have=$(number 2>/dev/null < "$home/package.txt")
	[ "${mine:-0}" -ge "${have:-0}" ] || stop "this is an older download, number $mine. You have number $have already." "Run the newest one, or double-click Earth Zoomies Unreal."
	base= work=
	if [ -f "$from/files.txt" ]; then
		base=$(sed -n '1s/^update to //p' "$from/files.txt")
		work=$(mktemp -d) && sed 1d "$from/files.txt" | LC_ALL=C sort > "$work/files.txt" || stop "I couldn't read the download."
		[ -n "$(missing | head -1)" ] || base=
		if [ -n "$base" ]; then # this Mac doesn't have all of the older number that the update builds on, but perhaps its download
			old=$(ls -d "$HOME/Downloads/Earth-Zoomies-Unreal-$base"*/start.sh 2>/dev/null | head -1); old=${old%/start.sh}
			zip=$(ls "$HOME/Downloads/Earth-Zoomies-Unreal-$base"*.zip 2>/dev/null | head -1)
			[ -n "$old$zip" ] || stop "this is an update to number $base, and number $base isn't complete on this Mac." "Please download number $base too, leave it in Downloads, then run this again."
		fi
	fi
	free=$(( $(df -Pk "$HOME" | awk 'NR==2 { print $4 }') / 1048576 ))
	needed=$(( $([ -d "$home/Binaries" ] && echo 5 || echo 15) + 2 * $(ls -d "$from"/Plugins/ZoomiesShowcase/Content/Place/p_* 2>/dev/null | wc -l) ))
	[ -z "$base" ] || needed=33
	[ "$free" -ge $needed ] || stop "there are only $free GB free. This needs about $needed GB."
	mkdir -p "$home/Saved" && { [ -f "$home/package.txt" ] || cp "$from/package.txt" "$home/"; } || stop "I couldn't write to $home."
	take_turn
	# Code that is gone in a newer package has to go here too. Everything made on this Mac stays, so only what changed is built again.
	clear_code() { # the package that comes
		rm -rf "$home/Source"
		# Unreal builds every plugin it finds here. One that this package doesn't have goes aside, with the wonders that were added to it.
		aside=$home/Saved/unused
		for plugin in "$home"/Plugins/Zoomies*; do
			[ -d "$plugin" ] && [ ! -d "$1/Plugins/$(basename "$plugin")" ] || continue
			rm -rf "$aside/$(basename "$plugin")"; mkdir -p "$aside"; mv "$plugin" "$aside/"
		done
		for plugin in "$1"/Plugins/*; do
			plugin=$(basename "$plugin")
			[ -d "$home/Plugins/$plugin" ] || [ ! -d "$aside/$plugin" ] || mv "$aside/$plugin" "$home/Plugins/"
			rm -rf "$home/Plugins/$plugin/Source" "$home/Plugins/$plugin/Content/Place"
		done
	}
	if [ -n "$base" ]; then
		say "Copying number $base to $home, which this update builds on"
		[ -n "$old" ] || { unzip -q "$zip" -d "$work/old" && old=$(dirname "$(ls "$work"/old/*/start.sh)"); } || stop "$(basename "$zip") can't be opened. Please download number $base again."
		clear_code "$old"
		cp -Rp "$old/." "$home/" || stop "the copy didn't work. Is the disk full?"
		unpack
		[ -z "$(missing | head -1)" ] || stop "number $base isn't complete." "Please download it again, leave it in Downloads, then run this again."
	fi
	say "Copying the game to $home"
	cp "$from/package.txt" "$home/" || stop "I couldn't write to $home."
	if [ -n "$work" ]; then # away with the files that this number doesn't have any more
		(cd "$home" && find Source Plugins/*/Source Plugins/*/Content/Python Plugins/*/Content/Place -type f ! -name '*.pyc' 2>/dev/null) | LC_ALL=C sort > "$work/here.txt"
		cut -d ' ' -f 2- "$work/files.txt" | LC_ALL=C sort | LC_ALL=C comm -23 "$work/here.txt" - | while IFS= read -r gone; do rm -f "$home/$gone"; done
	else clear_code "$from"
	fi
	cp -Rp "$from/." "$home/" || stop "the copy didn't work. Is the disk full?"
	[ -z "$work" ] || rm -rf "$work"
	case $from in "$home"/Saved/new/*) rm -rf "$home/Saved/new" ;; esac
else take_turn
fi
unpack
add_wonders
mkdir -p "$logs"
rm -f "$logs"/build*.txt "$logs"/worker.txt "$logs"/make*.txt
{ tail -n 200 "$logs/times.txt" 2>/dev/null; echo; echo "number $(number < "$home/package.txt"), $(date)"; } > "$logs/times.new"; mv -f "$logs/times.new" "$logs/times.txt"
clock "copying and unpacking" $began
date > "$home/Saved/began.txt"
caffeinate -i -w $$ 2>/dev/null &

# ---- Build
say "1 of 3  Building the game with Unreal 5.9 and Xcode $xcode." "        The first time takes about 10 minutes. After that it builds only what changed."
build() { # more words for Unreal's build program
	long build '\[[0-9]+/[0-9]+\] .*' "$engine/Engine/Build/BatchFiles/Mac/Build.sh" EarthZoomiesEditor Mac Development "-Project=$project" -WaitMutex -NoHotReload "$@"
	code=$?
	echo "Earth Zoomies: the build program ended with code $code" >> "$logs/build.txt"
	[ $code -eq 0 ] && grep -qaE 'Result: Succeeded|Target is up to date' "$logs/build.txt"
}
# It always says how it ended. When it doesn't, something stopped it, such as a lack of memory, and what it has built so far stays.
build || { ! grep -qa '^Result: ' "$logs/build.txt" \
	&& say "        The build stopped without saying why. Trying once more, with less at the same time." \
	&& mv "$logs/build.txt" "$logs/build-first.txt" && build -MaxParallelActions=4; } \
	|| failed "building" "the build failed (code $code)."
built_from > "$home/Saved/built.txt"
# The homes are made by a small program beside the game, because Unreal's editor may not run their script at full speed.
# Without it the game makes them itself, slowly.
worker=$home/Plugins/ZoomiesWorld/Worker/build.sh
[ ! -f "$worker" ] || long worker '.*' bash "$worker" "$home/Plugins/ZoomiesWorld/Binaries/Mac/ZoomiesPlaceWorker" \
	|| say "        The program that makes the homes couldn't be built. The game makes them itself, which takes longer."

# ---- An app to double-click from now on. Made here on this Mac, so macOS has nothing to ask.
app="/Applications/Earth Zoomies Unreal.app"
[ -w /Applications ] || app="$HOME/Applications/Earth Zoomies Unreal.app"
# It is made anew when its script has changed. The old one stays until the new one is whole.
draw_app() { # its script; makes $home/Saved/app/Earth Zoomies Unreal.app
	local fresh="$home/Saved/app/Earth Zoomies Unreal.app"
	rm -rf "$home/Saved/app"; mkdir -p "$home/Saved/app"
	osacompile -o "$fresh" "$@" >> "$logs/app.txt" 2>&1 && [ -d "$fresh/Contents" ] || return 1
	cp "$home/icon.icns" "$fresh/Contents/Resources/applet.icns"
	plutil -remove CFBundleIconName "$fresh/Contents/Info.plist" >/dev/null 2>&1
	rm -f "$fresh/Contents/Resources/Assets.car"
	app_from > "$fresh/Contents/Resources/made-from.txt"
	codesign --force --sign - "$fresh" >/dev/null 2>&1
	mkdir -p "$(dirname "$app")"
	# macOS may not let Terminal change an app. Then the old one stays as it is.
	[ ! -d "$app" ] || mv "$app" "$home/Saved/app/old.app" || { note "the old app can't be replaced"; return 0; }
	mv "$fresh" "$app" && touch "$app"
	rm -rf "$home/Saved/app"
}
app_from() { cat "$home/app.applescript" "$home/icon.icns" | cksum; }
if [ ! -d "$app" ] || [ "$(app_from)" != "$(cat "$app/Contents/Resources/made-from.txt" 2>/dev/null)" ]; then
	draw_app "$home/app.applescript" || { note "the app's script can't be used"; [ -d "$app" ] || draw_app -e 'do shell script "/bin/bash \"$HOME/EarthZoomiesUnreal/start.sh\" --app > /dev/null 2>&1 &"'; }
fi

# ---- Materials, the flyer, music. When Unreal stops in one of them, the others are still made.
if ! made || [ -s "$home/Saved/missing.txt" ]; then
	say "2 of 3  Making what is new of the flyer, the materials, the music, the wonders and the test area. The first time can take 10 to 25 minutes, later a few." "        Your Mac works hard meanwhile. Leave it plugged in and this window open."
	# Unreal needs the graphics chip to compile a material. If that is what it can't do, the game compiles them itself later.
	skip= try=1 draw=-AllowCommandletRendering
	while :; do
		ZOOMIES_SKIP=$skip ZOOMIES_MINUTES=0 make_all make$try $draw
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
	say "2 of 3  The flyer, the materials, the music, the wonders and the test area are made already."
fi
fi

# ---- Fly
end_turn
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
			Flyer|Laser|Music|Pace|Terrain|Showcase|Sky|Quest|Wonders) echo $name; break ;;
		esac
	done
}
was_leaving() { # a log of the game: the player had quit already, and only then something broke. Nothing to open again for
	LC_ALL=C awk '/=== Critical error|appError called|Earth Zoomies: stopped in/ { exit } /Engine exit requested/ { quit = 1; exit } END { exit !quit }' "$1"
}
called() { # a part, in words
	case $1 in
		Flyer) echo "the look of the flyer" ;; Laser) echo "the laser" ;; FlightSound) echo "the sound of flying" ;; Music) echo "the music" ;;
		Homes) echo "the homes" ;; Pace) echo "the settings for speed" ;; Terrain) echo "the hills" ;; Showcase) echo "the test area" ;; Sky) echo "the clouds" ;; Quest) echo "the quest" ;; Wonders) echo "the wonders" ;; *) echo "everything but the ground and flying" ;;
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
	else without="-NoQuest -NoWonders -NoFlyer -NoLaser -NoFlightSound -NoMusic -NoHomes -NoPace -NoShowcase -NoSky" left=$(called all); fi
	try=$((try + 1))
	say "        The game stopped. Opening it again without ${left}." "        If macOS or Unreal shows a window about the crash, you can close it."
	[ -n "$window" ] || osascript -e "display notification \"Opening again without ${left}.\" with title \"Earth Zoomies\"" 2>/dev/null
done
kill $keeper 2>/dev/null
write_report "the end, code $code${left:+, left out: $left}"
[ -z "$left" ] || say "This flight was without $left, because the game stopped in it."
say "Done flying. Please send me a screenshot and this file, which holds the frame rate:" "" "   $report"

# ---- The rest of the land and the wonders, when nobody is waiting for them
if [ -n "$window" ] && [ -s "$later" ]; then
	# Number 9 and older wrote only how many square kilometers.
	rest=$(sed -E -e 's/^[0-9]+$/& more square kilometers around the test area/' -e 's/^(1 more .*)s( around|$)/\1\2/' "$later" | awk '{ all = all (NR > 1 ? " and " : "") $0 } END { print all }')
	say "One more thing, and you don't have to wait for it: your Mac now makes $rest for your next flight." \
		"You can close this window, or open the game again, at any time. What is left goes on after the next flight."
	trap 'kill $pid 2>/dev/null; exit 129' HUP
	make_all later -AllowCommandletRendering
	[ -s "$later" ] && say "That didn't finish. It goes on after the next flight." || say "All of it is made."
fi
