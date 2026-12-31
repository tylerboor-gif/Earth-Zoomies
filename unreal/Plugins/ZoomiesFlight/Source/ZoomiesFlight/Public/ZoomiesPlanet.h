#pragma once

#include "CoreMinimal.h"
#include "UObject/Interface.h"
#include "ZoomiesPlanet.generated.h"

UINTERFACE(MinimalAPI, meta = (CannotImplementInterfaceInBlueprint))
class UZoomiesPlanet : public UInterface
{
	GENERATED_BODY()
};

/** Tells the flight which way is up. Give one to UZoomiesFlightComponent::SetPlanet; without it the world is flat. */
class IZoomiesPlanet
{
	GENERATED_BODY()

public:
	/** Unit vector away from the ground at a world location. Asked about 120 times a second, so keep it cheap. */
	virtual FVector GetUpAt(const FVector& Location) const = 0;
	/**
	 * Is there sea, lake or river at this spot on the map? For ground that doesn't say so itself, like Google's.
	 * OutAbove: metres from the water's surface up to Location, so that bridges, piers and ships stay solid. OutShore: metres to the
	 * nearest shore. False where it isn't water or isn't known yet. Asked many times a frame, so it must answer at once.
	 */
	virtual bool GetWaterAt(const FVector& Location, double& OutAbove, double& OutShore) const { return false; }
	/** Does grass grow at this spot on the ground? A hard landing throws up turf and soil there, and broken paving elsewhere. */
	virtual bool HasGrassAt(const FVector& Location) const { return false; }
	/** Height above the sea in metres. It decides how thick the air is. */
	virtual double GetSeaHeightAt(const FVector& Location) const = 0;
};
