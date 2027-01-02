#pragma once

#include "CoreMinimal.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesFlyerPawn.h"
#include "ZoomiesPlanet.h"

#include "ZoomiesFlyer.generated.h"

class UCameraComponent;
class UZoomiesCharacterComponent;
class UZoomiesEarth;
class UZoomiesFlightSound;
class UZoomiesLaserComponent;
class UZoomiesPortals;
class UZoomiesTerrain;
struct FZoomiesImpact;
struct FZoomiesPassage;

/** The flyer of ZoomiesFlight on the real Earth, with the player's controls. */
UCLASS()
class AZoomiesFlyer : public AZoomiesFlyerPawn, public IZoomiesPlanet
{
	GENERATED_BODY()

public:
	AZoomiesFlyer();

	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
	virtual void Tick(float Seconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* Component) override;

	virtual FVector GetUpAt(const FVector& Location) const override;
	virtual double GetSeaHeightAt(const FVector& Location) const override;
	virtual bool GetWaterAt(const FVector& Location, double& OutAbove, double& OutShore) const override;
	virtual EZoomiesFooting GetFootingAt(const FVector& Location, const FVector& Out, FLinearColor& OutColor) const override;

	/** Shows the Earth from space, turning slowly, behind the title. */
	void WatchFromSpace();
	/** The first fall: towards the ground from here, looking that way. Out of a trip that ended in his own eyes, the picture goes on without a cut. */
	void StartDrop(const FVector& From, const FVector& Heading, double MetresPerSecond = 0.0);
	/** Moves him on a trip, every frame, until StartDrop or HoverAt. In cm and cm a second. Inside, 0 to 1, slides the view into his eyes. */
	void Carry(const FVector& Location, const FVector& Velocity, double Inside);
	/** Hangs in the air here, looking that way, until the player flies. */
	void HoverAt(const FVector& From, const FVector& Heading);
	/** Through a gate to a wonder, or back. */
	void PassThrough(const FZoomiesPassage& Passage);
	void SetFrozen(bool bInFrozen);
	/** True while the fall is held up because no ground has loaded below. */
	bool IsWaiting() const { return Flight->GetState().bWaiting; }

private:
	UFUNCTION() void HearEvent(EZoomiesEvent Event, FVector Location, FVector Direction, double Speed, double Strength);
	void FollowOrigin(const FTransform& OldToNew);
	void TurnInSpace(double Seconds);
	void LookForWater() const;
	/** He rams things at full speed: where did he last break into a building? */
	void HearStruck(const FZoomiesImpact& Impact);
	void Follow(FName Setting);
	/** Out of whatever he is stuck in, into a hover above it. */
	void Recover();
	void ShowFlight(bool bShow);
	/** Whether the laser burns only while its key is down. */
	bool HoldsLaser() const;

	FVector BrokeIn = FVector::ZeroVector;
	double BrokeInTime = -1000;

	UPROPERTY(VisibleAnywhere, Category = "Zoomies") TObjectPtr<UCameraComponent> SpaceCamera;
	UPROPERTY(VisibleAnywhere, Category = "Zoomies") TObjectPtr<UZoomiesCharacterComponent> Character;
	UPROPERTY(VisibleAnywhere, Category = "Zoomies") TObjectPtr<UZoomiesLaserComponent> Laser;
	UPROPERTY(VisibleAnywhere, Category = "Zoomies") TObjectPtr<UZoomiesFlightSound> Sound;
	UPROPERTY() TObjectPtr<UZoomiesEarth> Earth;
	UPROPERTY() TObjectPtr<UZoomiesPortals> Portals;
	UPROPERTY() TObjectPtr<UZoomiesTerrain> Terrain;

	bool bInSpace = true;
	bool bFrozen = false;
	double SpaceLon = 0.0;
};
