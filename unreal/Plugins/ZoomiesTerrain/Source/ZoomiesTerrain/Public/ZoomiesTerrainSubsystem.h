#pragma once

#include <memory>
#include <vector>

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"

#include "ZoomiesTerrainSubsystem.generated.h"

namespace ZoomiesTerrain { class FLoopbackServer; class FPhotoService; class FTerrainService; class FWaterService; }
class FQuietDownloads;

enum class EZoomiesWater : uint8 { Land, Sea, Lake, River };

struct FZoomiesWater
{
	/** False while the map of this spot is on its way. Then nothing else here counts. */
	bool bKnown = false;
	EZoomiesWater Kind = EZoomiesWater::Land;
	/** Only in water. For lakes and rivers it can come a moment after the rest. */
	bool bSurfaceKnown = false;
	/** Metres above the ellipsoid. */
	double Surface = 0.0;
	/** Metres to the shore, positive in water, negative on land. Stops at 2000. */
	double Shore = 0.0;
};

/**
 * The real shape of the whole Earth, without any key. It turns free elevation pictures into ground that Cesium can draw
 * and stand on, and hands it out on an address that only this computer can reach.
 */
UCLASS()
class ZOOMIESTERRAIN_API UZoomiesTerrain : public UWorldSubsystem
{
	GENERATED_BODY()

public:
	/** Null where there is no game. */
	static UZoomiesTerrain* Get(const UObject* WorldContext);

	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;

	/** Where Cesium finds the ground. Empty if it could not be set up; use a smooth globe then. */
	const FString& GetUrl() const { return Url; }
	/**
	 * Its photos, one for each of its tiles and down to level 15, with {z}, {x} and {y} in the address. The fourth number of
	 * a pixel says how much of it is water, which then has the colour of the homes' M_Water.
	 */
	const FString& GetPhotoUrl() const { return PhotoUrl; }

	/**
	 * Gives a photo of a whole tile of the web map at zoom 14, in rows from the north-west, the colours that the ground
	 * around it has, so that no edge shows. Needs the ground's own photos, which it loads if they aren't here. Done comes
	 * on any thread, within the time of a few downloads; without internet the photo only loses its haze. Never after the game goes.
	 */
	void MatchPhoto(const FIntPoint& Tile, TSharedRef<TArray<uint8>, ESPMode::ThreadSafe> Rgba, int32 Size, TFunction<void()> Done) const;

	/**
	 * The heights that this ground is made of, for one tile of the web map, so that the homes stand on the same. 256 by 256
	 * pixels of four bytes in rows from the north-west, where red * 256 + green + blue / 256 - 32768 is metres above the sea.
	 * From any thread, and Done comes on any. Empty without this ground or without internet; not at all once the game goes.
	 */
	static void FetchHeights(int32 Zoom, int32 X, int32 Y, TFunction<void(std::vector<uint8>)> Done);

	/**
	 * Finds the bare ground's height above the ellipsoid, in metres. Calls back once, later, on the game thread. Without
	 * internet that is the height of what was loaded before, or of the sea.
	 */
	void FindHeight(double Lon, double Lat, TFunction<void(double)> Done) const;

	/**
	 * Whether there is water at a spot, from the street map, with or without Google's ground. Answers at once, on the game
	 * thread, and starts loading what it is missing here and up to a tile around (about 2 km). Ask only when he is low:
	 * every new place costs downloads. A stream too small for the map to give it banks counts as land.
	 */
	FZoomiesWater FindWater(double Lon, double Lat) const;

	/** Loads the water within so many metres of where he is heading, 5000 at most. Cheap to call each frame. */
	void LookAhead(double Lon, double Lat, double Metres) const;

protected:
	virtual bool DoesSupportWorldType(const EWorldType::Type Type) const override;

private:
	std::shared_ptr<ZoomiesTerrain::FTerrainService> Service;
	TSharedPtr<ZoomiesTerrain::FLoopbackServer> Server;
	std::shared_ptr<ZoomiesTerrain::FWaterService> Water;
	TSharedPtr<FQuietDownloads, ESPMode::ThreadSafe> Downloads;
	std::shared_ptr<ZoomiesTerrain::FPhotoService> Photos;
	FString Url, PhotoUrl;
};
