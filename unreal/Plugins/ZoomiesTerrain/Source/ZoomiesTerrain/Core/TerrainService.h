// Gathers elevation tiles and makes ground out of them, on whatever threads it is given. Plain C++ without Unreal.
#pragma once

#include <chrono>
#include <functional>
#include <list>
#include <map>
#include <memory>
#include <mutex>
#include <vector>

#include "Terrain.h"

namespace ZoomiesTerrain
{
	/** An elevation picture, decoded. Empty if it did not come. */
	struct FPixels
	{
		std::vector<std::uint8_t> Bytes;
		int BytesPerPixel = 4;
		bool IsWhole() const { return Bytes.size() == std::size_t(Edge * Edge * BytesPerPixel); }
	};

	/** What the game has to do for it. Every function may be called on any thread, and may call back on any other. */
	struct FHelpers
	{
		std::function<void(const FPictureKey&, std::function<void(FPixels)>)> Fetch;
		std::function<void(std::function<void()>)> Work;
		FSeaLevel SeaLevel;
		/** How long coarse ground may stand in for a picture that did not come, before the next one to ask tries again. */
		std::chrono::milliseconds StandInTime{ 30000 };
	};

	class FTerrainService : public std::enable_shared_from_this<FTerrainService>
	{
	public:
		FTerrainService(FHelpers InHelpers, FSeas InSeas) : Helpers(std::move(InHelpers)), Seas(std::move(InSeas)) {}

		/** The tile's mesh. Always calls back, if need be with coarser ground than asked for. */
		void MakeTile(const FTile& Tile, std::function<void(std::vector<std::uint8_t>)> Done);
		/** The heights of one elevation picture. Always calls back, if need be with coarser ones. */
		void FindSheet(const FPictureKey& Key, std::function<void(FSheetPtr)> Done) { Get(Key, std::move(Done)); }
		/** Metres above sea level. */
		void FindAltitude(double Lat, double Lon, std::function<void(double)> Done);
		/** The altitude, if everything for it is here already. */
		bool KnowsAltitude(double Lat, double Lon, double& Out);
		/** Forgets who is waiting. Call before the game goes. */
		void Stop();

	private:
		using FSheets = std::map<FPictureKey, FSheetPtr>;
		using FTake = std::function<void(FSheetPtr)>;

		void Gather(std::vector<FPictureKey> Keys, std::function<void(const FSheets&)> Done);
		void Get(const FPictureKey& Key, FTake Take);
		void Settle(const FPictureKey& Key, FSheetPtr Sheet, bool bStandIn = false);

		using FClock = std::chrono::steady_clock;
		struct FKept { FSheetPtr Sheet; std::list<FPictureKey>::iterator Use; FClock::time_point GoodUntil; };

		const FHelpers Helpers;
		const FSeas Seas;
		std::mutex Lock;
		std::map<FPictureKey, FKept> Kept;
		/** The one used last comes first. */
		std::list<FPictureKey> Uses;
		std::map<FPictureKey, std::vector<FTake>> Waiting;
		bool bStopped = false;
	};
}
