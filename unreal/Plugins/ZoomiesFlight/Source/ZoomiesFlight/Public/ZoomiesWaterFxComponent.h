#pragma once

#include "Components/SceneComponent.h"
#include "CoreMinimal.h"
#include "Templates/PimplPtr.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesWaterFxComponent.generated.h"

class UMaterialInstanceDynamic;
class UProceduralMeshComponent;

/** Draws what water does around him: the pressed-down patch under a hover, spray, wake, rings and splashes. Needs a flight component on the same actor. */
UCLASS(ClassGroup = Movement, meta = (BlueprintSpawnableComponent))
class ZOOMIESFLIGHT_API UZoomiesWaterFxComponent : public USceneComponent
{
	GENERATED_BODY()

public:
	UZoomiesWaterFxComponent();
	virtual void BeginPlay() override;
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	/** 0 to 1: how much water he is throwing about, for the sound of it. */
	UFUNCTION(BlueprintPure, Category = "Water") double GetLoudness() const;

private:
	struct FImpl;
	TPimplPtr<FImpl> Impl;

	UFUNCTION() void HearEvent(EZoomiesEvent Event, FVector Location, FVector Direction, double Speed, double Strength);
	void Move(const FTransform& OldToNew);

	UPROPERTY(Transient) TObjectPtr<UZoomiesFlightComponent> Flight;
	/** Wake, patch, rings, spray. */
	UPROPERTY(Transient) TArray<TObjectPtr<UProceduralMeshComponent>> Sheets;
	UPROPERTY(Transient) TArray<TObjectPtr<UMaterialInstanceDynamic>> Paints;  // of the wake and the patch
};
