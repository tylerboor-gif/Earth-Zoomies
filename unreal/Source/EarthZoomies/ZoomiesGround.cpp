#include "ZoomiesGround.h"

#include "Cesium3DTilesSelection/Tileset.h"
#include "CesiumLoadedTile.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/World.h"
#include "HAL/IConsoleManager.h"
#include "Materials/MaterialParameterCollection.h"
#include "Materials/MaterialParameterCollectionInstance.h"
#include "ZoomiesWork.h"

void AZoomiesGround::BeginPlay()
{
	SetLifecycleEventReceiver(this);
	Super::BeginPlay();
}

void AZoomiesGround::OnTileMeshPrimitiveLoaded(ICesiumLoadedTilePrimitive& Primitive)
{
	// The fine shade where things touch takes the flat triangles of far slopes for edges, and draws them as scales.
	UStaticMeshComponent& Mesh = Primitive.GetMeshComponent();
	Mesh.bCastContactShadow = false;
	Mesh.MarkRenderStateDirty();
}

void AZoomiesGround::Tick(float Seconds)
{
	FZoomiesWork Doing(TEXT("Cesium's ground"));
	// Cesium makes its inner ground anew whenever a setting changes, always with 5 ms, so say it every time.
	if (Cesium3DTilesSelection::Tileset* Tiles = GetTileset())
	{
		const double Limit = FMath::Max(Allowed, FMath::Min(Seconds, 0.1f) * 1000.0 * Share);
		Tiles->getOptions().mainThreadLoadingTimeLimit = Limit;
		Tiles->getOptions().tileCacheUnloadTimeLimit = Allowed;
	}
	// Lighter graphics settings draw the rock on cliffs with fewer sizes of stone. See Rock.hlsl.
	static const IConsoleVariable* const Scale = IConsoleManager::Get().FindConsoleVariable(TEXT("r.ViewDistanceScale"));
	const float Reach = Scale ? Scale->GetFloat() : 1.0f;
	if (Reach != RockReach)
	{
		RockReach = Reach;
		UMaterialParameterCollection* Space = LoadObject<UMaterialParameterCollection>(nullptr, TEXT("/ZoomiesTerrain/Materials/MPC_Space.MPC_Space"), nullptr, LOAD_Quiet | LOAD_NoWarn);
		if (UMaterialParameterCollectionInstance* Numbers = Space ? GetWorld()->GetParameterCollectionInstance(Space) : nullptr)
			Numbers->SetVectorParameterValue(TEXT("RockReach"), FLinearColor(Reach, 0.0f, 0.0f, 0.0f));
	}
	Super::Tick(Seconds);
}
