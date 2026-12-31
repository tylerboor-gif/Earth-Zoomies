#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"

#include "ZoomiesTrip.generated.h"

class AZoomiesFlyer;
class AZoomiesGlobe;
class APlayerController;
class UZoomiesPortals;
class UZoomiesStage;
struct FZoomiesPassage;
struct FZoomiesSpot;

/**
 * Takes the flyer from one place on Earth to another: from the welcome screen, out of a flight, or through the gate of
 * a wonder. Part of AZoomiesPlayer. Starts whenever someone tells UZoomiesStage to Go.
 */
UCLASS()
class UZoomiesTrip : public UActorComponent
{
	GENERATED_BODY()

public:
	UZoomiesTrip();

	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
	virtual void TickComponent(float Seconds, ELevelTick Type, FActorComponentTickFunction* Function) override;

	AZoomiesGlobe* GetGlobe() const { return Globe; }

	/** Hovers in front of the gate to a wonder. */
	void VisitWonder(int32 Visit);
	/** Loads the ground again after the Google key has changed. */
	void ReloadGround();

private:
	void Begin(const FZoomiesSpot& Spot);
	void StartFall(double Lon, double Lat, TOptional<double> GroundHeight);
	void PassThrough(const FZoomiesPassage& Passage);
	/** Back on the Earth, wherever he was. */
	void ComeHome();
	APlayerController* Player() const;
	AZoomiesFlyer* Flyer() const;

	UPROPERTY() TObjectPtr<AZoomiesGlobe> Globe;
	UPROPERTY() TObjectPtr<UZoomiesStage> Stage;
	FTimerHandle GivingUp;
	int32 Asked = 0; // counts trips, so that a late answer to an older one is ignored
	double Patience = 0; // until then, in the game's seconds, a trip waits for Unreal's shaders and for whoever holds it
	bool bFinding = false;
};
