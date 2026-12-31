// Where the water is, from the street map's vector tiles (OpenMapTiles schema). Plain C++ without Unreal.
#pragma once

#include <chrono>
#include <cstdint>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <utility>
#include <vector>

#include "Terrain.h"

namespace ZoomiesTerrain
{
	enum class EWaterKind : std::uint8_t { Land, Sea, Lake, River };

	struct FWaterAnswer
	{
		bool bKnown = false;
		EWaterKind Kind = EWaterKind::Land;
		/** Only in water, and it may come a moment after the rest. */
		bool bSurfaceKnown = false;
		/** Metres above sea level. */
		double Altitude = 0.0;
		/** Metres to the shore, positive in water, negative on land. Never further than FarFromShore. */
		double Shore = 0.0;
	};

	constexpr double FarFromShore = 2000.0;

	constexpr int WaterEdge = 1024;
	/** Draws the water of a street map's tile, of any zoom, into a grid of WaterEdge by WaterEdge from the north-west. False if the file is broken. */
	bool DrawWater(const std::uint8_t* Bytes, std::size_t Size, std::vector<EWaterKind>& Grid);

	/** One tile of the street map as a grid. */
	class FWaterTile
	{
	public:
		static constexpr int Cells = 512;

		/** Reads the shapes. Nothing if the file is broken. An empty file is a tile without water. */
		static std::shared_ptr<const FWaterTile> Read(int Row, const std::uint8_t* Bytes, std::size_t Size);
		/** The same tile with the levels of its lakes and rivers, read off the ground's heights. */
		std::shared_ptr<const FWaterTile> WithLevels(const FSheet& Ground) const;

		/** Lakes and rivers whose level is not known yet. */
		bool NeedsLevels() const { return bNeedsLevels; }
		/** Metres to the shore as far as this tile knows. U and V go from 0 to 1, east and south. */
		double ShoreAt(double U, double V) const;
		EWaterKind KindAt(double U, double V) const;
		/** Metres above the sea of a lake or river. False if unknown. */
		bool LevelAt(double U, double V, double& Out) const;

	private:
		static constexpr int Blocks = 128;
		/** Decimetres. Empty if the tile is all water or all land. */
		std::vector<std::int16_t> Shores;
		std::vector<EWaterKind> Kinds;
		EWaterKind All = EWaterKind::Land;
		std::vector<float> Levels;
		bool bNeedsLevels = false;
	};
	using FWaterTilePtr = std::shared_ptr<const FWaterTile>;

	/** What the game has to do for it. Every function may be called on any thread, and may call back on any other. */
	struct FWaterHelpers
	{
		/** Column and row at zoom 14. Calls back with whether it came, and the file. */
		std::function<void(int, int, std::function<void(bool, std::vector<std::uint8_t>)>)> Fetch;
		std::function<void(std::function<void()>)> Work;
		std::function<void(const FPictureKey&, std::function<void(FSheetPtr)>)> Ground;
		std::chrono::milliseconds RetryTime{ 10000 };
	};

	class FWaterService : public std::enable_shared_from_this<FWaterService>
	{
	public:
		FWaterService(FWaterHelpers InHelpers, FSeas InSeas) : Helpers(std::move(InHelpers)), Seas(std::move(InSeas)) {}

		/** Answers at once. Starts loading what is missing here and in the tiles around. */
		FWaterAnswer Find(double Lat, double Lon);
		/** Starts loading everything within so many metres, the nearest first. Call it again until he is there. */
		void LookAhead(double Lat, double Lon, double Metres);
		void Stop();

	private:
		using FClock = std::chrono::steady_clock;
		using FSpot = std::pair<int, int>;
		struct FEntry { FWaterTilePtr Tile; std::uint64_t Used = 0; bool bLoading = false; FClock::time_point NotBefore; };

		/** With the lock held: the tile if it is here. Otherwise notes it as wanted. */
		const FWaterTile* Want(int X, int Y, std::vector<FSpot>& Wanted);
		void Load(const std::vector<FSpot>& Wanted);
		void Settle(const FSpot& Spot, FWaterTilePtr Tile, bool bDone);

		const FWaterHelpers Helpers;
		const FSeas Seas;
		std::mutex Lock;
		std::map<FSpot, FEntry> Entries;
		std::uint64_t Turn = 0;
		int UnderWay = 0;
		bool bStopped = false;
	};
}
