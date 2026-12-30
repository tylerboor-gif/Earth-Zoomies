#pragma once

#include "Components/SceneComponent.h"
#include "CoreMinimal.h"
#include "Templates/PimplPtr.h"

#include "ZoomiesChuteComponent.generated.h"

class UMaterialInstanceDynamic;
class UProceduralMeshComponent;
class USkeletalMeshComponent;
class UZoomiesFlightComponent;

/** His parachute, from the flight's Canopy, and the last ones he let go. */
UCLASS(Transient, NotBlueprintable)
class UZoomiesChuteComponent : public USceneComponent
{
	GENERATED_BODY()

public:
	UZoomiesChuteComponent();

	/** Call once, after registering. */
	void Follow(USkeletalMeshComponent* InFigure, UZoomiesFlightComponent* InFlight);
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

private:
	struct FImpl;
	TPimplPtr<FImpl> Impl;

	UPROPERTY(Transient) TArray<TObjectPtr<UProceduralMeshComponent>> Meshes;
	UPROPERTY(Transient) TArray<TObjectPtr<UMaterialInstanceDynamic>> Dyes;
	UPROPERTY(Transient) TObjectPtr<USkeletalMeshComponent> Figure;
	UPROPERTY(Transient) TObjectPtr<UZoomiesFlightComponent> Flight;

	void Hide();
	void Draw(int32 Index);
	void FindFloor(int32 Index);
	FVector EyeLocation() const;
};
