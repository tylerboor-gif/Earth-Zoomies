#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"

#include "ZoomiesShootingStars.generated.h"

class UStaticMeshComponent;

/** Shooting stars that come towards him while he waits above a place that is still being built. He can steer and catch them. */
UCLASS()
class AZoomiesShootingStars : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesShootingStars();

	/**
	 * Every frame. Frame: where he would be without steering, X the way the camera looks and Z up in the picture. Him: how far he has steered
	 * from there, in the same axes, in cm, and Eye the camera there. With bMore new ones come. Gives how many he has just caught.
	 */
	int32 Fly(float Seconds, const FTransform& Frame, const FVector& Him, const FVector& Eye, bool bMore);
	void Clear();

private:
	struct FStar
	{
		FVector At = FVector::ZeroVector;
		FVector Speed = FVector::ZeroVector;
		double Age = -1.0; // -1: none
		double Caught = -1.0; // seconds since he caught it
	};
	static constexpr int32 Most = 24;
	FStar Stars[Most];
	UPROPERTY() TArray<TObjectPtr<UStaticMeshComponent>> Looks;
	double Next = 0.0;
	int32 Sent = 0;
};
