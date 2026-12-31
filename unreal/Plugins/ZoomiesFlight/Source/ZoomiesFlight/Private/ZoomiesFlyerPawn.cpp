#include "ZoomiesFlyerPawn.h"

#include "Components/CapsuleComponent.h"
#include "ZoomiesChaseCameraComponent.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesImpactFxComponent.h"
#include "ZoomiesWaterFxComponent.h"

namespace
{
	const FVector EyesInBody(10, 0, 70);  // cm from his middle, standing
}

AZoomiesFlyerPawn::AZoomiesFlyerPawn()
{
	PrimaryActorTick.bCanEverTick = true;
	bUseControllerRotationYaw = false;

	Capsule = CreateDefaultSubobject<UCapsuleComponent>(TEXT("Capsule"));
	Capsule->InitCapsuleSize(35, 92);
	Capsule->SetCollisionProfileName(TEXT("Pawn"));
	// Seen by lasers and sweeps, but not pushed about by the physics: the flight model does all the pushing,
	// with real momentum, and two of them at it would fight.
	Capsule->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
	Capsule->SetShouldUpdatePhysicsVolume(false);
	RootComponent = Capsule;

	Body = CreateDefaultSubobject<USceneComponent>(TEXT("Body"));
	Body->SetupAttachment(Capsule);

	Flight = CreateDefaultSubobject<UZoomiesFlightComponent>(TEXT("Flight"));
	Flight->SetUpdatedComponent(Capsule);

	Camera = CreateDefaultSubobject<UZoomiesChaseCameraComponent>(TEXT("Camera"));
	Camera->SetupAttachment(Capsule);
	AddTickPrerequisiteComponent(Flight);
	AddTickPrerequisiteComponent(Camera);

	Water = CreateDefaultSubobject<UZoomiesWaterFxComponent>(TEXT("Water"));
	Water->SetupAttachment(Capsule);
	Impact = CreateDefaultSubobject<UZoomiesImpactFxComponent>(TEXT("Impact"));
	Impact->SetupAttachment(Capsule);
}

void AZoomiesFlyerPawn::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	if (Flight->GetState().bOpeningFall && Camera->IsFirstPerson())
	{
		// The view does the tumbling, and his body goes with it, a little behind: what he sees of himself is his own arms and legs.
		const FQuat Seen = Camera->GetComponentQuat();
		const FQuat Now = bTumbling || Body->GetComponentQuat().AngularDistance(Seen) < 1.6 ? FQuat::Slerp(Body->GetComponentQuat(), Seen, 1 - FMath::Exp(-10 * DeltaSeconds)) : Seen;
		bTumbling = true;
		Body->SetWorldLocationAndRotation(Camera->GetComponentLocation() - Now.RotateVector(EyesInBody), Now.GetNormalized());
		return;
	}
	bTumbling = false;
	// In the water his capsule stays on the surface and only his body goes under.
	Body->SetWorldLocationAndRotation(Capsule->GetComponentLocation() - Capsule->GetUpVector() * (Flight->GetState().Depth * 100), Flight->GetBodyRotation());
}
