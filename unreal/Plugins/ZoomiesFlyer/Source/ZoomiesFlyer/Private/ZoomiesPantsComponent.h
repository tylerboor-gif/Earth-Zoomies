#pragma once

#include "Components/PoseableMeshComponent.h"
#include "CoreMinimal.h"
#include "Templates/PimplPtr.h"

#include "ZoomiesPantsComponent.generated.h"

class USkeletalMeshComponent;

/** His harem pants: cloth that hangs from the body's hips and ankles. Each bone of this mesh is one point of the cloth. */
UCLASS(Transient, NotBlueprintable)
class UZoomiesPantsComponent : public UPoseableMeshComponent
{
	GENERATED_BODY()

public:
	UZoomiesPantsComponent();

	/** Call once, after the mesh is set. False if a bone is missing. */
	bool Follow(USkeletalMeshComponent* InFigure);
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	/** His own speed through the air, cm/s. */
	FVector Velocity = FVector::ZeroVector;
	FVector Up = FVector::UpVector;
	/** Metres from his feet to the ground. */
	double Clearance = 0.0;
	/** 1 in the water. */
	double Wet = 0.0;

private:
	struct FImpl;
	TPimplPtr<FImpl> Impl;
	UPROPERTY(Transient) TObjectPtr<USkeletalMeshComponent> Figure;
};
