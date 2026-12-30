#pragma once

#include "CoreMinimal.h"
#include "Core/Break.h"
#include "ProceduralMeshComponent.h"
#include "ZoomiesBreakable.h"

class UMaterialInterface;

/** Between Unreal (centimetres, Y south, left-handed) and the plain core (metres, Y north, right-handed). */
namespace ZoomiesMesh
{
	inline zbreak::V3 ToCore(const FVector& P) { return {float(P.X * 0.01), float(P.Y * -0.01), float(P.Z * 0.01)}; }
	inline zbreak::V3 ToCoreDirection(const FVector& D) { return {float(D.X), float(-D.Y), float(D.Z)}; }
	inline FVector FromCore(zbreak::V3 P) { return FVector(P.x * 100.0, P.y * -100.0, P.z * 100.0); }
	inline FVector FromCoreDirection(zbreak::V3 D) { return FVector(D.x, -D.y, D.z); }

	/** The mirrored triangles keep their order: that turns Unreal's winding into the core's. */
	zbreak::Shape ToShape(const FZoomiesBuilding& Building);

	/** One material's triangles, ready for a procedural mesh. */
	struct FPart
	{
		int32 Section = 0;
		TArray<FVector> Positions;
		TArray<int32> Indices;
		TArray<FVector> Normals;
		TArray<FVector2D> UVs;
		TArray<FLinearColor> Colors;
		TArray<FProcMeshTangent> Tangents;
	};
	TArray<FPart> ToParts(const zbreak::Soup& Soup);

	void Draw(UProceduralMeshComponent& Mesh, const TArray<FPart>& Parts, TConstArrayView<UMaterialInterface*> Materials, bool bCollision);
}
