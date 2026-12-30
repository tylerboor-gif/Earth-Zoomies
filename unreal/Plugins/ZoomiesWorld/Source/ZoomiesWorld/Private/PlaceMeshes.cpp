#include "PlaceMeshes.h"

#include "Engine/StaticMesh.h"
#include "Engine/Texture2D.h"
#include "MaterialDomain.h"
#include "Materials/Material.h"
#include "PhysicsEngine/BodySetup.h"
#include "StaticMeshAttributes.h"
#include "StaticMeshResources.h"
#include "TextureResource.h"
#include "UObject/Package.h"

using namespace ZoomiesPlace;

namespace
{
	const TCHAR* const SlotNames[] = { TEXT("Siding"), TEXT("Battens"), TEXT("Shakes"), TEXT("Brick"), TEXT("Stone"), TEXT("Stucco"), TEXT("Concrete"), TEXT("Tile"), TEXT("Metal"), TEXT("Barn"), TEXT("Foundation"),
		TEXT("Trim"), TEXT("Glass"), TEXT("Door"), TEXT("RoofShingle"), TEXT("RoofTile"), TEXT("RoofMetal"), TEXT("RoofFlat"), TEXT("Facade"), TEXT("Paving"), TEXT("Soil"), TEXT("Ground"), TEXT("Bark"), TEXT("Leaves"), TEXT("TreeFar"),
		TEXT("Enamel"), TEXT("CarPaint"), TEXT("CarSkin"), TEXT("CarPanel"), TEXT("CarGlass"), TEXT("Wire"), TEXT("Water") };
	static_assert(UE_ARRAY_COUNT(SlotNames) == static_cast<uint32>(ESlot::Count), "Every slot needs a name.");

	UStaticMesh::FBuildMeshDescriptionsParams HowToBuild(int32 Forms, bool bCpu)
	{
		UStaticMesh::FBuildMeshDescriptionsParams Params;
		Params.bFastBuild = true;
		Params.bBuildSimpleCollision = false;
		Params.bCommitMeshDescription = false;
		Params.bMarkPackageDirty = false;
		Params.bAllowCpuAccess = bCpu;
		// Texture coordinates run on for hundreds of metres. At half precision they would jump by half a metre there, and the photograph by a whole one.
		UStaticMesh::FBuildMeshDescriptionsLODParams Exact;
		Exact.bUseFullPrecisionUVs = true;
		Params.PerLODOverrides.Init(Exact, Forms);
		return Params;
	}
}

const TCHAR* PlaceMeshes::NameOf(uint32 Slot)
{
	return Slot < UE_ARRAY_COUNT(SlotNames) ? SlotNames[Slot] : TEXT("Trim");
}

UMaterialInterface* PlaceMeshes::MaterialOf(uint32 Slot, int32 Car)
{
	FString Name = FString::Printf(TEXT("M_%s"), NameOf(Slot));
	if (Car != INDEX_NONE && (Slot == static_cast<uint32>(ESlot::CarSkin) || Slot == static_cast<uint32>(ESlot::CarPanel))) Name += FString::Printf(TEXT("_%d"), Car);
	UMaterialInterface* Found = LoadObject<UMaterialInterface>(nullptr, *FString::Printf(TEXT("/ZoomiesWorld/Materials/%s.%s"), *Name, *Name), nullptr, LOAD_NoWarn | LOAD_Quiet);
	return Found ? Found : UMaterial::GetDefaultMaterial(MD_Surface);
}

