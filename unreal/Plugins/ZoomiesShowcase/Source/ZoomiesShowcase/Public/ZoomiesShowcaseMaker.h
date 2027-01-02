#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"

#include "ZoomiesShowcaseMaker.generated.h"

/** Used once per computer by ZoomiesShowcase_setup.py: turns the prepared files into models of Unreal, with Nanite and distance fields. */
UCLASS()
class ZOOMIESSHOWCASE_API UZoomiesShowcaseMaker : public UBlueprintFunctionLibrary
{
	GENERATED_BODY()

public:
	/** How many models a file holds. */
	UFUNCTION(BlueprintCallable, Category = "Zoomies")
	static int32 CountModels(const FString& File);

	/**
	 * Makes and saves Num models from First on, in Folder. A slot called "soil" wears MI_soil in the same folder, or else M_soil or MI_soil in Materials.
	 * Returns what went wrong, or nothing.
	 */
	UFUNCTION(BlueprintCallable, Category = "Zoomies")
	static FString MakeModels(const FString& File, const FString& Folder, const FString& Materials, int32 First, int32 Num);

	/** Writes a picture that zsm.picture packed as a plain one (.tga). */
	UFUNCTION(BlueprintCallable, Category = "Zoomies")
	static bool UnpackPicture(const FString& File, const FString& To);

	/** Takes the models that are saved out of memory. First wait until the work on them in the background is done (ZoomiesMaking.finish_all). */
	UFUNCTION(BlueprintCallable, Category = "Zoomies")
	static void Forget();
};
