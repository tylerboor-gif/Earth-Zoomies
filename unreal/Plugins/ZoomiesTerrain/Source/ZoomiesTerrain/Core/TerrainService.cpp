#include "TerrainService.h"

namespace ZoomiesTerrain
{
	namespace
	{
		/** A quarter of a megabyte each. */
		constexpr std::size_t MostKept = 256;

		FFind In(const std::map<FPictureKey, FSheetPtr>& Sheets)
		{
			return [&Sheets](const FPictureKey& Key) -> const FSheet*
			{
				const auto Found = Sheets.find(Key);
				return Found == Sheets.end() ? nullptr : Found->second.get();
			};
		}
	}

	void FTerrainService::MakeTile(const FTile& Tile, std::function<void(std::vector<std::uint8_t>)> Done)
	{
		Gather(SheetsFor(Tile), [Self = shared_from_this(), Tile, Done = std::move(Done)](const FSheets& Sheets)
		{
			Self->Helpers.Work([Self, Tile, Done, Sheets] { Done(MakeMesh(Tile, In(Sheets), Self->Helpers.SeaLevel)); });
		});
	}

	void FTerrainService::FindAltitude(double Lat, double Lon, std::function<void(double)> Done)
	{
		Gather(SheetsAt(Lat, Lon), [Lat, Lon, Done = std::move(Done)](const FSheets& Sheets) { Done(AltitudeAt(Lat, Lon, In(Sheets))); });
	}

	bool FTerrainService::KnowsAltitude(double Lat, double Lon, double& Out)
	{
		FSheets Sheets;
		{
			std::lock_guard<std::mutex> Hold(Lock);
			for (const FPictureKey& Key : SheetsAt(Lat, Lon))
			{
				const auto Found = Kept.find(Key);
				if (Found == Kept.end()) return false;
				Sheets[Key] = Found->second.Sheet;
			}
		}
		Out = AltitudeAt(Lat, Lon, In(Sheets));
		return true;
	}

	void FTerrainService::Stop()
	{
		std::map<FPictureKey, std::vector<FTake>> Gone;
		std::lock_guard<std::mutex> Hold(Lock);
		bStopped = true;
		Gone.swap(Waiting);
	}

	void FTerrainService::Gather(std::vector<FPictureKey> Keys, std::function<void(const FSheets&)> Done)
	{
		struct FGathering { std::mutex Lock; FSheets Sheets; std::size_t Missing; };
		const auto All = std::make_shared<FGathering>();
		All->Missing = Keys.size();
		for (const FPictureKey& Key : Keys)
		{
			Get(Key, [All, Key, Done](FSheetPtr Sheet)
			{
				{
					std::lock_guard<std::mutex> Hold(All->Lock);
					All->Sheets[Key] = std::move(Sheet);
					if (--All->Missing) return;
				}
				Done(All->Sheets);
			});
		}
	}

	void FTerrainService::Get(const FPictureKey& Key, FTake Take)
	{
		FSheetPtr Here;
		{
			std::lock_guard<std::mutex> Hold(Lock);
			if (bStopped) return;
			auto Found = Kept.find(Key);
			if (Found != Kept.end() && Found->second.GoodUntil < FClock::now())
			{
				Uses.erase(Found->second.Use);
				Kept.erase(Found);
				Found = Kept.end();
			}
			if (Found != Kept.end())
			{
				Uses.splice(Uses.begin(), Uses, Found->second.Use);
				Here = Found->second.Sheet;
			}
			else
			{
				std::vector<FTake>& Others = Waiting[Key];
				Others.push_back(std::move(Take));
				if (Others.size() > 1) return;
			}
		}
		if (Here) { Take(std::move(Here)); return; }

		Helpers.Fetch(Key, [Self = shared_from_this(), Key](FPixels Pixels)
		{
			Self->Helpers.Work([Self, Key, Pixels = std::move(Pixels)]
			{
				if (Pixels.IsWhole())
				{
					Self->Settle(Key, std::make_shared<FSheet>(ReadSheet(Key, Pixels.Bytes.data(), Pixels.BytesPerPixel, Self->Seas)));
				}
				else if (Key.Zoom > 0)
				{
					// Cesium leaves a hole where a tile fails, so coarse ground is better than none.
					Self->Get(ParentOf(Key), [Self, Key](FSheetPtr Parent) { Self->Settle(Key, std::make_shared<FSheet>(Quarter(Key, *Parent)), true); });
				}
				else
				{
					Self->Settle(Key, std::make_shared<FSheet>(Edge * Edge, 0.0f), true);
				}
			});
		});
	}

	void FTerrainService::Settle(const FPictureKey& Key, FSheetPtr Sheet, bool bStandIn)
	{
		std::vector<FTake> Takers;
		{
			std::lock_guard<std::mutex> Hold(Lock);
			if (bStopped) return;
			Uses.push_front(Key);
			Kept[Key] = { Sheet, Uses.begin(), bStandIn ? FClock::now() + Helpers.StandInTime : FClock::time_point::max() };
			while (Kept.size() > MostKept) { Kept.erase(Uses.back()); Uses.pop_back(); }
			const auto Found = Waiting.find(Key);
			if (Found != Waiting.end()) { Takers = std::move(Found->second); Waiting.erase(Found); }
		}
		for (const FTake& Take : Takers) Take(Sheet);
	}
}
