#include "ZoomiesBreakable.h"

#include "Components/PrimitiveComponent.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "Modules/ModuleManager.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, ZoomiesBreak);

const FName UZoomiesBreakableComponent::Tag(TEXT("ZoomiesBreakable"));

UZoomiesBreakEvents* UZoomiesBreakEvents::Get(const UObject* WorldContext)
{
	const UWorld* World = WorldContext ? WorldContext->GetWorld() : nullptr;
	return World ? World->GetSubsystem<UZoomiesBreakEvents>() : nullptr;
}

void UZoomiesBreakableComponent::BeginPlay()
{
	Super::BeginPlay();
	if (AActor* Owner = GetOwner())
	{
		Owner->OnTakePointDamage.AddUniqueDynamic(this, &UZoomiesBreakableComponent::HandlePoint);
		Owner->OnTakeRadialDamage.AddUniqueDynamic(this, &UZoomiesBreakableComponent::HandleRadial);
	}
}

void UZoomiesBreakableComponent::HandlePoint(AActor* DamagedActor, float Damage, AController* InstigatedBy, FVector HitLocation, UPrimitiveComponent* HitComponent, FName BoneName, FVector ShotFromDirection, const UDamageType* DamageType, AActor* DamageCauser)
{
	UZoomiesBreakEvents* Events = UZoomiesBreakEvents::Get(this);
	if (!Events)
	{
		return;
	}
	FZoomiesImpact Impact;
	Impact.Actor = DamagedActor;
	Impact.Causer = DamageCauser;
	Impact.Direction = ShotFromDirection.GetSafeNormal();
	Impact.Kilojoules = Damage;
	// This event carries no normal and no face, so find them again with a short trace.
	const FVector Reach = Impact.Direction * 200.0;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesImpact), true);
	Params.bReturnFaceIndex = true;
	if (!HitComponent || !HitComponent->LineTraceComponent(Impact.Hit, HitLocation - Reach, HitLocation + Reach, Params))
	{
		Impact.Hit = FHitResult(DamagedActor, HitComponent, HitLocation, -Impact.Direction);
	}
	Events->OnStruck.Broadcast(Impact);
}

void UZoomiesBreakableComponent::HandleRadial(AActor* DamagedActor, float Damage, const UDamageType* DamageType, FVector Origin, const FHitResult& HitInfo, AController* InstigatedBy, AActor* DamageCauser)
{
	UZoomiesBreakEvents* Events = UZoomiesBreakEvents::Get(this);
	if (!Events)
	{
		return;
	}
	FZoomiesImpact Impact;
	Impact.Actor = DamagedActor;
	Impact.Causer = DamageCauser;
	Impact.Hit = HitInfo;
	Impact.Direction = (HitInfo.ImpactPoint - Origin).GetSafeNormal();
	Impact.Kilojoules = Damage;
	Impact.bRadial = true;
	Events->OnStruck.Broadcast(Impact);
}
