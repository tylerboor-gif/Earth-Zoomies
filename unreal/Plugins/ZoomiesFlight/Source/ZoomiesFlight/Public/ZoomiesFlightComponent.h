#pragma once

#include "CoreMinimal.h"
#include "Engine/HitResult.h"
#include "GameFramework/PawnMovementComponent.h"
#include "Templates/PimplPtr.h"
#include "ZoomiesFlightComponent.generated.h"

namespace zoomies { class Flight; }

UENUM(BlueprintType)
enum class EZoomiesMove : uint8 { Ground, Fall, Flight, Parachute, HeroLanding, Knockback, Skipping, Underwater, Swimming };

UENUM(BlueprintType)
enum class EZoomiesEvent : uint8
{
	TakeOff, Touchdown, HeroLanding, Scuff, WallHit, Knockback, Smash, Shove,
	Splash, ParachuteOpen, ParachuteCut, SonicBoom, HypersonicSurge, GroundShock, ThunderStart
};

/** What an animation, sound or display needs to know, refreshed every frame. */
USTRUCT(BlueprintType)
struct FZoomiesFlightState
{
	GENERATED_BODY()

	UPROPERTY(BlueprintReadOnly, Category = "Flight") EZoomiesMove Move = EZoomiesMove::Flight;
	/** Metres a second. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Speed = 0;
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Mach = 0;
	/** Metres from his boots to whatever is below. Very large if nothing is. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Clearance = 0;
	/** Metres above the sea. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double SeaHeight = 0;
	/** Degrees, right side down is positive. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Bank = 0;
	/** Slope of his travel in degrees. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Climb = 0;
	/** 0 upright, 1 stretched out along his travel. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Flat = 0;
	/** 1 flailing, 0 steady. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Clumsy = 0;
	/** The g he feels. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Load = 1;
	/** How far the parachute is open, 0 to 1. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Canopy = 0;
	/** Through a hero landing or knockback, 0 to 1. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Progress = 0;
	/** Metres his body hangs below his capsule, which stays on the water. 0 when dry. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double Depth = 0;
	/** Turn rate in degrees a second, right is positive. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double TurnRate = 0;
	UPROPERTY(BlueprintReadOnly, Category = "Flight") bool bBoosting = false;
	UPROPERTY(BlueprintReadOnly, Category = "Flight") bool bOverWater = false;
	UPROPERTY(BlueprintReadOnly, Category = "Flight") bool bOpeningFall = false;
	/** Held in the air because no ground has loaded below him. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") bool bWaiting = false;
	/** How long this hero landing or knockback lasts, in seconds. Progress runs over it. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") double HeldSeconds = 1;
	/** On his way down to a superhero landing he asked for. Move is still Flight. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") bool bDiving = false;
	/** In that dive, the last half second: he turns round, feet to the ground. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") bool bFeetDown = false;
	/** Something else moves him, see Carry. */
	UPROPERTY(BlueprintReadOnly, Category = "Flight") bool bCarried = false;
};

/** Location in the world, direction, speed in m/s and strength from 0 to 1. */
DECLARE_DYNAMIC_MULTICAST_DELEGATE_FiveParams(FZoomiesEventSignature, EZoomiesEvent, Event, FVector, Location, FVector, Direction, double, Speed, double, Strength);
/** A boom or hero landing reached this place. Pascals is the pressure one metre away; it fades with distance to the power 0.75. */
DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams(FZoomiesShockSignature, FVector, Location, double, RadiusCm, double, Pascals);
/** He burst through something. A signal for sound and camera: the breaking itself goes out as point damage. */
DECLARE_DYNAMIC_MULTICAST_DELEGATE_ThreeParams(FZoomiesSmashSignature, const FHitResult&, Hit, double, RadiusCm, FVector, Impulse);

enum class EZoomiesFooting : uint8;

/**
 * Moves a pawn as the flyer. The flight itself is in Core/, in plain C++; this class only feeds it
 * the world and the player's wishes, and passes on what it does to Unreal's physics.
 */
UCLASS(ClassGroup = Zoomies, meta = (BlueprintSpawnableComponent))
class ZOOMIESFLIGHT_API UZoomiesFlightComponent : public UPawnMovementComponent
{
	GENERATED_BODY()

public:
	UZoomiesFlightComponent();

