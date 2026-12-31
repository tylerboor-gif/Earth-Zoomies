#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "Templates/PimplPtr.h"

#include "ZoomiesLaserComponent.generated.h"

class UAudioComponent;
class UPointLightComponent;
class USkeletalMeshComponent;
class UStaticMeshComponent;

DECLARE_MULTICAST_DELEGATE_OneParam(FZoomiesLaserSwitched, bool /*bOn*/);

/**
 * Laser eyes. Add it to the flyer and call Toggle(). The beams leave the head's sockets
 * eye_l and eye_r and go where the player's camera looks, on foot and in the air.
 */
UCLASS(ClassGroup = (Zoomies), meta = (BlueprintSpawnableComponent))
class ZOOMIESLASER_API UZoomiesLaserComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UZoomiesLaserComponent();

	UFUNCTION(BlueprintCallable, Category = "Laser")
	void Toggle() { SetOn(!bOn); }
	UFUNCTION(BlueprintCallable, Category = "Laser")
	void SetOn(bool bNowOn);
	UFUNCTION(BlueprintPure, Category = "Laser")
	bool IsOn() const { return bOn; }
	/** For menus. The beam stays in sight but burns nothing and makes no sound; afterwards it goes on as it was. */
	UFUNCTION(BlueprintCallable, Category = "Laser")
	void SetPaused(bool bNowPaused);

	/** True at a good moment to tell the player about the laser: they have never used it, and something that breaks has been in view for a second. */
	bool WantsHint() const { return bHint; }

	FZoomiesLaserSwitched OnSwitched;

	/** How far the beams reach, in centimetres. */
	UPROPERTY(EditAnywhere, Category = "Laser")
	float Reach = 300000.f;

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	void MakeParts();
	void LookForHint(float DeltaTime);
	void FindEyes(const FVector& Forward, FVector& Left, FVector& Right) const;
	void DrawBeam(int32 Eye, const FVector& From, const FVector& To, float Time);
	USkeletalMeshComponent* FindFace() const;

	UPROPERTY(Transient) TArray<TObjectPtr<UStaticMeshComponent>> Cores;
	UPROPERTY(Transient) TArray<TObjectPtr<UStaticMeshComponent>> Halos;
	UPROPERTY(Transient) TObjectPtr<UStaticMeshComponent> Flare; // where the beam lands
	UPROPERTY(Transient) TObjectPtr<UPointLightComponent> ImpactLight;
	UPROPERTY(Transient) TObjectPtr<UPointLightComponent> EyeLight;
	UPROPERTY(Transient) TObjectPtr<UAudioComponent> Hum;
	UPROPERTY(Transient) TObjectPtr<UAudioComponent> Sizzle;

	TPimplPtr<struct FZoomiesLaserMind> Mind;
	bool bOn = false;
	bool bPaused = false;
	bool bHint = false;
	float HintWait = 0.f;
	float HintSeen = 0.f;
	float Loud = -1.f;
	FRotator LastLook = FRotator::ZeroRotator;
	FVector LastEye = FVector::ZeroVector; // from him
	float Glow = 0.f; // rises and fades, so switching isn't abrupt
};
