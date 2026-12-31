#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "TripPath.h"

#include "ZoomiesTrip.generated.h"

class AZoomiesFlyer;
class AZoomiesGlobe;
class ACameraActor;
class APlayerController;
class UZoomiesPortals;
class UZoomiesStage;
struct FZoomiesPassage;
struct FZoomiesSpot;

/**
 * Takes the flyer from one place on Earth to another: from the welcome screen, out of a flight, or through the gate of
 * a wonder. Part of AZoomiesPlayer. Starts whenever someone tells UZoomiesStage to Go.
 *
 * There is no loading screen. He shoots up out of the air, the globe turns below him, and he plunges into the new place;
 * while its homes are built he circles high above it. TripPath.h has the way, the flyer has the camera.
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
	/** Ends whatever trip is under way, without a landing. */
	void Forget();
	/** The welcome screen's globe melts into a picture of the real one that stands still. */
	void ShowOpening(double Lon, double Lat);
	/** Above the air, where nobody sees it: the world's middle moves to the place, and the homes and the ground are asked for. */
	void Arrive();
	/** Whether everything that he should see down there is. */
	bool IsReady(double Seconds);
	void Travel(float Seconds);
	void Tell() const;
	void StartFall();
	void PassThrough(const FZoomiesPassage& Passage);
	/** Back on the Earth, wherever he was. */
	void ComeHome();
	APlayerController* Player() const;
	AZoomiesFlyer* Flyer() const;

	UPROPERTY() TObjectPtr<AZoomiesGlobe> Globe;
	UPROPERTY() TObjectPtr<UZoomiesStage> Stage;
	UPROPERTY() TObjectPtr<ACameraActor> Opening;
	FTripPath Path;
	bool bTravels = false;
	bool bArrived = false;
	/** Seconds that the opening picture has stood still, or -1 once he moves. */
	double Still = -1.0;
	/** Metres above the ellipsoid, once the ground has been found. */
	TOptional<double> Ground;
	double Waited = 0.0; // seconds since he asked for the ground
	double Found = 0.0; // seconds since it was found
	double NextLook = 0.0;
	bool bNear = false; // the ground around the landing place is sharp
	/** For the log: after how many seconds each thing was there that he waited for. */
	bool bHeightKnown = false;
	TSet<FName> Held;
	FString Parts;
};
