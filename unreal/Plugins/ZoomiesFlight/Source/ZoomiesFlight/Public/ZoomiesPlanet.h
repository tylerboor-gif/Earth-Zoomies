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
	/** Height above the sea in metres. It decides how thick the air is. */
	virtual double GetSeaHeightAt(const FVector& Location) const = 0;
};
