#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ZoomiesWonder.generated.h"

class UInstancedStaticMeshComponent;
class UStaticMesh;

/** One wonder: every shape once, with all the places where it stands. Filled in the editor by zoomieswonders_setup.py. */
UCLASS()
class ZOOMIESWONDERS_API AZoomiesWonder : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesWonder();

	/** Places are relative to the wonder's middle. Tints are empty, or one colour for each place; materials read them as custom data 0 to 2. */
	UFUNCTION(BlueprintCallable, Category = "Zoomies")
	UInstancedStaticMeshComponent* AddPart(FName PartName, UStaticMesh* Mesh, const TArray<FTransform>& Places, const TArray<FLinearColor>& Tints, bool bSolid);
};