TSharedRef<PlaceMeshes::FMade> PlaceMeshes::Prepare(const FMeshView& Mesh, const FVector3d& Pivot)
{
	const TSharedRef<FMade> Made = MakeShared<FMade>();
	FMeshDescription& Out = Made->Description;
	FStaticMeshAttributes Attributes(Out);
	Attributes.Register();
	const TVertexAttributesRef<FVector3f> Positions = Attributes.GetVertexPositions();
	const TVertexInstanceAttributesRef<FVector3f> Normals = Attributes.GetVertexInstanceNormals(), Tangents = Attributes.GetVertexInstanceTangents();
	const TVertexInstanceAttributesRef<float> Signs = Attributes.GetVertexInstanceBinormalSigns();
	const TVertexInstanceAttributesRef<FVector4f> Colours = Attributes.GetVertexInstanceColors();
	const TVertexInstanceAttributesRef<FVector2f> Uvs = Attributes.GetVertexInstanceUVs();
	const TPolygonGroupAttributesRef<FName> Names = Attributes.GetPolygonGroupMaterialSlotNames();

	Out.ReserveNewVertices(Mesh.Corners);
	Out.ReserveNewVertexInstances(Mesh.Corners);
	Out.ReserveNewTriangles(Mesh.Indices / 3);
	const FVector3f Shift(static_cast<float>(Pivot.X * -100.0), static_cast<float>(Pivot.Y * 100.0), static_cast<float>(Pivot.Z * -100.0));

	// The way in which a picture runs along each corner, from the first triangle that uses it.
	TArray<FVector3f> Along;
	TArray<float> Sign;
	Along.SetNumZeroed(Mesh.Corners);
	Sign.Init(1.f, Mesh.Corners);
	for (uint32 I = 0; I + 2 < Mesh.Indices; I += 3)
	{
		const uint32 A = Mesh.Index[I], B = Mesh.Index[I + 1], C = Mesh.Index[I + 2];
		const FVector3f P = ToUnreal(Mesh.Position + A * 3), E1 = ToUnreal(Mesh.Position + B * 3) - P, E2 = ToUnreal(Mesh.Position + C * 3) - P;
		const float U1 = Mesh.Uv[B * 2] - Mesh.Uv[A * 2], V1 = Mesh.Uv[B * 2 + 1] - Mesh.Uv[A * 2 + 1], U2 = Mesh.Uv[C * 2] - Mesh.Uv[A * 2], V2 = Mesh.Uv[C * 2 + 1] - Mesh.Uv[A * 2 + 1];
		const float Area = U1 * V2 - U2 * V1;
		if (FMath::Abs(Area) < 1e-9f) continue;
		const FVector3f T = (E1 * V2 - E2 * V1) / Area, S = (E2 * U1 - E1 * U2) / Area;
		for (const uint32 Corner : { A, B, C })
		{
			if (!Along[Corner].IsZero()) continue;
			const int8* N = Mesh.Normal + Corner * 4;
			Along[Corner] = T;
			Sign[Corner] = FVector3f::DotProduct(FVector3f::CrossProduct(FVector3f(N[0], -N[1], N[2]), T), S) < 0.f ? -1.f : 1.f;
		}
	}

	for (uint32 I = 0; I < Mesh.Corners; I++)
	{
		const FVertexID Vertex = Out.CreateVertex();
		Positions[Vertex] = ToUnreal(Mesh.Position + I * 3) + Shift;
		const FVertexInstanceID Corner = Out.CreateVertexInstance(Vertex);
		const int8* N = Mesh.Normal + I * 4;
		const uint8* C = Mesh.Colour + I * 4;
		const FVector3f Normal = FVector3f(N[0], -N[1], N[2]).GetSafeNormal(UE_SMALL_NUMBER, FVector3f::ZAxisVector);
		FVector3f Tangent = (Along[I] - Normal * FVector3f::DotProduct(Along[I], Normal)).GetSafeNormal();
		if (Tangent.IsZero()) Tangent = FVector3f::CrossProduct(FMath::Abs(Normal.Z) > .9f ? FVector3f::YAxisVector : FVector3f::ZAxisVector, Normal).GetSafeNormal();
		Normals[Corner] = Normal;
		Tangents[Corner] = Tangent;
		Signs[Corner] = Sign[I];
		// The mesh builder writes linear colours back as sRGB bytes, so the material finds these very bytes.
		Colours[Corner] = FVector4f(FLinearColor(FColor(C[0], C[1], C[2], C[3])));
		Uvs[Corner] = FVector2f(Mesh.Uv[I * 2], Mesh.Uv[I * 2 + 1]);
	}

	for (const FSection& Section : Mesh.Sections)
	{
		const FPolygonGroupID Group = Out.CreatePolygonGroup();
		Names[Group] = FName(NameOf(Section.Slot));
		Made->Slots.Add(Section.Slot);
		for (uint32 I = Section.First; I + 2 < Section.First + Section.Count; I += 3)
		{
			const uint32 A = Mesh.Index[I], B = Mesh.Index[I + 1], C = Mesh.Index[I + 2];
			if (A == B || B == C || C == A) continue;
			// Turning Y round turns the handedness of space as well, so the order stays.
			const FVertexInstanceID Three[] = { FVertexInstanceID(A), FVertexInstanceID(B), FVertexInstanceID(C) };
			Out.CreateTriangle(Group, Three);
		}
	}
	return Made;
}

