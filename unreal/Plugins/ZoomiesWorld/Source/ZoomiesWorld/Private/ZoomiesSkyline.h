#pragma once

#include "Core/PlaceFile.h"
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "PlaceMeshes.h"

#include "ZoomiesSkyline.generated.h"

/** The plain bodies of the tall buildings of one street tile, to be seen from afar until the tile itself stands. Nothing to run into. */
UCLASS(NotBlueprintable, Transient)
class AZoomiesSkyline : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesSkyline();

	/** Game thread. Made was prepared on another from a mesh of the place. */
	void Open(const ZoomiesPlace::FPlace& InPlace, PlaceMeshes::FMade& Made);
	/** Puts it where it belongs, after the origin moved. */
	void Place();

private:
	double Lon = 0.0, Lat = 0.0;
};
