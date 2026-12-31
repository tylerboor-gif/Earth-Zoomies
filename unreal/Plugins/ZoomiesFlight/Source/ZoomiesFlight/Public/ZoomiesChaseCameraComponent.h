#pragma once

#include "CoreMinimal.h"
#include "Camera/CameraComponent.h"
#include "Templates/PimplPtr.h"
#include "ZoomiesChaseCameraComponent.generated.h"

class UZoomiesFlightComponent;

/** The camera behind him, or in his own eyes. Put it on the same pawn as a UZoomiesFlightComponent. */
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
	/** From behind or through his own eyes. The opening fall is always the second, and landings are always seen from outside. */
	UFUNCTION(BlueprintCallable, Category = "Camera") void SetFirstPerson(bool bOn);
	UFUNCTION(BlueprintCallable, Category = "Camera") void ToggleView();
	/** Whether the picture is through his eyes at this moment, for whatever reason. */
	UFUNCTION(BlueprintPure, Category = "Camera") bool IsFirstPerson() const;
	/** 0 calm, 1 thrown about: how the opening fall looks from inside just now. 0 from outside. */
	UFUNCTION(BlueprintPure, Category = "Camera") double GetPanic() const;
	/** How much the view may tumble, shake and widen: 1 as meant, 0 not at all, 1.5 at most. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Camera") double Motion = 1;
	/** Degrees added to the width of the view. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Camera") double WiderBy = 0;

private:
	struct FImpl;
	TPimplPtr<FImpl> Impl;
	UPROPERTY(Transient) TObjectPtr<UZoomiesFlightComponent> Flight;
	/** Share of the full distance it sits at, less when a wall is in the way. */
	double Reach = 1;
};
