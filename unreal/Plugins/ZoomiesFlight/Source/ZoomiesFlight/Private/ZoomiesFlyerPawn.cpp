#include "ZoomiesFlyerPawn.h"

#include "Components/CapsuleComponent.h"
#include "ZoomiesChaseCameraComponent.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesWaterFxComponent.h"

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

	Water = CreateDefaultSubobject<UZoomiesWaterFxComponent>(TEXT("Water"));
	Water->SetupAttachment(Capsule);
}

void AZoomiesFlyerPawn::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	// In the water his capsule stays on the surface and only his body goes under.
	Body->SetWorldLocationAndRotation(Capsule->GetComponentLocation() - Capsule->GetUpVector() * (Flight->GetState().Depth * 100), Flight->GetBodyRotation());
}
