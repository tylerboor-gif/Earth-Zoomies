#include "PlaceMeshes.h"

#include "Async/ParallelFor.h"
#include "Core/Bc1.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture2D.h"
#include "MaterialDomain.h"
#include "Materials/Material.h"
#include "PhysicsEngine/BodySetup.h"
#include "PixelFormat.h"
#include "RenderingThread.h"
#include "StaticMeshResources.h"
#include "TextureResource.h"
#include "UObject/Package.h"
#include "ZoomiesWorldLog.h"

using namespace ZoomiesPlace;

namespace
{
	const TCHAR* const SlotNames[] = { TEXT("Siding"), TEXT("Battens"), TEXT("Shakes"), TEXT("Brick"), TEXT("Stone"), TEXT("Stucco"), TEXT("Concrete"), TEXT("Tile"), TEXT("Metal"), TEXT("Barn"), TEXT("Foundation"),
		TEXT("Trim"), TEXT("Glass"), TEXT("Door"), TEXT("RoofShingle"), TEXT("RoofTile"), TEXT("RoofMetal"), TEXT("RoofFlat"), TEXT("Facade"), TEXT("Paving"), TEXT("Soil"), TEXT("Ground"), TEXT("Bark"), TEXT("Leaves"), TEXT("TreeFar"),
		TEXT("Enamel"), TEXT("CarPaint"), TEXT("CarSkin"), TEXT("CarPanel"), TEXT("CarGlass"), TEXT("Wire"), TEXT("Water"), TEXT("Sign"), TEXT("Grass") };
	static_assert(UE_ARRAY_COUNT(SlotNames) == static_cast<uint32>(ESlot::Count), "Every slot needs a name.");

