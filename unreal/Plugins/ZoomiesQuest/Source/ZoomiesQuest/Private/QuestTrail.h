#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "QuestThings.h"

#include "QuestTrail.generated.h"

/** The fire that follows the flyer once he has the flame of Zeus: a tail while he boosts, and a burst at a thunder start. */
UCLASS()
class UZoomiesQuestTrail : public UActorComponent
{
	GENERATED_BODY()

public:
	UZoomiesQuestTrail();
	/** Metres and metres a second. Burning from 0 to 1. */
	void Follow(const FVector& InAt, const FVector& InVelocity, double InBurning);
	/** A ring of light bursts from here, across the way he flies. */
	void Burst(const FVector& Way);
	/** The world's origin moved. */
	void Rebase(const FTransform& OldToNew);
	virtual void TickComponent(float Seconds, ELevelTick Kind, FActorComponentTickFunction* Function) override;
	virtual void BeginPlay() override;

private:
	struct FStep { FVector At; double Age; double Burning; };
	TArray<FStep> Steps; // the newest first
	QuestLook::FPart Tail;
	QuestLook::FPart Hoop;
	FVector At = FVector::ZeroVector;
	FVector Velocity = FVector::ZeroVector;
	FVector HoopAt = FVector::ZeroVector;
	double Burning = 0;
	double HoopAge = 1e9;
	bool bDrawn = false;
};
