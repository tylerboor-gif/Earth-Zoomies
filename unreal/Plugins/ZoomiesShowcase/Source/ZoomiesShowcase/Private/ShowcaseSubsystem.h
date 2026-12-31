#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"

#include "ShowcaseSubsystem.generated.h"

class AShowcaseArea;
struct FShowcaseLayout;
struct FZoomiesSpot;

/** Tells the game that the test area exists, and loads it when the player sets off for it or comes near. */
UCLASS()
class UShowcaseSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool DoesSupportWorldType(const EWorldType::Type Type) const override { return Type == EWorldType::Game || Type == EWorldType::PIE; }
	virtual void OnWorldBeginPlay(UWorld& World) override;
	virtual void Deinitialize() override;
	virtual void Tick(float Seconds) override;
	virtual TStatId GetStatId() const override;

private:
	void Show(bool bShow);

	TSharedPtr<FShowcaseLayout> Layout;
	UPROPERTY()
	TObjectPtr<AShowcaseArea> Area;
	FDelegateHandle Trip, Moved;
	bool bHolding = false;
	double Look = 0.0;
};
