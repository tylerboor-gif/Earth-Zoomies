#include "ZoomiesChaseCameraComponent.h"

#include "Camera/PlayerCameraManager.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "Kismet/GameplayStatics.h"

#include "../Core/EyeCamera.h"
#include "ZoomiesFlightComponent.h"

struct UZoomiesChaseCameraComponent::FImpl
{
	zoomies::Views Views;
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
	Impl->Views.reset();
	Reach = 1;
}

void UZoomiesChaseCameraComponent::SetFirstPerson(bool bOn) { Impl->Views.chosen = bOn; }
void UZoomiesChaseCameraComponent::ToggleView() { Impl->Views.chosen = !Impl->Views.chosen; }
bool UZoomiesChaseCameraComponent::IsFirstPerson() const { return Impl->Views.firstPerson(); }
double UZoomiesChaseCameraComponent::GetPanic() const { return Impl->Views.panic(); }

void UZoomiesChaseCameraComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!Flight) return;
	const zoomies::CameraShot Shot = Impl->Views.frame(Flight->GetFlight(), DeltaTime, FMath::Clamp(Motion, 0.0, 1.0));
	const FVector Pivot = FVector(Shot.pivot.x, Shot.pivot.y, Shot.pivot.z) * 100;
	const FVector Eye = FVector(Shot.eye.x, Shot.eye.y, Shot.eye.z) * 100;

	if (Impl->Views.cut())
	{
		Reach = 1;
		// Nothing of the last picture belongs in this one.
		APlayerCameraManager* Manager = IsActive() ? UGameplayStatics::GetPlayerCameraManager(this, 0) : nullptr;
		if (Manager) Manager->SetGameCameraCutThisFrame();
	}

	// In quickly when something is in the way, out again slowly.
	FHitResult Hit;
	const bool bBlocked = GetWorld()->SweepSingleByChannel(Hit, Pivot, Eye, FQuat::Identity, ECC_Camera, FCollisionShape::MakeSphere(IsFirstPerson() ? 11 : 15),
		FCollisionQueryParams(SCENE_QUERY_STAT(ZoomiesCamera), false, GetOwner()));
	const double Room = bBlocked && !Hit.bStartPenetrating ? Hit.Time : 1;
	Reach = Room < Reach ? Room : Reach + (Room - Reach) * (1 - FMath::Exp(-4.0 * DeltaTime));

	SetWorldLocationAndRotation(FMath::Lerp(Pivot, Eye, Reach),
		FRotationMatrix::MakeFromXZ(FVector(Shot.look.x, Shot.look.y, Shot.look.z), FVector(Shot.up.x, Shot.up.y, Shot.up.z)).ToQuat());
	SetFieldOfView(static_cast<float>(FMath::Clamp(Shot.view + WiderBy, 40.0, 130.0)));
}
