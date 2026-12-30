#!/bin/bash
# Tests the terrain with Cesium's own library and real elevation tiles from the web, on Linux. Needs ../../get-cesium.sh and
# the compiler and libc++ of Unreal's Linux tools.
# usage: cesium.sh <Unreal's folder> <folder for downloads and pictures> [screen space error] [name=lat,lon,metres above ground,heading,pitch ...]
set -e
cd "$(dirname "$0")/.."
engine=$1 out=$2; shift; mkdir -p "$out"
tools=$(echo "$engine"/Engine/Extras/ThirdPartyNotUE/SDKs/HostLinux/Linux_x64/*/x86_64-unknown-linux-gnu)
cesium=$(cd ../CesiumForUnreal/Source/ThirdParty && pwd)
if [ Tests/cesium_test.cpp -nt "$out/cesium_test" ] || [ -n "$(find Source/ZoomiesTerrain/Core -newer "$out/cesium_test" 2>/dev/null)" ]; then
	# Only signing in to Cesium ion needs OpenSSL and the like, so those names may stay open.
	"$tools/bin/clang++" --sysroot="$tools" -std=c++20 -O2 -stdlib=libc++ -DGLM_FORCE_XYZW_ONLY -DGLM_FORCE_EXPLICIT_CTOR -DGLM_ENABLE_EXPERIMENTAL -DSPDLOG_COMPILED_LIB -DLIBASYNC_STATIC -DTIDY_STATIC \
		-I Source/ZoomiesTerrain/Core -I ../ZoomiesCore/Source/ZoomiesCore/Public -isystem "$cesium/include" Tests/cesium_test.cpp Source/ZoomiesTerrain/Core/*.cpp \
		-fuse-ld=lld -nostdlib++ -Wl,--start-group "$cesium"/lib/Linux-x86_64-Release/*.a -Wl,--end-group "$tools"/lib64/libc++.a "$tools"/lib64/libc++abi.a -lpthread -ldl -lm -Wl,--unresolved-symbols=ignore-all -o "$out/cesium_test"
fi
"$out/cesium_test" "$@"
