#pragma once

#include "CoreMinimal.h"
#include "Kismet/BlueprintFunctionLibrary.h"

#include "ZoomiesWonderMaker.generated.h"

class UMaterialInterface;
class UStaticMesh;

/** What a shape of a wonder is for, which decides how Unreal builds it. */
USTRUCT(BlueprintType)
struct FZoomiesWonderShape
{
	GENERATED_BODY()

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zoomies") FString Name;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zoomies") TObjectPtr<UMaterialInterface> Look;
	/** The largest scale at which it stands anywhere. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zoomies") float Largest = 1;
	/** One can stand on it and bump into it. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zoomies") bool bSolid = true;
	/** Leaves and flowers. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zoomies") bool bLeaf = false;
	/** One sees through it, which Nanite can't draw. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zoomies") bool bClear = false;
	/** Seen from both sides, such as cloth. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zoomies") bool bThin = false;
};

/** Used once per computer by zoomieswonders_setup.py: turns a glTF file into models of Unreal, many at a time. */
UCLASS()
class ZOOMIESWONDERS_API UZoomiesWonderMaker : public UBlueprintFunctionLibrary
{
	GENERATED_BODY()

public:
	/** Makes and saves these shapes of the file in Folder. Returns what went wrong, or nothing. */
	UFUNCTION(BlueprintCallable, Category = "Zoomies")
	static FString MakeShapes(const FString& File, const FString& Folder, const TArray<FZoomiesWonderShape>& Shapes);
};
