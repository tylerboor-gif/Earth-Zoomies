#pragma once

#include "CoreMinimal.h"
#include "Camera/CameraComponent.h"
#include "Templates/PimplPtr.h"
#include "ZoomiesChaseCameraComponent.generated.h"

class UZoomiesFlightComponent;

/** The camera behind him. Put it on the same pawn as a UZoomiesFlightComponent. */
UCLASS(ClassGroup = Zoomies, meta = (BlueprintSpawnableComponent))
class ZOOMIESFLIGHT_API UZoomiesChaseCameraComponent : public UCameraComponent
{
	GENERATED_BODY()

public:
	UZoomiesChaseCameraComponent();
	virtual void BeginPlay() override;
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
	/** Forget where it was, after moving him somewhere else. */
	UFUNCTION(BlueprintCallable, Category = "Camera") void Reset();

private:
	struct FImpl;
	TPimplPtr<FImpl> Impl;
	UPROPERTY(Transient) TObjectPtr<UZoomiesFlightComponent> Flight;
	/** Share of the full distance it sits at, less when a wall is in the way. */
	double Reach = 1;
};
