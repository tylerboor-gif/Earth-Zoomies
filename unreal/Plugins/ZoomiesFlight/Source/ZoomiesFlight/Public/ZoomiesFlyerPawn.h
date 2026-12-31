#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Pawn.h"
#include "ZoomiesFlyerPawn.generated.h"

class UCapsuleComponent;
class UZoomiesChaseCameraComponent;
class UZoomiesFlightComponent;
class UZoomiesImpactFxComponent;
class UZoomiesWaterFxComponent;

/** The player. Derive from it to add input, the character and his laser eyes. */
UCLASS()
class ZOOMIESFLIGHT_API AZoomiesFlyerPawn : public APawn
{
	GENERATED_BODY()

public:
	AZoomiesFlyerPawn();
	virtual void Tick(float DeltaSeconds) override;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Flyer") TObjectPtr<UCapsuleComponent> Capsule;
	/** Attach the character here, standing along Z and facing X, with its middle at the origin. It leans, banks and lies flat with him. */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Flyer") TObjectPtr<USceneComponent> Body;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Flyer") TObjectPtr<UZoomiesFlightComponent> Flight;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Flyer") TObjectPtr<UZoomiesChaseCameraComponent> Camera;
	/** Spray, wake and splashes. */
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Flyer") TObjectPtr<UZoomiesWaterFxComponent> Water;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Flyer") TObjectPtr<UZoomiesImpactFxComponent> Impact;

private:
	bool bTumbling = false;  // his body has begun to follow the view of the opening fall
};
