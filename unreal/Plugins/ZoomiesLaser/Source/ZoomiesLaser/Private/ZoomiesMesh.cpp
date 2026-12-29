#include "ZoomiesMesh.h"

#include "Materials/MaterialInterface.h"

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
		if (bColors)
		{
			// As stored, without turning it into light: Draw gives it back unchanged.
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

TArray<FPart> ToParts(const zbreak::Soup& Soup)
{
	TArray<FPart> Parts;
	for (const zbreak::Tri& T : Soup)
	{
		FPart* Part = Parts.FindByPredicate([&](const FPart& P) { return P.Section == int32(T.section); });
		if (!Part)
		{
			Part = &Parts.AddDefaulted_GetRef();
			Part->Section = int32(T.section);
		}
		const FVector A = FromCore(T.a.p), B = FromCore(T.b.p), C = FromCore(T.c.p);
		const FVector2D Ab(T.b.u - T.a.u, T.b.v - T.a.v), Ac(T.c.u - T.a.u, T.c.v - T.a.v);
		const double Det = Ab.X * Ac.Y - Ab.Y * Ac.X;
		// Which way the texture runs across this triangle.
		const FVector Along = FMath::Abs(Det) > 1e-9
			? (((B - A) * Ac.Y - (C - A) * Ab.Y) / Det).GetSafeNormal(UE_SMALL_NUMBER, FVector::ForwardVector)
			: (B - A).GetSafeNormal(UE_SMALL_NUMBER, FVector::ForwardVector);
		for (const zbreak::Vertex* V : {&T.a, &T.b, &T.c})
		{
			Part->Indices.Add(Part->Positions.Num());
			Part->Positions.Add(FromCore(V->p));
			Part->Normals.Add(FromCoreDirection(V->n));
			Part->UVs.Add(FVector2D(V->u, V->v));
			Part->Colors.Add(FLinearColor(V->c[0], V->c[1], V->c[2], V->c[3]));
			Part->Tangents.Add(FProcMeshTangent(Along, Det < 0.0));
		}
	}
	return Parts;
}

void Draw(UProceduralMeshComponent& Mesh, const TArray<FPart>& Parts, TConstArrayView<UMaterialInterface*> Materials, bool bCollision)
{
	Mesh.ClearAllMeshSections();
	const TArray<FVector2D> NoUVs;
	for (int32 I = 0; I < Parts.Num(); I++)
	{
		const FPart& P = Parts[I];
		Mesh.CreateMeshSection_LinearColor(I, P.Positions, P.Indices, P.Normals, P.UVs, NoUVs, NoUVs, NoUVs, P.Colors, P.Tangents, bCollision, false);
		Mesh.SetMaterial(I, Materials.IsValidIndex(P.Section) ? Materials[P.Section] : nullptr);
	}
}
}
