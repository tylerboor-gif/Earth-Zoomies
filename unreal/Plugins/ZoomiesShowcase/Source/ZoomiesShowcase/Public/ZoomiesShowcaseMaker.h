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
	/** How many models a file holds, or -1 if it can't be read. */
	UFUNCTION(BlueprintCallable, Category = "Zoomies")
	static int32 CountModels(const FString& File);

	/**
	 * Makes and saves Num models from First on, in Folder. A slot called "Siding" wears the material M_Siding or MI_Siding in Materials.
	 * Returns what went wrong, or nothing.
	 */
	UFUNCTION(BlueprintCallable, Category = "Zoomies")
	static FString MakeModels(const FString& File, const FString& Folder, const FString& Materials, int32 First, int32 Num);
};
