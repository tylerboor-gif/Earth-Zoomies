#include "ZoomiesMesh.h"

#include "Engine/StaticMesh.h"
#include "Materials/MaterialInterface.h"
#include "PhysicsEngine/BodySetup.h"
#include "StaticMeshResources.h"

namespace ZoomiesMesh
{
zbreak::Shape ToShape(const FZoomiesBuilding& Building)
{
	zbreak::Shape Shape;
	Shape.base = Building.BaseHeight * 0.01f;
	Shape.eave = Building.EaveHeight * 0.01f;
	Shape.storey = Building.StoreyHeight * 0.01f;
	for (const FZoomiesSkinSlot& Slot : Building.Slots)
	{
		zbreak::Section Section;
		switch (Slot.Skin)
		{
		case EZoomiesSkin::Wall: Section.role = zbreak::Role::Wall; break;
		case EZoomiesSkin::Roof: Section.role = zbreak::Role::Roof; break;
		case EZoomiesSkin::Foundation: Section.role = zbreak::Role::Foundation; break;
		case EZoomiesSkin::Detail: Section.role = zbreak::Role::Detail; break;
		case EZoomiesSkin::Glass: Section.role = zbreak::Role::Glass; break;
		}
		Section.thickness = Slot.Thickness * 0.01f;
		Section.density = Slot.Density;
		// The test area doesn't say what its walls are made of, but names its bricks.
		if (Section.role == zbreak::Role::Wall && Slot.Density == FZoomiesSkinSlot().Density && Slot.Material.IsValid() && Slot.Material->GetName().Contains(TEXT("brick")))
		{
			Section.density = 1800.f;
		}
		// City fronts keep other numbers in their colours.
		Section.painted = !Slot.Material.IsValid() || !Slot.Material->GetName().Contains(TEXT("Facade"));
		Shape.sections.push_back(Section);
	}
	for (const TArray<FVector2f>& Ring : Building.Footprint)
	{
		zbreak::Loop Loop;
		for (const FVector2f& P : Ring)
		{
			Loop.at.push_back({{P.X * 0.01f, P.Y * -0.01f}});
		}
		Shape.footprint.push_back(MoveTemp(Loop));
	}
	const int32 Count = Building.Positions.Num();
	const bool bColors = Building.Colors.Num() == Count;
	const bool bUVs = Building.UVs.Num() == Count;
	const bool bUV1 = Building.UV1.Num() == Count;
	if (Building.Normals.Num() != Count)
	{
		return Shape;
	}
	const auto Corner = [&](uint32 Index)
	{
		const int32 I = int32(Index);
		zbreak::Vertex V;
		V.p = ToCore(FVector(Building.Positions[I]));
		V.n = ToCoreDirection(FVector(Building.Normals[I]));
		if (bUVs)
		{
			V.u = Building.UVs[I].X;
			V.v = Building.UVs[I].Y;
		}
		if (bUV1)
		{
			V.s = Building.UV1[I].X;
			V.t = Building.UV1[I].Y;
		}
		if (bColors)
		{
			// As stored, without turning it into light: Prepare gives it back unchanged.
			const FColor C = Building.Colors[I];
			V.c = {{C.R / 255.f, C.G / 255.f, C.B / 255.f, C.A / 255.f}};
		}
		return V;
	};
	const int32 Triangles = Building.Indices.Num() / 3;
	Shape.skin.reserve(size_t(Triangles));
	for (int32 T = 0; T < Triangles; T++)
	{
		const uint32 A = Building.Indices[T * 3], B = Building.Indices[T * 3 + 1], C = Building.Indices[T * 3 + 2];
		if (A >= uint32(Count) || B >= uint32(Count) || C >= uint32(Count) || !Building.TriangleSlots.IsValidIndex(T))
		{
			continue;
		}
		Shape.skin.push_back({Corner(A), Corner(B), Corner(C), Building.TriangleSlots[T]});
	}
	return Shape;
}

FMade::FMade() = default;
FMade::~FMade() = default;

// The way in which ZoomiesWorld makes its homes: Unreal's own procedural mesh keeps texture
// coordinates at half precision, and cooks its collision only after it is asked to show itself.
FMadePtr Prepare(const zbreak::Soup& Soup, bool bSolid, int32 Loose)
{
	const FMadePtr Made = MakeShared<FMade, ESPMode::ThreadSafe>();
	TArray<TArray<const zbreak::Tri*>> Groups;
	int32 Count = 0;
	for (const zbreak::Tri& T : Soup)
	{
		const FVector3f A(FromCore(T.a.p)), B(FromCore(T.b.p)), C(FromCore(T.c.p));
		// One bad number would spoil the bounds of the whole mesh, and the physics with them.
		if (A.ContainsNaN() || B.ContainsNaN() || C.ContainsNaN() || FVector3f::CrossProduct(B - A, C - A).SizeSquared() < 1e-4f)
		{
			continue;
		}
		const int32 Group = Made->Sections.AddUnique(T.section);
		if (Group == Groups.Num())
		{
			Groups.AddDefaulted();
		}
		Groups[Group].Add(&T);
		Count++;
	}
	if (Count == 0)
	{
		return Made;
	}

	TUniquePtr<FStaticMeshRenderData> Drawn = MakeUnique<FStaticMeshRenderData>();
	Drawn->AllocateLODResources(1);
	FStaticMeshLODResources& Out = Drawn->LODResources[0];
	TArray<FStaticMeshBuildVertex> Corners;
	TArray<uint32> Indices, Firm;
	Corners.Reserve(Count * 3);
	Indices.Reserve(Count * 3);
	FBox3f Around(ForceInit);
	for (int32 G = 0; G < Groups.Num(); G++)
	{
		FStaticMeshSection Section;
		Section.MaterialIndex = G;
		Section.FirstIndex = Indices.Num();
		Section.NumTriangles = Groups[G].Num();
		Section.MinVertexIndex = Corners.Num();
		Section.bEnableCollision = true;
		Section.bCastShadow = true;
		for (const zbreak::Tri* T : Groups[G])
		{
			const FVector3f A(FromCore(T->a.p)), E1 = FVector3f(FromCore(T->b.p)) - A, E2 = FVector3f(FromCore(T->c.p)) - A;
			const float U1 = T->b.u - T->a.u, V1 = T->b.v - T->a.v, U2 = T->c.u - T->a.u, V2 = T->c.v - T->a.v;
			const float Area = U1 * V2 - U2 * V1;
			// Which way the texture runs across this triangle.
			const bool bRuns = FMath::Abs(Area) > 1e-9f;
			const FVector3f Along = bRuns ? (E1 * V2 - E2 * V1) / Area : E1;
			const FVector3f Across = bRuns ? (E2 * U1 - E1 * U2) / Area : E2;
			for (const zbreak::Vertex* V : {&T->a, &T->b, &T->c})
			{
				const FVector3f Normal = FVector3f(FromCoreDirection(V->n)).GetSafeNormal(UE_SMALL_NUMBER, FVector3f::ZAxisVector);
				FVector3f Tangent = (Along - Normal * FVector3f::DotProduct(Along, Normal)).GetSafeNormal();
				if (Tangent.IsZero())
				{
					Tangent = FVector3f::CrossProduct(FMath::Abs(Normal.Z) > 0.9f ? FVector3f::YAxisVector : FVector3f::ZAxisVector, Normal).GetSafeNormal();
				}
				const FVector3f Side = FVector3f::CrossProduct(Normal, Tangent);
				FStaticMeshBuildVertex& Corner = Corners.AddDefaulted_GetRef();
				Corner.Position = FVector3f(FromCore(V->p));
				Corner.TangentX = Tangent;
				Corner.TangentY = FVector3f::DotProduct(Side, Across) < 0.f ? -Side : Side;
				Corner.TangentZ = Normal;
				Corner.UVs[0] = FVector2f(V->u, V->v);
				Corner.UVs[1] = FVector2f(V->s, V->t);
				const auto Byte = [](float C) { return uint8(FMath::Clamp(FMath::RoundToInt(C * 255.f), 0, 255)); };
				Corner.Color = FColor(Byte(V->c[0]), Byte(V->c[1]), Byte(V->c[2]), Byte(V->c[3]));
				Around += Corner.Position;
				Indices.Add(Indices.Num());
			}
		}
		Section.MaxVertexIndex = Corners.Num() - 1;
		if (bSolid && int32(Made->Sections[G]) != Loose)
		{
			Firm.Append(Indices.GetData() + Section.FirstIndex, Section.NumTriangles * 3);
		}
		Out.Sections.Add(Section);
	}
	Out.VertexBuffers.PositionVertexBuffer.Init(Corners);
	Out.VertexBuffers.StaticMeshVertexBuffer.SetUseFullPrecisionUVs(true);
	// Corner by corner: handed the whole list, Unreal makes room for eight coordinates whatever it is told.
	Out.VertexBuffers.StaticMeshVertexBuffer.Init(Corners.Num(), 2);
	for (int32 I = 0; I < Corners.Num(); ++I)
	{
		const FStaticMeshBuildVertex& One = Corners[I];
		Out.VertexBuffers.StaticMeshVertexBuffer.SetVertexTangents(I, One.TangentX, One.TangentY, One.TangentZ);
		for (const int32 Each : { 0, 1 }) Out.VertexBuffers.StaticMeshVertexBuffer.SetVertexUV(I, Each, One.UVs[Each]);
	}
	Out.VertexBuffers.ColorVertexBuffer.Init(Corners);
	Out.bHasColorVertexData = true;
	const bool bWide = Corners.Num() > MAX_uint16;
	Out.IndexBuffer.SetIndices(Indices, bWide ? EIndexBufferStride::Force32Bit : EIndexBufferStride::Force16Bit);
	Out.bHasDepthOnlyIndices = false;
	Out.bHasReversedIndices = false;
	Out.bHasReversedDepthOnlyIndices = false;
	Drawn->ScreenSize[0] = 1.f;
	Drawn->Bounds = FBoxSphereBounds(FBox(Around));

	if (bSolid && Firm.Num() > 0)
	{
		const auto Harden = [&]<typename IndexType>(IndexType)
		{
			TArray<Chaos::TVec3<IndexType>> Triangles;
			Triangles.Reserve(Firm.Num() / 3);
			for (int32 I = 0; I < Firm.Num(); I += 3)
			{
				// The physics winds its triangles the other way.
				Triangles.Add(Chaos::TVec3<IndexType>(IndexType(Firm[I + 1]), IndexType(Firm[I]), IndexType(Firm[I + 2])));
			}
			Chaos::FTriangleMeshImplicitObject::ParticlesType Particles;
			Particles.AddParticles(Corners.Num());
			for (int32 I = 0; I < Corners.Num(); I++)
			{
				Particles.SetX(I, Corners[I].Position);
			}
			TArray<uint16> Kinds;
			Kinds.SetNumZeroed(Triangles.Num());
			Made->Solid = new Chaos::FTriangleMeshImplicitObject(MoveTemp(Particles), MoveTemp(Triangles), MoveTemp(Kinds));
		};
		bWide ? Harden(int32()) : Harden(uint16());
	}
	Made->Drawn = MoveTemp(Drawn);
	return Made;
}

UStaticMesh* Finish(UObject* Outer, FMade& Made, TConstArrayView<UMaterialInterface*> Materials)
{
	check(IsInGameThread());
	if (!Made.Drawn)
	{
		return nullptr;
	}
	UStaticMesh* Mesh = NewObject<UStaticMesh>(Outer, NAME_None, RF_Transient);
	for (const uint16 Section : Made.Sections)
	{
		FStaticMaterial& Slot = Mesh->GetStaticMaterials().Emplace_GetRef(Materials.IsValidIndex(Section) ? Materials[Section] : nullptr);
		// Centimetres to one unit of the texture. Without it Unreal takes the pictures for unseen and leaves them blurred.
		Slot.UVChannelData = FMeshUVChannelInfo(100.f);
	}
	Mesh->bSupportRayTracing = false;
	Mesh->NeverStream = true;
#if WITH_EDITOR
	for (int32 I = 0; I < Made.Sections.Num(); I++)
	{
		FMeshSectionInfo Info(I);
		Info.bEnableCollision = true;
		Info.bCastShadow = true;
		Mesh->GetSectionInfoMap().Set(0, I, Info);
	}
#endif
	Mesh->SetRenderData(MoveTemp(Made.Drawn));
	Mesh->SetLightingGuid();
	Mesh->InitResources();
	Mesh->CalculateExtendedBounds();
	Mesh->CreateBodySetup();
	UBodySetup* Body = Mesh->GetBodySetup();
	Body->CollisionTraceFlag = CTF_UseComplexAsSimple;
	Body->bDoubleSidedGeometry = true;
	if (Made.Solid)
	{
		Made.Solid->SetDoCollide(false);
		Body->TriMeshGeometries.Add(MoveTemp(Made.Solid));
	}
	// With or without: Unreal must not start to make one itself.
	Body->bCreatedPhysicsMeshes = true;
	return Mesh;
}
}
