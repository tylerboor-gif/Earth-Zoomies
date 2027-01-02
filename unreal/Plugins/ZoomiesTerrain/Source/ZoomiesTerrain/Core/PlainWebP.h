// Reads lossless WebP pictures, which the map of bare heights comes in and Unreal can't read. Written after the published
// description of the format (RFC 9649), without other libraries, so that the Mac and the tests run the same lines.
#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace ZoomiesTerrain
{
	struct FPlainPicture
	{
		int Width = 0;
		int Height = 0;
		/** One number a pixel, from the north-west: alpha, red, green, blue, with blue lowest. */
		std::vector<std::uint32_t> Pixels;
	};

	/** False, and never a crash, for anything that isn't a whole lossless WebP picture of at most 4096 by 4096. */
	bool ReadPlainWebP(const std::uint8_t* Bytes, std::size_t Size, FPlainPicture& Out);
}
