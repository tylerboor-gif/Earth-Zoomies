#include "ZoomiesFlyer.h"

#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Engine/GameInstance.h"
#include "Engine/HitResult.h"
#include "EnhancedInputComponent.h"
#include "ZoomiesCharacterComponent.h"
#include "ZoomiesChaseCameraComponent.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesInput.h"
#include "ZoomiesLaserComponent.h"
#include "ZoomiesMusic.h"
#include "ZoomiesPortals.h"

namespace
{
	constexpr double LookDegrees = 1.2;        // Unreal has already scaled the mouse by 0.07
	constexpr double SpaceHeight = 9000000.0;  // metres
	constexpr double SpaceLat = 22.0;
	constexpr double WaitBelow = 1500.0;       // metres above the sea
	constexpr double GateSpeed = 90.0;         // metres a second; any faster, and he would cross a wonder in a blink
}

AZoomiesFlyer::AZoomiesFlyer()
{
	SpaceCamera = CreateDefaultSubobject<UCameraComponent>(TEXT("SpaceCamera"));
	SpaceCamera->SetupAttachment(Capsule);
	SpaceCamera->SetUsingAbsoluteLocation(true);
	SpaceCamera->SetUsingAbsoluteRotation(true);
	SpaceCamera->SetFieldOfView(80.0f);

	Laser = CreateDefaultSubobject<UZoomiesLaserComponent>(TEXT("Laser"));

	Character = CreateDefaultSubobject<UZoomiesCharacterComponent>(TEXT("Character"));
	Character->SetupAttachment(Body);
}

void AZoomiesFlyer::BeginPlay()
{
	Super::BeginPlay();
	Earth = UZoomiesEarth::Get(this);
	Earth->OnOriginMoved.AddUObject(this, &AZoomiesFlyer::FollowOrigin);
	Portals = UZoomiesPortals::Get(this);
	Flight->SetPlanet(this);
	Flight->OnFlightEvent.AddUniqueDynamic(this, &AZoomiesFlyer::HearEvent);
	WatchFromSpace();
}

void AZoomiesFlyer::EndPlay(const EEndPlayReason::Type Reason)
{
	if (Earth) Earth->OnOriginMoved.RemoveAll(this);
	Super::EndPlay(Reason);
}

// A wonder is a flat world of its own, far from the Earth's surface.
FVector AZoomiesFlyer::GetUpAt(const FVector& Location) const
{
	return Portals && Portals->IsInside() ? FVector::UpVector : Earth->UpAt(Location);
}

double AZoomiesFlyer::GetSeaHeightAt(const FVector& Location) const
{
	return Portals && Portals->IsInside() ? Portals->HeightInside(Location) : Earth->AltitudeAt(Location);
}

void AZoomiesFlyer::SetupPlayerInputComponent(UInputComponent* Component)
{
	Super::SetupPlayerInputComponent(Component);

	const UZoomiesInput* Actions = GetGameInstance()->GetSubsystem<UZoomiesInput>();
	UEnhancedInputComponent* Input = Cast<UEnhancedInputComponent>(Component);
	if (!Actions || !Input)
	{
		UE_LOG(LogZoomies, Error, TEXT("The controls did not start. Check DefaultInput.ini."));
		return;
	}

	// Enhanced Input calls Completed when a key goes up, with a value of nothing.
	const auto Hold = [Actions, Input](FName Name, auto Set)
	{
		Input->BindActionValueLambda(Actions->Find(Name), ETriggerEvent::Triggered, Set);
		Input->BindActionValueLambda(Actions->Find(Name), ETriggerEvent::Completed, Set);
	};
	Hold(ZoomiesActions::Move, [this](const FInputActionValue& Value)
	{
		const FVector2D Way = Value.Get<FVector2D>();
		Flight->SetMove(Way.Y, Way.X);
	});
	Hold(ZoomiesActions::Rise, [this](const FInputActionValue& Value) { Flight->SetRise(Value.Get<float>()); });
	Hold(ZoomiesActions::Boost, [this](const FInputActionValue& Value) { Flight->SetBoost(Value.Get<bool>()); });
	Hold(ZoomiesActions::Brake, [this](const FInputActionValue& Value) { Flight->SetBrake(Value.Get<bool>()); });
	Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Look), ETriggerEvent::Triggered, [this](const FInputActionValue& Value)
	{
		if (bInSpace || bFrozen) return;
		const FVector2D Turn = Value.Get<FVector2D>() * LookDegrees;
		Flight->AddLook(Turn.X, Turn.Y);
	});
	Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Parachute), ETriggerEvent::Started, [this](const FInputActionValue&)
	{
		if (!bInSpace && !bFrozen) Flight->PressParachute();
	});
	Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Laser), ETriggerEvent::Started, [this](const FInputActionValue&)
	{
		if (!bInSpace && !bFrozen) Laser->Toggle();
	});
}

