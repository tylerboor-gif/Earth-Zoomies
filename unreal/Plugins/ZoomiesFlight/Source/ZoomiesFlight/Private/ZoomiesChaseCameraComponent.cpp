#include "ZoomiesChaseCameraComponent.h"

#include "Engine/World.h"
#include "GameFramework/Actor.h"

#include "../Core/ChaseCamera.h"
#include "ZoomiesFlightComponent.h"

struct UZoomiesChaseCameraComponent::FImpl
{
	zoomies::ChaseCamera Camera;
};

UZoomiesChaseCameraComponent::UZoomiesChaseCameraComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
	bUsePawnControlRotation = false;
	Impl = MakePimpl<FImpl>();
}

void UZoomiesChaseCameraComponent::BeginPlay()
{
	Super::BeginPlay();
	Flight = GetOwner()->FindComponentByClass<UZoomiesFlightComponent>();
	if (Flight) AddTickPrerequisiteComponent(Flight);
}

void UZoomiesChaseCameraComponent::Reset()
{
	Impl->Camera.reset();
	Reach = 1;
}

void UZoomiesChaseCameraComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!Flight) return;
	const zoomies::CameraShot Shot = Impl->Camera.frame(Flight->GetFlight(), DeltaTime);
	const FVector Pivot = FVector(Shot.pivot.x, Shot.pivot.y, Shot.pivot.z) * 100;
	const FVector Eye = FVector(Shot.eye.x, Shot.eye.y, Shot.eye.z) * 100;

	// In quickly when something is in the way, out again slowly.
	FHitResult Hit;
	const bool bBlocked = GetWorld()->SweepSingleByChannel(Hit, Pivot, Eye, FQuat::Identity, ECC_Camera, FCollisionShape::MakeSphere(15),
		FCollisionQueryParams(SCENE_QUERY_STAT(ZoomiesCamera), false, GetOwner()));
	const double Room = bBlocked && !Hit.bStartPenetrating ? Hit.Time : 1;
	Reach = Room < Reach ? Room : Reach + (Room - Reach) * (1 - FMath::Exp(-4.0 * DeltaTime));

	SetWorldLocationAndRotation(FMath::Lerp(Pivot, Eye, Reach),
		FRotationMatrix::MakeFromXZ(FVector(Shot.look.x, Shot.look.y, Shot.look.z), FVector(Shot.up.x, Shot.up.y, Shot.up.z)).ToQuat());
	SetFieldOfView(static_cast<float>(Shot.view));
}
