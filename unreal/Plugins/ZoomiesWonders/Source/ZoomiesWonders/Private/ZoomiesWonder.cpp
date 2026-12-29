#include "ZoomiesWonder.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SceneComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/StaticMesh.h"

AZoomiesWonder::AZoomiesWonder()
{
	PrimaryActorTick.bCanEverTick = false;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Middle"));
	RootComponent->SetMobility(EComponentMobility::Static);
}

UInstancedStaticMeshComponent* AZoomiesWonder::AddPart(FName PartName, UStaticMesh* Mesh, const TArray<FTransform>& Places, const TArray<FLinearColor>& Tints, bool bSolid)
{
	if (!Mesh || Places.IsEmpty())
	{
		return nullptr;
	}

	UInstancedStaticMeshComponent* Part = NewObject<UInstancedStaticMeshComponent>(this, PartName, RF_Transactional);
	Part->SetMobility(EComponentMobility::Static);
	Part->SetupAttachment(RootComponent);
	Part->SetStaticMesh(Mesh);
	Part->SetCollisionProfileName(bSolid ? UCollisionProfile::BlockAll_ProfileName : UCollisionProfile::NoCollision_ProfileName);

	const bool bTinted = Tints.Num() == Places.Num();
	if (bTinted)
	{
		Part->SetNumCustomDataFloats(3);
	}
	AddInstanceComponent(Part);
	Part->RegisterComponent();
	Part->AddInstances(Places, false);
	if (bTinted)
	{
		for (int32 Index = 0; Index < Tints.Num(); ++Index)
		{
			const float Tint[3] = { Tints[Index].R, Tints[Index].G, Tints[Index].B };
			Part->SetCustomData(Index, MakeArrayView(Tint, 3), false);
		}
	}
	Part->MarkRenderStateDirty();
	return Part;
}
