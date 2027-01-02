#pragma once

#include "CoreMinimal.h"
#include "UObject/Interface.h"
#include "ZoomiesPlanet.generated.h"

/** What he lands on. Paving also stands for all that nobody knows. Roof: shingles on boards. Deck: a flat roof, or anything else with a thin skin. */
enum class EZoomiesFooting : uint8 { Paving, Turf, Earth, Rock, Roof, Deck };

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
	/**
	 * What lies on the ground at this spot? A hard landing throws that up. Out points away from the ground. OutColor: how turf, earth,
	 * rock or a roof looks there, linear, or left alone if that isn't known. Only asked at a landing, so it may look closely.
	 */
	virtual EZoomiesFooting GetFootingAt(const FVector& Location, const FVector& Out, FLinearColor& OutColor) const { return EZoomiesFooting::Paving; }
	/** Height above the sea in metres. It decides how thick the air is. */
	virtual double GetSeaHeightAt(const FVector& Location) const = 0;
};
