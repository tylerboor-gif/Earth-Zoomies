#pragma once

#include "Components/PoseableMeshComponent.h"
#include "CoreMinimal.h"
#include "Templates/PimplPtr.h"

#include "ZoomiesHairComponent.generated.h"

class USkeletalMeshComponent;

/** His hair: follows the head of the body and swings its chains of bones in the wind. */
UCLASS(Transient, NotBlueprintable)
class UZoomiesHairComponent : public UPoseableMeshComponent
{
	GENERATED_BODY()

public:
	UZoomiesHairComponent();

	/** Call once, after the mesh is set. False if the mesh lacks the bones. */
	bool Follow(USkeletalMeshComponent* InFigure);
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	/** His own speed through the air, cm/s. */
	FVector Velocity = FVector::ZeroVector;
	FVector Up = FVector::UpVector;
	bool bAfoot = false;
	/** 1 under water. */
	double Wet = 0.0;
	/** Only two loose locks at the edges of the picture, for a camera at his eyes. */
	bool bLoose = false;

private:
	void BlowLocks(double DeltaTime);

	struct FImpl;
	TPimplPtr<FImpl> Impl;
	UPROPERTY(Transient) TObjectPtr<USkeletalMeshComponent> Figure;
};
