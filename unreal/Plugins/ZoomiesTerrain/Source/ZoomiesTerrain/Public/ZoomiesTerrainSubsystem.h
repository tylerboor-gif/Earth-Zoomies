#pragma once

#include <memory>

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"

#include "ZoomiesTerrainSubsystem.generated.h"

namespace ZoomiesTerrain { class FLoopbackServer; class FTerrainService; class FWaterService; }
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
	FString Url;
};