void AZoomiesFlyer::ShowFlight(bool bShow)
{
	bInSpace = !bShow;
	Body->SetVisibility(bShow, true);
	Camera->SetActive(bShow);
	SpaceCamera->SetActive(!bShow);
	SetFrozen(false);
}

void AZoomiesFlyer::SetFrozen(bool bInFrozen)
{
	bFrozen = bInFrozen;
	Flight->SetComponentTickEnabled(!bInSpace && !bFrozen && !bWaiting);
}

void AZoomiesFlyer::WatchFromSpace()
{
	// The player may be ready before the flyer is. BeginPlay asks again.
	if (!Earth) return;
	bWaiting = false;
	ShowFlight(false);
	Laser->SetOn(false);
	SpaceLon = Earth->GetOrigin().Lon;
	TurnInSpace(0.0);
}

void AZoomiesFlyer::StartDrop(const FVector& From)
{
	bWaiting = false;
	ShowFlight(true);
	Flight->StartDrop(From, -FVector::YAxisVector);
	Camera->Reset();
}

void AZoomiesFlyer::HoverAt(const FVector& From, const FVector& Heading)
{
	bWaiting = false;
	ShowFlight(true);
	Flight->PlaceAt(From, Heading);
	Camera->Reset();
}

void AZoomiesFlyer::PassThrough(const FZoomiesPassage& Passage)
{
	const FZoomiesFlightState& State = Flight->GetState();
	if (State.Speed > GateSpeed || State.bOpeningFall) Flight->PlaceAt(Passage.To, Passage.Heading);
	else Flight->RebaseWorld(Passage.OldToNew);
	Camera->Reset();
	bWaiting = false;
	SetFrozen(bFrozen);
}

void AZoomiesFlyer::FollowOrigin(const FTransform& OldToNew)
{
	Flight->RebaseWorld(OldToNew);
	Camera->Reset();
}

void AZoomiesFlyer::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if (bInSpace)
	{
		TurnInSpace(Seconds);
		return;
	}
	if (UZoomiesMusic* Music = UZoomiesMusic::Get(this)) Music->SetSubmerged(Flight->GetState().Move == EZoomiesMove::Underwater);
	if (bFrozen) return;
	if (Portals && Portals->IsInside()) return;
	HoldForGround();
	Earth->KeepOriginNear(GetActorLocation());
}

void AZoomiesFlyer::HearEvent(EZoomiesEvent Event, FVector, FVector, double, double Strength)
{
	const bool bLoud = Event == EZoomiesEvent::SonicBoom || Event == EZoomiesEvent::HypersonicSurge
		|| Event == EZoomiesEvent::HeroLanding || Event == EZoomiesEvent::Knockback || Event == EZoomiesEvent::Smash;
	UZoomiesMusic* Music = bLoud ? UZoomiesMusic::Get(this) : nullptr;
	if (Music) Music->Duck(static_cast<float>(Strength));
}

/** Stops in the air while the map below has not arrived, instead of falling through it. */
void AZoomiesFlyer::HoldForGround()
{
	FHitResult Below;
	const bool bMissing = GetSeaHeightAt(GetActorLocation()) < WaitBelow && !Earth->FindGround(GetActorLocation(), Below, this);
	if (bMissing == bWaiting) return;
	bWaiting = bMissing;
	SetFrozen(bFrozen);
}

void AZoomiesFlyer::TurnInSpace(double Seconds)
{
	SpaceLon = FMath::Fmod(SpaceLon + Seconds * 1.2 + 540.0, 360.0) - 180.0;
	const FVector At = Earth->GeoToWorld(SpaceLon, SpaceLat, SpaceHeight);
	const FVector North = (Earth->GeoToWorld(SpaceLon, SpaceLat + 0.1, SpaceHeight) - At).GetSafeNormal();
	// A little to the left of straight down, so that the Earth sits right of the menu.
	const FVector Forward = FQuat(North, FMath::DegreesToRadians(-17.0)).RotateVector(-Earth->UpAt(At));
	SpaceCamera->SetWorldLocationAndRotation(At, FRotationMatrix::MakeFromXZ(Forward, North).ToQuat());
}
