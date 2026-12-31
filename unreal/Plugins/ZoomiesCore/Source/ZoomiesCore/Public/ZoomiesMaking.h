#pragma once

#include "Kismet/BlueprintFunctionLibrary.h"
#include "ZoomiesMaking.generated.h"

/** For the setup scripts, which make our assets once on each computer. */
UCLASS()
class ZOOMIESCORE_API UZoomiesMaking : public UBlueprintFunctionLibrary
{
	GENERATED_BODY()

public:
	/**
	 * Waits until Unreal has worked out everything it does on the side: shaders, textures, and what light needs of each model (distance
	 * fields, cards). It would drop the rest on leaving, and begin again in the middle of the first flight. Says how far it is every few
	 * seconds. Returns how many it left undone.
	 */
	UFUNCTION(BlueprintCallable, Category = "Zoomies")
	static int32 FinishAll();
};
