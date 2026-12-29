#include "ZoomiesFlyer.h"

#include "Camera/CameraComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/GameInstance.h"
#include "Engine/HitResult.h"
#include "Engine/StaticMesh.h"
#include "EnhancedInputComponent.h"
#include "UObject/ConstructorHelpers.h"
#include "ZoomiesChaseCameraComponent.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesInput.h"
#include "ZoomiesLaserComponent.h"

namespace
{
	constexpr double LookDegrees = 1.2;        // Unreal has already scaled the mouse by 0.07
	constexpr double SpaceHeight = 9000000.0;  // metres
	constexpr double SpaceLat = 22.0;
	constexpr double WaitBelow = 1500.0;       // metres above the sea
}

AZoomiesFlyer::AZoomiesFlyer()
{
	SpaceCamera = CreateDefaultSubobject<UCameraComponent>(TEXT("SpaceCamera"));
	SpaceCamera->SetupAttachment(Capsule);
	SpaceCamera->SetUsingAbsoluteLocation(true);
	SpaceCamera->SetUsingAbsoluteRotation(true);
	SpaceCamera->SetFieldOfView(80.0f);

	Laser = CreateDefaultSubobject<UZoomiesLaserComponent>(TEXT("Laser"));

	// A stand-in out of Unreal's basic shapes, 1 m across each, until the character is here.
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Ball(TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	static ConstructorHelpers::FObjectFinder<UStaticMesh> Rod(TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	const auto Part = [this](const TCHAR* Name, UStaticMesh* Mesh, const FVector& At, const FVector& Size)
	{
		UStaticMeshComponent* Made = CreateDefaultSubobject<UStaticMeshComponent>(Name);
		Made->SetupAttachment(Body);
		Made->SetStaticMesh(Mesh);
		Made->SetRelativeLocation(At);
		Made->SetRelativeScale3D(Size);
		Made->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	};
	Part(TEXT("Head"), Ball.Object, FVector(0, 0, 76), FVector(0.21, 0.19, 0.27));
	Part(TEXT("Chest"), Rod.Object, FVector(0, 0, 32), FVector(0.24, 0.42, 0.56));
	Part(TEXT("LeftArm"), Rod.Object, FVector(0, -28, 28), FVector(0.11, 0.11, 0.62));
	Part(TEXT("RightArm"), Rod.Object, FVector(0, 28, 28), FVector(0.11, 0.11, 0.62));
	Part(TEXT("LeftLeg"), Rod.Object, FVector(0, -11, -44), FVector(0.16, 0.16, 0.92));
	Part(TEXT("RightLeg"), Rod.Object, FVector(0, 11, -44), FVector(0.16, 0.16, 0.92));
}

void AZoomiesFlyer::BeginPlay()
{
	Super::BeginPlay();
	Earth = UZoomiesEarth::Get(this);
	Earth->OnOriginMoved.AddUObject(this, &AZoomiesFlyer::FollowOrigin);
	Flight->SetPlanet(this);
	WatchFromSpace();
}

void AZoomiesFlyer::EndPlay(const EEndPlayReason::Type Reason)
{
	if (Earth) Earth->OnOriginMoved.RemoveAll(this);
	Super::EndPlay(Reason);
}

FVector AZoomiesFlyer::GetUpAt(const FVector& Location) const { return Earth->UpAt(Location); }
double AZoomiesFlyer::GetSeaHeightAt(const FVector& Location) const { return Earth->AltitudeAt(Location); }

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
	if (bFrozen) return;
	HoldForGround();
	Earth->KeepOriginNear(GetActorLocation());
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
