#!/bin/bash
# Earth Zoomies in Unreal: checks this Mac, builds the game and opens it.
#   bash ~/Downloads/Earth-Zoomies-Unreal/start.sh
# Run it again any time to fly again; what is built stays built. It changes nothing outside the folder below.
# It has to work in the bash that comes with a Mac, version 3.2.

from=$(cd "$(dirname "$0")" && pwd -P)
home=$HOME/EarthZoomiesUnreal    # out of Downloads, which macOS guards, and iCloud doesn't copy it
project=$home/EarthZoomies.uproject
logs=$home/Saved/Logs
report=$home/send-this.txt

say() { echo; printf '%s\n' "$@"; }
stop() { say "STOPPED: $1"; shift; [ $# -eq 0 ] || printf '%s\n' "$@"; exit 1; }

# One file to send back. Keys and exact places are taken out.
write_report() {
	{
		echo "Earth Zoomies in Unreal, $(date)"
		echo "package $(cat "$home/package.txt" 2>/dev/null), stopped at: $1"
		sw_vers 2>&1; uname -m; sysctl -n machdep.cpu.brand_string hw.memsize 2>&1
		xcodebuild -version 2>&1; xcode-select -p 2>&1; xcrun metal --version 2>&1 | head -2
		echo "Unreal: $engine"; df -h "$HOME" 2>&1 | tail -1
		for log in build make game; do
			[ -f "$logs/$log.txt" ] || continue
			echo; echo "===== $log: what went wrong"
			grep -aE 'error:|Error:|Warning: (Failed|.*[Ss]hader)|Fatal|Smoothness|[Uu]ndefined symbol|not made:' "$logs/$log.txt" | head -300
			echo; echo "===== $log: the end of it"
			tail -n 1500 "$logs/$log.txt"
		done
		crash=$(find "$HOME/Library/Logs/DiagnosticReports" -name 'UnrealEditor*' -newer "$home/package.txt" 2>/dev/null | tail -1)
		[ -z "$crash" ] || { echo; echo "===== crash: $crash"; head -c 200000 "$crash"; }
	} | sed -E -e 's/AIza[0-9A-Za-z_-]+/[key]/g' -e 's/(-?[0-9]+\.[0-9]{2})[0-9]{2,}/\1/g' -e 's#[Tt]ile [0-9]+/[0-9]+#tile#g' > "$report"
}

# A long step: shows that it is alive, and keeps everything it says in a log.
long() { # name, what to look for in the log to show progress, command...
	local log=$logs/$1.txt show=$2 start line pid; shift 2
	start=$(date +%s)
	"$@" > "$log" 2>&1 < /dev/null & pid=$!
	trap 'kill $pid 2>/dev/null; echo; exit 130' INT
	while kill -0 $pid 2>/dev/null; do
		line=$(tail -c 4000 "$log" 2>/dev/null | grep -aoE "$show" | tail -1 | cut -c1-60)
		printf '\r   %3d min  %-60s' $(( ($(date +%s) - start) / 60 )) "$line"
		sleep 2
	done
	printf '\n'
	wait $pid
}

[ "$(uname)" = Darwin ] || stop "this is for a Mac."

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
running() { ps -axo command 2>/dev/null | grep -v grep | grep -q "MacOS/UnrealEditor.*EarthZoomies.uproject"; }
! running || stop "Earth Zoomies is open in Unreal already." "Quit it, then run this again."
if [ -d "$home" ] && [ ! -f "$home/package.txt" ]; then
	stop "there is a folder $home that isn't mine." "Move it or rename it, then run this again."
fi
if [ "$from" != "$home" ]; then
	free=$(( $(df -Pk "$HOME" | awk 'NR==2 { print $4 }') / 1048576 ))
	[ "$free" -ge 15 ] || [ -d "$home/Binaries" ] || stop "there are only $free GB free. This needs about 15 GB."
	say "Copying the game to $home"
	mkdir -p "$home" && cp "$from/package.txt" "$home/" || stop "I couldn't write to $home."
	# Code that is gone in a newer package has to go here too. Everything made on this Mac stays.
	rm -rf "$home/Source"
	for plugin in "$from"/Plugins/*; do rm -rf "$home/Plugins/$(basename "$plugin")/Source"; done
	cp -Rp "$from/." "$home/" || stop "the copy didn't work. Is the disk full?"
fi
mkdir -p "$logs"
rm -f "$logs/build.txt" "$logs/make.txt" "$logs/game.txt"
caffeinate -i -w $$ 2>/dev/null &

failed() { write_report "$1"; open -R "$report" 2>/dev/null; stop "$2" "Please send me this file, it says what happened:" "" "   $report"; }

# ---- Build
say "1 of 3  Building the game with Unreal 5.9 and Xcode $xcode." "        The first time is long: the code of the game and of Cesium, about 220 files. Later it takes seconds."
long build '\[[0-9]+/[0-9]+\] .*' "$engine/Engine/Build/BatchFiles/Mac/Build.sh" EarthZoomiesEditor Mac Development "-Project=$project" -WaitMutex -NoHotReload \
	&& grep -qaE 'Result: Succeeded|Target is up to date' "$logs/build.txt" \
	|| failed "building" "the build failed."

# ---- Materials, the flyer, music
stamp=$(cat "$home"/Plugins/Zoomies*/Content/Python/*_setup.py | cksum)
if [ "$stamp" != "$(cat "$home/Saved/made.txt" 2>/dev/null)" ]; then
	say "2 of 3  Making the flyer, the materials and the music."
	long make 'Earth Zoomies: .*' "$editor" "$project" -run=pythonscript "-script=$home/Plugins/ZoomiesCore/Content/Python/zoomies_make_all.py" \
		-unattended -nosplash -skipminspeccheck -stdout -FullStdOutLogOutput
	missing=$(sed -n 's/.*Earth Zoomies: not made: //p' "$logs/make.txt" | tail -1 | tr -d '\r')
	case $missing in
		nothing) printf '%s' "$stamp" > "$home/Saved/made.txt" ;;
		'') failed "making the materials" "Unreal stopped while making the materials." ;;
		*) say "        Some parts couldn't be made: $missing" "        The game opens without them. $report will say why." ;;
	esac
else
	say "2 of 3  The flyer, the materials and the music are made already."
fi

# ---- Fly
say "3 of 3  Opening the game. The first time, Unreal prepares thousands of shaders: the window can stay black" \
	"        or look plain for several minutes, and it will stutter. Leave this window open until you have finished flying."
opened=$(date +%s)
long game 'Smoothness: .*' "$editor" "$project" -game -windowed -ResX=1440 -ResY=900 -nosplash -skipminspeccheck -stdout -FullStdOutLogOutput
code=$?
write_report "the end, code $code"
if [ $code -ne 0 ] || [ $(( $(date +%s) - opened )) -lt 20 ]; then
	open -R "$report" 2>/dev/null
	stop "the game closed by itself (code $code)." "Please send me this file, it says what happened:" "" "   $report"
fi
say "Done flying. Please send me a screenshot and this file, which holds the frame rate:" "" "   $report"
