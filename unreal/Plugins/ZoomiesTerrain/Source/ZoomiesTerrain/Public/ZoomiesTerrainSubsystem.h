#pragma once

#include <memory>

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"

#include "ZoomiesTerrainSubsystem.generated.h"

namespace ZoomiesTerrain { class FLoopbackServer; class FTerrainService; }
class FElevationPictures;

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

protected:
	virtual bool DoesSupportWorldType(const EWorldType::Type Type) const override;

private:
	std::shared_ptr<ZoomiesTerrain::FTerrainService> Service;
	TSharedPtr<ZoomiesTerrain::FLoopbackServer> Server;
	TSharedPtr<FElevationPictures, ESPMode::ThreadSafe> Pictures;
	FString Url;
};