UStaticMesh* PlaceMeshes::Finish(UObject* Outer, const FMade& Made, bool bSolid)
{
	check(IsInGameThread());
	if (Made.Description.Triangles().Num() == 0) return nullptr;
	UStaticMesh* const Mesh = NewObject<UStaticMesh>(Outer, NAME_None, RF_Transient);
	for (const uint32 Slot : Made.Slots) Mesh->GetStaticMaterials().Add(FStaticMaterial(MaterialOf(Slot), FName(NameOf(Slot)), FName(NameOf(Slot))));
	Mesh->bAllowCPUAccess = bSolid;
	Mesh->bSupportRayTracing = false;

	if (!Mesh->BuildFromMeshDescriptions({ &Made.Description }, HowToBuild(1, bSolid))) return nullptr;

	if (bSolid)
	{
		if (!Mesh->GetBodySetup()) Mesh->CreateBodySetup();
		UBodySetup* const Body = Mesh->GetBodySetup();
		Body->CollisionTraceFlag = CTF_UseComplexAsSimple;
		Body->bDoubleSidedGeometry = true;
		Body->InvalidatePhysicsData();
		Body->CreatePhysicsMeshes();
	}
	return Mesh;
}

UStaticMesh* PlaceMeshes::FinishForms(UObject* Outer, const TArray<TSharedRef<FMade>>& Forms, const FShape& Shape)
{
	check(IsInGameThread());
	UStaticMesh* const Mesh = NewObject<UStaticMesh>(Outer, NAME_None, RF_Transient);
	TArray<const FMeshDescription*> Descriptions;
	for (const TSharedRef<FMade>& Form : Forms)
	{
		Descriptions.Add(&Form->Description);
		// The names of the slots tie the parts of each form to these.
		for (const uint32 Slot : Form->Slots)
		{
			const FName Name(NameOf(Slot));
			if (!Mesh->GetStaticMaterials().ContainsByPredicate([&Name](const FStaticMaterial& One) { return One.ImportedMaterialSlotName == Name; })) Mesh->GetStaticMaterials().Add(FStaticMaterial(MaterialOf(Slot, Shape.Car), Name, Name));
		}
	}
	Mesh->bSupportRayTracing = false;
	if (!Mesh->BuildFromMeshDescriptions(Descriptions, HowToBuild(Forms.Num(), false))) return nullptr;
	if (FStaticMeshRenderData* const Drawn = Mesh->GetRenderData())
	{
		for (int32 I = 0; I < Forms.Num() && I < Shape.Sizes.Num() && I < MAX_STATIC_MESH_LODS; I++) Drawn->ScreenSize[I] = Shape.Sizes[I];
	}
	if (!Shape.Posts.IsEmpty() || !Shape.Boxes.IsEmpty())
	{
		if (!Mesh->GetBodySetup()) Mesh->CreateBodySetup();
		UBodySetup* const Body = Mesh->GetBodySetup();
		Body->AggGeom.SphylElems = Shape.Posts;
		Body->AggGeom.BoxElems = Shape.Boxes;
		Body->CollisionTraceFlag = CTF_UseSimpleAsComplex;
		Body->InvalidatePhysicsData();
		Body->CreatePhysicsMeshes();
	}
	return Mesh;
}

UTexture2D* PlaceMeshes::Picture(UObject* Outer, const TArray<TArray<uint8>>& Levels, int32 Size)
{
	check(IsInGameThread());
	UTexture2D* const Made = NewObject<UTexture2D>(Outer, NAME_None, RF_Transient);
	FTexturePlatformData* const Data = new FTexturePlatformData();
	Data->SizeX = Size;
	Data->SizeY = Size;
	Data->SetNumSlices(1);
	Data->PixelFormat = PF_B8G8R8A8;
	int32 Wide = Size;
	for (const TArray<uint8>& Level : Levels)
	{
		FTexture2DMipMap* const Mip = new FTexture2DMipMap(Wide, Wide);
		Data->Mips.Add(Mip);
		Mip->BulkData.Lock(LOCK_READ_WRITE);
		FMemory::Memcpy(Mip->BulkData.Realloc(Level.Num()), Level.GetData(), Level.Num());
		Mip->BulkData.Unlock();
		Wide /= 2;
	}
	Made->SetPlatformData(Data);
	Made->SRGB = true;
	Made->NeverStream = true;
	Made->Filter = TF_Trilinear;
	// Its edge is the edge of the tile.
	Made->AddressX = TA_Clamp;
	Made->AddressY = TA_Clamp;
	Made->UpdateResource();
	return Made;
}
