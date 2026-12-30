#include "ZoomiesWonderBook.h"

#include "Engine/StaticMesh.h"
#include "Materials/MaterialInterface.h"
#include "PhysicsEngine/BodySetup.h"

void UZoomiesWonderBook::AddPart(UStaticMesh* Mesh, const TArray<FTransform>& Places, const TArray<FLinearColor>& Tints, bool bSolid)
{
	FZoomiesWonderPart& Part = Parts.AddDefaulted_GetRef();
	Part.Mesh = Mesh;
	Part.Places.Reserve(Places.Num());
	for (const FTransform& Place : Places) Part.Places.Emplace(Place);
	if (Tints.Num() == Places.Num()) Part.Tints = Tints;
	Part.bSolid = bSolid;
}

void UZoomiesWonderBook::AddLamp(FVector At, FLinearColor Color, float Candelas, float Reach, bool bShadows, bool bSweeps)
{
	Lamps.Add({ At, Color, Candelas, Reach, bShadows, bSweeps });
}

void UZoomiesWonderBook::AddFire(FVector Foot, float Wide, float Tall) { Fires.Add({ Foot, Wide, Tall }); }
void UZoomiesWonderBook::AddWater(FVector Middle, FVector2D Size, UMaterialInterface* Look) { Waters.Add({ Middle, Size, Look }); }

void UZoomiesWonderBook::SetFlame(UStaticMesh* Mesh, UMaterialInterface* Look)
{
	FlameMesh = Mesh;
	FlameLook = Look;
}

void UZoomiesWonderBook::SetAir(FRotator SunWay, FLinearColor SunColor, float SunLux, FLinearColor Fog, float FogDensity, bool bAtNight)
{
	Sun = SunWay;
	SunTint = SunColor;
	Lux = SunLux;
	Haze = Fog;
	HazeDensity = FogDensity;
	bNight = bAtNight;
}

bool UZoomiesWonderBook::MakeSolid(UStaticMesh* Mesh)
{
#if WITH_EDITOR
	if (!Mesh) return false;
	Mesh->CreateBodySetup();
	UBodySetup* Body = Mesh->GetBodySetup();
	if (!Body) return false;
	Body->Modify();
	Body->CollisionTraceFlag = CTF_UseComplexAsSimple;
	Body->InvalidatePhysicsData();
	Body->CreatePhysicsMeshes();
	Mesh->MarkPackageDirty();
	return true;
#else
	return false;
#endif
}
