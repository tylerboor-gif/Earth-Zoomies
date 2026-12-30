#include "ZoomiesFlyerPawn.h"

#include "Components/CapsuleComponent.h"
#include "ZoomiesChaseCameraComponent.h"
#include "ZoomiesFlightComponent.h"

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
}

void AZoomiesFlyerPawn::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	Body->SetWorldRotation(Flight->GetBodyRotation());
}
