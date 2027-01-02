#pragma once

#include "Components/SceneComponent.h"
#include "CoreMinimal.h"
#include "Templates/PimplPtr.h"

#include "ZoomiesCharacterComponent.generated.h"

class USkeletalMeshComponent;
class UZoomiesCharacterAnim;
class UZoomiesChaseCameraComponent;
class UZoomiesFlightComponent;
class UZoomiesHairComponent;
class UZoomiesPantsComponent;

/**
 * The flyer as you see him. Attach it to the flight pawn's Body; it stands him up, dresses him, and
 * shows the move that fits the pawn's flight. Without the assets of zoomiesflyer_setup.py it does nothing.
 */
UCLASS(ClassGroup = Zoomies, meta = (BlueprintSpawnableComponent))
class ZOOMIESFLYER_API UZoomiesCharacterComponent : public USceneComponent
{
	GENERATED_BODY()

public:
	UZoomiesCharacterComponent();

	virtual void BeginPlay() override;
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	/** False while the assets are missing. */
	UFUNCTION(BlueprintPure, Category = "Zoomies") bool IsReady() const { return Hair != nullptr; }

private:
	struct FImpl;
	TPimplPtr<FImpl> Impl;

	UPROPERTY(Transient) TObjectPtr<USkeletalMeshComponent> Figure;
	UPROPERTY(Transient) TObjectPtr<USkeletalMeshComponent> Clothes;
	UPROPERTY(Transient) TObjectPtr<UZoomiesHairComponent> Hair;
	UPROPERTY(Transient) TObjectPtr<UZoomiesPantsComponent> Pants;
	UPROPERTY(Transient) TObjectPtr<UZoomiesFlightComponent> Flight;

	UPROPERTY(Transient) TObjectPtr<UZoomiesChaseCameraComponent> Camera;
	/** Whether his head is out of the picture, because the camera is in it. */
	bool bOwnEyes = false;

	void ShowFace(double Seconds);
	void LookAhead(double Seconds, UZoomiesCharacterAnim& Anim) const;
	void SeeThroughHisEyes(bool bOn, bool bLocks);
};
