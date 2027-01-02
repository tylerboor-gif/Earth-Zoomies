#pragma once

#include "CoreMinimal.h"
#include "Cesium3DTileset.h"
#include "Cesium3DTilesetLifecycleEventReceiver.h"

#include "ZoomiesGround.generated.h"

/** Cesium's ground, with a limit on how long it may hold up a frame. */
UCLASS()
class AZoomiesGround : public ACesium3DTileset, public ICesium3DTilesetLifecycleEventReceiver
{
	GENERATED_BODY()

public:
	virtual void BeginPlay() override;
	virtual void Tick(float Seconds) override;
	virtual void OnTileMeshPrimitiveLoaded(ICesiumLoadedTilePrimitive& Primitive) override;

	/** Milliseconds for the ground that arrives in a frame, and the same again for what is thrown away. Cesium takes 5. */
	double Allowed = 2.0;
	/** Instead, this much of the frame if that is more. Otherwise a computer that draws few frames a second would also get its ground that much later. */
	double Share = 0.0;

private:
	float RockReach = -1.0f;
};
