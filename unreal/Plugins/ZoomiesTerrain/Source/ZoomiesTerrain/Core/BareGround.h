// Heights of the bare earth, without the roofs and crowns that the older map has in its ground outside America. Mapterhorn
// joins the national laser scans, and has Copernicus where a country gives none. Its pictures are twice as wide as ours, so
// one of them holds four of ours from the zoom below. Plain C++ without Unreal, tested in Tests/.
#pragma once

#include <list>
#include <map>
#include <mutex>
#include <set>

#include "TerrainService.h"

namespace ZoomiesTerrain
{
	/** Missing: the map has nothing so fine here. Failed: nobody knows, because the network or the server didn't answer. */
	enum class EBareAnswer { Came, Missing, Failed };

	struct FBareHelpers
	{
		/** One file of Mapterhorn. Like the next one it may be called on any thread, and may call back on any. */
		std::function<void(const FPictureKey&, std::function<void(EBareAnswer, std::vector<std::uint8_t>)>)> Fetch;
		/** The older map, for when Mapterhorn doesn't answer. */
		std::function<void(const FPictureKey&, std::function<void(FPixels)>)> FetchOld;
	};

	class FBareGround : public std::enable_shared_from_this<FBareGround>
	{
	public:
		explicit FBareGround(FBareHelpers InHelpers) : Helpers(std::move(InHelpers)) {}

		/** Heights as colours, 256 by 256, in the older map's own way: red * 256 + green + blue / 256 - 32768 metres. */
		void Get(const FPictureKey& Key, std::function<void(FPixels)> Done);
		/** What one picture is cut out of. Zoom is that of the file, above the key's own or the same at 0. */
		static FPixels Cut(const FPictureKey& Key, const std::vector<std::uint32_t>& File, int FileEdge, int FileZoom);

	private:
		struct FFile { int Edge = 0; std::vector<std::uint32_t> Pixels; };
		using FFilePtr = std::shared_ptr<const FFile>;
		using FTake = std::function<void(EBareAnswer, FFilePtr)>;

		void Climb(const FPictureKey& Key, const FPictureKey& From, std::function<void(FPixels)> Done);
		void Load(const FPictureKey& File, FTake Take);

		FBareHelpers Helpers;
		std::mutex Lock;
		/** A megabyte each, the latest first. */
		std::list<std::pair<FPictureKey, FFilePtr>> Kept;
		std::set<FPictureKey> Missing;
		std::map<FPictureKey, std::vector<FTake>> Waiting;
	};
}