	/** Any object that implements IZoomiesPlanet. Null for a flat world. */
	UFUNCTION(BlueprintCallable, Category = "Flight") void SetPlanet(UObject* InPlanet);
	/** What the planet says about the ground at this spot, see IZoomiesPlanet. */
	EZoomiesFooting GetFootingAt(const FVector& Location, const FVector& Out, FLinearColor& OutColor) const;
	/** The opening of the game: falling from here. The location is the middle of his body. */
	UFUNCTION(BlueprintCallable, Category = "Flight") void StartDrop(FVector Location, FVector Heading, double MetresPerSecond = 0);
	/**
	 * Takes him on a trip. Call it every frame before this component ticks: nothing else moves him then, until StartDrop
	 * or PlaceAt. Inside, from 0 to 1, slides the camera into his eyes, which is where StartDrop goes on.
	 */
	UFUNCTION(BlueprintCallable, Category = "Flight") void Carry(FVector Location, FVector VelocityCmPerSecond, double Inside = 0);
	/** Puts him somewhere at rest. Use this, not SetActorLocation: the flight keeps its own position. */
	UFUNCTION(BlueprintCallable, Category = "Flight") void PlaceAt(FVector Location, FVector Heading);
	/** Puts him in the air, already flying at this speed and looking along it. */
	UFUNCTION(BlueprintCallable, Category = "Flight") void Launch(FVector Location, FVector VelocityCmPerSecond);
	/**
	 * An upgrade by its name, until it is cleared: Times multiplies numbers of Project Settings, Zoomies Flight, by their names there,
	 * and Plus adds to them afterwards. The same name again replaces it.
	 */
	void SetUpgrade(FName Name, const TMap<FName, double>& Times, const TMap<FName, double>& Plus = {});
	UFUNCTION(BlueprintCallable, Category = "Flight") void ClearUpgrades();
	/** The world was moved by RebaseWorld, for whatever belongs to him but lies about in it. */
	TMulticastDelegate<void(const FTransform& OldToNew)> OnRebased;
	/** The world's origin or axes moved. Turns and moves everything he is doing, and the pawn. */
	void RebaseWorld(const FTransform& OldToNew);

	// The player's wishes. Held values stay until changed.
	/** Degrees, right and up. Adds up until the next frame. */
	UFUNCTION(BlueprintCallable, Category = "Flight|Input") void AddLook(double YawDegrees, double PitchDegrees);
	UFUNCTION(BlueprintCallable, Category = "Flight|Input") void SetMove(double Forward, double Right);
	/** Up is positive. Going from nothing to up is also the jump, and the way out of a parachute. */
	UFUNCTION(BlueprintCallable, Category = "Flight|Input") void SetRise(double Rise);
	UFUNCTION(BlueprintCallable, Category = "Flight|Input") void SetBoost(bool bOn);
	UFUNCTION(BlueprintCallable, Category = "Flight|Input") void SetBrake(bool bOn);
	/** Opens the parachute or cuts it away. Does nothing without one. */
	UFUNCTION(BlueprintCallable, Category = "Flight|Input") void PressParachute();
	/** Comes down hard for a superhero landing, from any height. From the ground he leaps up first. Pressed again, he calls it off. */
	UFUNCTION(BlueprintCallable, Category = "Flight|Input") void PressHeroLanding();
	/** The player's choice, at any time. The opening fall can't be ended without one. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Flight") bool bWearsParachute = false;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Flight") bool bParachuteOpensByItself = false;
	/** On a planet whose ground loads as he goes, wait in the air for it rather than fall through. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Flight") bool bWaitForGround = true;

	UFUNCTION(BlueprintPure, Category = "Flight") const FZoomiesFlightState& GetState() const { return State; }
	/** Where he is (cm) and how fast he is going (cm/s), for loading the world ahead of him. */
	UFUNCTION(BlueprintPure, Category = "Flight") void GetTravelForecast(FVector& Location, FVector& OutVelocity) const;
	/** The whole attitude of his body: heading, climb, bank, and lying flat at speed. For a model that stands along its own Z and faces its own X. */
	UFUNCTION(BlueprintPure, Category = "Flight") FQuat GetBodyRotation() const;
	/** Where the player is looking, whichever way he is flying. */
	UFUNCTION(BlueprintPure, Category = "Flight") FVector GetAim() const;
	/** Seconds he has flown. He gets steadier with practice, so keep this in a saved game. */
	UFUNCTION(BlueprintPure, Category = "Flight") double GetPractice() const;
	UFUNCTION(BlueprintCallable, Category = "Flight") void SetPractice(double Seconds);

	UPROPERTY(BlueprintAssignable, Category = "Flight") FZoomiesEventSignature OnFlightEvent;
	UPROPERTY(BlueprintAssignable, Category = "Flight") FZoomiesShockSignature OnShock;
	UPROPERTY(BlueprintAssignable, Category = "Flight") FZoomiesSmashSignature OnSmash;

	virtual void BeginPlay() override;
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	const zoomies::Flight& GetFlight() const;

private:
	struct FImpl;
	TPimplPtr<FImpl> Impl;

	UPROPERTY(Transient) FZoomiesFlightState State;

	void Tune();
	void Show();
	void PassOnEvents();
	void Shock(const FVector& Location, double Pascals);
	void Wake(double DeltaSeconds);
};