	/** Fills one form. Slots: the materials so far, longer afterwards if this form has others. */
	void Fill(const FMeshView& Mesh, const FVector3f& Shift, FStaticMeshLODResources& Out, TArray<uint32>& Slots, FBox3f& Around, TArray<uint32>& Indices)
	{
		// The way in which a picture runs along each corner, from the first triangle that uses it.
		TArray<FVector3f> Along;
		TArray<float> Sign;
		Along.SetNumZeroed(Mesh.Corners);
		Sign.Init(1.f, Mesh.Corners);
		for (uint32 I = 0; I + 2 < Mesh.Indices; I += 3)
		{
			const uint32 A = Mesh.Index[I], B = Mesh.Index[I + 1], C = Mesh.Index[I + 2];
			const FVector3f P = PlaceMeshes::ToUnreal(Mesh.Position + A * 3), E1 = PlaceMeshes::ToUnreal(Mesh.Position + B * 3) - P, E2 = PlaceMeshes::ToUnreal(Mesh.Position + C * 3) - P;
			const float U1 = Mesh.Uv[B * 2] - Mesh.Uv[A * 2], V1 = Mesh.Uv[B * 2 + 1] - Mesh.Uv[A * 2 + 1], U2 = Mesh.Uv[C * 2] - Mesh.Uv[A * 2], V2 = Mesh.Uv[C * 2 + 1] - Mesh.Uv[A * 2 + 1];
			const float Area = U1 * V2 - U2 * V1;
			if (FMath::Abs(Area) < 1e-9f) continue;
			const FVector3f T = (E1 * V2 - E2 * V1) / Area, S = (E2 * U1 - E1 * U2) / Area;
			for (const uint32 Corner : { A, B, C })
			{
				if (!Along[Corner].IsZero()) continue;
				const int8* const N = Mesh.Normal + Corner * 4;
				Along[Corner] = T;
				Sign[Corner] = FVector3f::DotProduct(FVector3f::CrossProduct(FVector3f(N[0], -N[1], N[2]), T), S) < 0.f ? -1.f : 1.f;
			}
		}

		TArray<FStaticMeshBuildVertex> Corners;
		Corners.SetNum(Mesh.Corners);
		for (uint32 I = 0; I < Mesh.Corners; I++)
		{
			FStaticMeshBuildVertex& One = Corners[I];
			const int8* const N = Mesh.Normal + I * 4;
			const uint8* const C = Mesh.Colour + I * 4;
			const FVector3f Normal = FVector3f(N[0], -N[1], N[2]).GetSafeNormal(UE_SMALL_NUMBER, FVector3f::ZAxisVector);
			FVector3f Tangent = (Along[I] - Normal * FVector3f::DotProduct(Along[I], Normal)).GetSafeNormal();
			if (Tangent.IsZero()) Tangent = FVector3f::CrossProduct(FMath::Abs(Normal.Z) > .9f ? FVector3f::YAxisVector : FVector3f::ZAxisVector, Normal).GetSafeNormal();
			One.Position = PlaceMeshes::ToUnreal(Mesh.Position + I * 3) + Shift;
			// One bad number would spoil the bounds of the whole mesh, and the physics with them.
			if (One.Position.ContainsNaN()) One.Position = FVector3f::ZeroVector;
			One.TangentX = Tangent;
			One.TangentY = FVector3f::CrossProduct(Normal, Tangent).GetSafeNormal() * Sign[I];
			One.TangentZ = Normal;
			One.UVs[0] = FVector2f(Mesh.Uv[I * 2], Mesh.Uv[I * 2 + 1]);
			if (Mesh.More) One.UVs[1] = FVector2f(Mesh.More[I * 2], Mesh.More[I * 2 + 1]);
			One.Color = FColor(C[0], C[1], C[2], C[3]);
			Around += One.Position;
		}
		Out.VertexBuffers.PositionVertexBuffer.Init(Corners);
		// Texture coordinates run on for hundreds of metres. At half precision they would jump by half a metre there, and the photograph by a whole one.
		Out.VertexBuffers.StaticMeshVertexBuffer.SetUseFullPrecisionUVs(true);
		// Corner by corner: handed the whole list, Unreal makes room for eight coordinates whatever it is told, and 48 bytes of 88 are for nothing.
		// Always two, because where there is no second one the materials count on finding zero.
		Out.VertexBuffers.StaticMeshVertexBuffer.Init(Mesh.Corners, 2);
		for (uint32 I = 0; I < Mesh.Corners; I++)
		{
			const FStaticMeshBuildVertex& One = Corners[I];
			Out.VertexBuffers.StaticMeshVertexBuffer.SetVertexTangents(I, One.TangentX, One.TangentY, One.TangentZ);
			Out.VertexBuffers.StaticMeshVertexBuffer.SetVertexUV(I, 0, One.UVs[0]);
			Out.VertexBuffers.StaticMeshVertexBuffer.SetVertexUV(I, 1, One.UVs[1]);
		}
		Out.VertexBuffers.ColorVertexBuffer.Init(Corners);
		Out.bHasColorVertexData = true;

		Indices.Reserve(Mesh.Indices);
		for (const FSection& From : Mesh.Sections)
		{
			FStaticMeshSection One;
			One.FirstIndex = Indices.Num();
			One.MinVertexIndex = MAX_uint32;
			One.MaxVertexIndex = 0;
			for (uint32 I = From.First; I + 2 < From.First + From.Count; I += 3)
			{
				const uint32 A = Mesh.Index[I], B = Mesh.Index[I + 1], C = Mesh.Index[I + 2];
				if (A == B || B == C || C == A) continue;
				// Turning Y round turns the handedness of space as well, so the order stays.
				Indices.Append({ A, B, C });
				One.MinVertexIndex = FMath::Min(One.MinVertexIndex, FMath::Min3(A, B, C));
				One.MaxVertexIndex = FMath::Max(One.MaxVertexIndex, FMath::Max3(A, B, C));
			}
			One.NumTriangles = (Indices.Num() - One.FirstIndex) / 3;
			if (!One.NumTriangles) continue;
			One.MaterialIndex = Slots.AddUnique(From.Slot);
			One.bEnableCollision = true;
			One.bCastShadow = true;
			Out.Sections.Add(One);
		}
		Out.IndexBuffer.SetIndices(Indices, Mesh.Corners > MAX_uint16 ? EIndexBufferStride::Force32Bit : EIndexBufferStride::Force16Bit);
		// Without these the usual triangles serve for depth and for mirrored copies too, at half the memory.
		Out.bHasDepthOnlyIndices = false;
		Out.bHasReversedIndices = false;
		Out.bHasReversedDepthOnlyIndices = false;
	}

