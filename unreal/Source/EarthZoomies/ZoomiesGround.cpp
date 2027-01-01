#include "ZoomiesGround.h"

#include "Cesium3DTilesSelection/Tileset.h"
#include "ZoomiesWork.h"

void AZoomiesGround::Tick(float Seconds)
{
	FZoomiesWork Doing(TEXT("Cesium's ground"));
	// Cesium makes its inner ground anew whenever a setting changes, always with 5 ms, so say it every time.
	if (Cesium3DTilesSelection::Tileset* Tiles = GetTileset())
	{
		const double Limit = FMath::Max(Allowed, FMath::Min(Seconds, 0.1f) * 1000.0 * Share);
		Tiles->getOptions().mainThreadLoadingTimeLimit = Limit;
		Tiles->getOptions().tileCacheUnloadTimeLimit = Allowed;
	}
	Super::Tick(Seconds);
}
