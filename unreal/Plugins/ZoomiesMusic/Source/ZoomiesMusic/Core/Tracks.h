#pragma once

namespace zmusic {

/**
 * Soft lofi jazz by Purrple Cat, see README.md. The first was picked by ear and opens every game.
 * A track's file, and its sound in Unreal, have its title without the spaces.
 */
inline constexpr const char* Titles[] = {
	"Cardboard Box Adventure",
	"Wispy Whiskers",
	"Ball of Yarn",
	"Purr Box",
	"Cat Nip Daze",
	"The Red Dot",
	"Bird Watching",
	"Treat Time",
	"Tiny Ballerina",
	"Dancing Shadows",
	"Wish You Were Here",
};
inline constexpr int TrackCount = int(sizeof(Titles) / sizeof(*Titles));

} // namespace zmusic