	/** What the physics hits: the same triangles, without those that have no face. */
	template <typename TIndex>
	Chaos::FTriangleMeshImplicitObjectPtr Harden(const FPositionVertexBuffer& Corners, const TArray<uint32>& Indices)
	{
		TArray<Chaos::TVec3<TIndex>> Triangles;
		Triangles.Reserve(Indices.Num() / 3);
		for (int32 I = 0; I + 2 < Indices.Num(); I += 3)
		{
			const FVector3f &A = Corners.VertexPosition(Indices[I]), &B = Corners.VertexPosition(Indices[I + 1]), &C = Corners.VertexPosition(Indices[I + 2]);
			if (FVector3f::CrossProduct(B - A, C - A).SizeSquared() < 1e-4f) continue;
			// The physics winds its triangles the other way.
			Triangles.Add(Chaos::TVec3<TIndex>(static_cast<TIndex>(Indices[I + 1]), static_cast<TIndex>(Indices[I]), static_cast<TIndex>(Indices[I + 2])));
		}
		if (Triangles.IsEmpty()) return nullptr;
		Chaos::FTriangleMeshImplicitObject::ParticlesType Particles;
		Particles.AddParticles(Corners.GetNumVertices());
		for (uint32 I = 0; I < Corners.GetNumVertices(); I++) Particles.SetX(I, Corners.VertexPosition(I));
		TArray<uint16> Materials;
		Materials.SetNumZeroed(Triangles.Num());
		return new Chaos::FTriangleMeshImplicitObject(MoveTemp(Particles), MoveTemp(Triangles), MoveTemp(Materials));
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
	UMaterialInterface* const Found = LoadObject<UMaterialInterface>(nullptr, *FString::Printf(TEXT("/ZoomiesWorld/Materials/%s.%s"), *Name, *Name), nullptr, LOAD_NoWarn | LOAD_Quiet);
	if (Found) return Found;
	static TSet<FString> Told;
	bool bKnown = false;
	Told.Add(Name, &bKnown);
	if (!bKnown) UE_LOG(LogZoomiesWorld, Warning, TEXT("%s is missing, so plain grey stands in for it."), *Name);
	return UMaterial::GetDefaultMaterial(MD_Surface);
}

PlaceMeshes::FMade::FMade() = default;
PlaceMeshes::FMade::~FMade() = default;

TSharedRef<PlaceMeshes::FMade> PlaceMeshes::Prepare(const TArray<const FMeshView*>& Forms, bool bSolid, const FVector3d& Pivot)
{
	const TSharedRef<FMade> Made = MakeShared<FMade>();
	for (const FMeshView* const Form : Forms) if (!Form->Corners || Form->Indices < 3) return Made;
	if (Forms.IsEmpty() || Forms.Num() > MAX_STATIC_MESH_LODS) return Made;
	const FVector3f Shift(static_cast<float>(Pivot.X * -100.0), static_cast<float>(Pivot.Y * 100.0), static_cast<float>(Pivot.Z * -100.0));
	TUniquePtr<FStaticMeshRenderData> Drawn = MakeUnique<FStaticMeshRenderData>();
	Drawn->AllocateLODResources(Forms.Num());
	for (int32 I = 0; I < Forms.Num(); I++)
	{
		FBox3f Around(ForceInit);
		TArray<uint32> Indices;
		Fill(*Forms[I], Shift, Drawn->LODResources[I], Made->Slots, Around, Indices);
		if (Indices.IsEmpty()) return Made;
		Drawn->ScreenSize[I] = FMath::Pow(.5f, static_cast<float>(I));
		if (I) continue;
		Drawn->Bounds = FBoxSphereBounds(FBox(Around));
		const FPositionVertexBuffer& Corners = Drawn->LODResources[0].VertexBuffers.PositionVertexBuffer;
		if (bSolid) Made->Solid = Corners.GetNumVertices() > MAX_uint16 ? Harden<int32>(Corners, Indices) : Harden<uint16>(Corners, Indices);
	}
	Made->Drawn = MoveTemp(Drawn);
	return Made;
}

UStaticMesh* PlaceMeshes::Finish(UObject* Outer, FMade& Made, const FShape& Shape)
{
	check(IsInGameThread());
	if (!Made.Drawn) return nullptr;
	UStaticMesh* const Mesh = NewObject<UStaticMesh>(Outer, NAME_None, RF_Transient);
	for (const uint32 Slot : Made.Slots) Mesh->GetStaticMaterials().Add(FStaticMaterial(MaterialOf(Slot, Shape.Car), FName(NameOf(Slot)), FName(NameOf(Slot))));
	// How many centimetres a picture's own unit covers: a metre on walls and streets, more on cars and trees. Without it Unreal takes the pictures for unseen and leaves them blurred.
	for (int32 I = 0; I < Made.Slots.Num(); I++) Mesh->GetStaticMaterials()[I].UVChannelData = FMeshUVChannelInfo(Made.Slots[I] < static_cast<uint32>(ESlot::Ground) ? 100.f : 500.f);
	Mesh->bSupportRayTracing = false;
	Mesh->NeverStream = true;
	const int32 Forms = Made.Drawn->LODResources.Num();
#if WITH_EDITOR
	for (int32 I = 0; I < Forms; I++) for (int32 K = 0; K < Made.Drawn->LODResources[I].Sections.Num(); K++)
	{
		const FStaticMeshSection& From = Made.Drawn->LODResources[I].Sections[K];
		FMeshSectionInfo Info(From.MaterialIndex);
		Info.bEnableCollision = From.bEnableCollision;
		Info.bCastShadow = From.bCastShadow;
		Mesh->GetSectionInfoMap().Set(I, K, Info);
	}
#endif
	Mesh->SetRenderData(MoveTemp(Made.Drawn));
	Mesh->SetLightingGuid();
	Mesh->InitResources();
	// Only now, because the editor's build works out sizes of its own in there.
	for (int32 I = 0; I < Forms && I < Shape.Sizes.Num(); I++) Mesh->GetRenderData()->ScreenSize[I] = Shape.Sizes[I];
	Mesh->CalculateExtendedBounds();

	Mesh->CreateBodySetup();
	UBodySetup* const Body = Mesh->GetBodySetup();
	const bool bSimple = !Shape.Posts.IsEmpty() || !Shape.Boxes.IsEmpty();
	Body->CollisionTraceFlag = bSimple ? CTF_UseSimpleAsComplex : CTF_UseComplexAsSimple;
	Body->bDoubleSidedGeometry = true;
	Body->AggGeom.SphylElems = Shape.Posts;
	Body->AggGeom.BoxElems = Shape.Boxes;
	if (Made.Solid)
	{
		// As Unreal does it: for being run into, not for colliding with others of its kind.
		Made.Solid->SetDoCollide(false);
		Body->TriMeshGeometries.Add(MoveTemp(Made.Solid));
	}
	// With or without: Unreal must not start to make one itself.
	Body->bCreatedPhysicsMeshes = true;
	return Mesh;
}

void PlaceMeshes::Lighten(UStaticMesh* Mesh)
{
	FStaticMeshRenderData* const Data = Mesh ? Mesh->GetRenderData() : nullptr;
	if (!Data) return;
	// InitResources has queued the upload before this. The editor's program would keep its own copy for good.
	ENQUEUE_RENDER_COMMAND(ZoomiesLighten)([Data](FRHICommandListImmediate&)
	{
		for (FStaticMeshLODResources& One : Data->LODResources)
		{
			One.VertexBuffers.PositionVertexBuffer.CleanUp();
			One.VertexBuffers.StaticMeshVertexBuffer.CleanUp();
			One.VertexBuffers.ColorVertexBuffer.CleanUp();
		}
	});
}

void PlaceMeshes::LetGo(UStaticMeshComponent* Component)
{
	UStaticMesh* const Mesh = Component ? Component->GetStaticMesh() : nullptr;
	const bool bOwn = Mesh && Mesh->GetOuter() == Component->GetOwner();
	if (Component) Component->DestroyComponent();
	if (!bOwn) return;
	// In the order in which Unreal's own clean-up would do it, only not some minutes later.
	Mesh->ReleaseResources();
	if (UBodySetup* const Body = Mesh->GetBodySetup()) Body->TriMeshGeometries.Empty();
}

TUniquePtr<FTexturePlatformData> PlaceMeshes::PreparePicture(const uint8* Pixels, int32 Size)
{
	const bool bPacked = GPixelFormats[PF_DXT1].Supported;
	TUniquePtr<FTexturePlatformData> Data = MakeUnique<FTexturePlatformData>();
	Data->SizeX = Size;
	Data->SizeY = Size;
	Data->SetNumSlices(1);
	Data->PixelFormat = bPacked ? PF_DXT1 : PF_B8G8R8A8;
	TArray<uint8> Smaller;
	const uint8* From = Pixels;
	for (int32 Wide = Size; Wide > 0; Wide /= 2)
	{
		FTexture2DMipMap* const Mip = new FTexture2DMipMap(Wide, Wide);
		Data->Mips.Add(Mip);
		const int32 Rows = (Wide + 3) / 4;
		const int64 Bytes = bPacked ? int64(Rows) * Rows * 8 : int64(Wide) * Wide * 4;
		Mip->BulkData.Lock(LOCK_READ_WRITE);
		uint8* const To = static_cast<uint8*>(Mip->BulkData.Realloc(Bytes));
		if (bPacked) ParallelFor(Rows, [From, Wide, Rows, To](int32 Row) { PackRow(From, Wide, Row, To + int64(Row) * Rows * 8); }, Wide < 256 ? EParallelForFlags::ForceSingleThread : EParallelForFlags::BackgroundPriority);
		else FMemory::Memcpy(To, From, Bytes);
		Mip->BulkData.Unlock();
		if (Wide == 1) break;
		// The next one for afar, each pixel the mean of four.
		const int32 Half = Wide / 2;
		TArray<uint8> Next;
		Next.SetNumUninitialized(Half * Half * 4);
		for (int32 Y = 0; Y < Half; Y++) for (int32 X = 0; X < Half; X++) for (int32 C = 0; C < 4; C++)
		{
			const uint8* const P = From + (int64(Y) * Wide * 2 + X * 2) * 4 + C;
			Next[(Y * Half + X) * 4 + C] = static_cast<uint8>((P[0] + P[4] + P[Wide * 4] + P[Wide * 4 + 4] + 2) / 4);
		}
		Smaller = MoveTemp(Next);
		From = Smaller.GetData();
	}
	return Data;
}

TUniquePtr<FTexturePlatformData> PlaceMeshes::PrepareTones(const TArray<uint8>& Before, const TArray<uint8>& After, int32 Size, int32 Cells)
{
	TUniquePtr<FTexturePlatformData> Data = MakeUnique<FTexturePlatformData>();
	Data->SizeX = Cells;
	Data->SizeY = Cells;
	Data->SetNumSlices(1);
	Data->PixelFormat = PF_B8G8R8A8;
	FTexture2DMipMap* const Mip = new FTexture2DMipMap(Cells, Cells);
	Data->Mips.Add(Mip);
	Mip->BulkData.Lock(LOCK_READ_WRITE);
	FColor* const To = reinterpret_cast<FColor*>(Mip->BulkData.Realloc(int64(Cells) * Cells * sizeof(FColor)));
	const int32 Step = Size / Cells;
	for (int32 Row = 0; Row < Cells; Row++) for (int32 Column = 0; Column < Cells; Column++)
	{
		FLinearColor Was(0, 0, 0), Is(0, 0, 0);
		for (int32 Y = Row * Step; Y < (Row + 1) * Step; Y++) for (int32 X = Column * Step; X < (Column + 1) * Step; X++)
		{
			const int32 I = (Y * Size + X) * 4;
			Was += FLinearColor(FColor(Before[I], Before[I + 1], Before[I + 2]));
			Is += FLinearColor(FColor(After[I], After[I + 1], After[I + 2]));
		}
		// A quarter of the factor fits into a colour.
		const auto Share = [](float A, float B) { return FMath::Clamp(A / FMath::Max(B, 0.01f), 0.2f, 4.0f) / 4.0f; };
		To[Row * Cells + Column] = FLinearColor(Share(Is.R, Was.R), Share(Is.G, Was.G), Share(Is.B, Was.B)).ToFColor(true);
	}
	Mip->BulkData.Unlock();
	return Data;
}

UTexture2D* PlaceMeshes::FinishPicture(UObject* Outer, TUniquePtr<FTexturePlatformData> Data)
{
	check(IsInGameThread());
	UTexture2D* const Made = NewObject<UTexture2D>(Outer, NAME_None, RF_Transient);
	Made->SetPlatformData(Data.Release());
	Made->SRGB = true;
	Made->NeverStream = true;
	Made->Filter = TF_Trilinear;
	// Its edge is the edge of the tile.
	Made->AddressX = TA_Clamp;
	Made->AddressY = TA_Clamp;
	Made->UpdateResource();
	return Made;
}
