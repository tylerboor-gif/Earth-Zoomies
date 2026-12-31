#pragma once

#include "Chaos/TriangleMeshImplicitObject.h"
#include "CoreMinimal.h"
#include "Core/Break.h"
#include "ZoomiesBreakable.h"

class FStaticMeshRenderData;
class UMaterialInterface;
class UStaticMesh;

/** Between Unreal (centimetres, Y south, left-handed) and the plain core (metres, Y north, right-handed). */
namespace ZoomiesMesh
{
	inline zbreak::V3 ToCore(const FVector& P) { return {float(P.X * 0.01), float(P.Y * -0.01), float(P.Z * 0.01)}; }
	inline zbreak::V3 ToCoreDirection(const FVector& D) { return {float(D.X), float(-D.Y), float(D.Z)}; }
	inline FVector FromCore(zbreak::V3 P) { return FVector(P.x * 100.0, P.y * -100.0, P.z * 100.0); }
	inline FVector FromCoreDirection(zbreak::V3 D) { return FVector(D.x, -D.y, D.z); }

	/** The mirrored triangles keep their order: that turns Unreal's winding into the core's. */
	zbreak::Shape ToShape(const FZoomiesBuilding& Building);

	/** A mesh as the graphics chip and the physics want it. Made on a worker, since that takes long. */
	struct FMade
	{
		FMade();
		~FMade();
		TUniquePtr<FStaticMeshRenderData> Drawn; // null if nothing is left
		Chaos::FTriangleMeshImplicitObjectPtr Solid;
		TArray<uint16> Sections; // what each material of the mesh is
	};
	using FMadePtr = TSharedPtr<FMade, ESPMode::ThreadSafe>;

	/** Any thread. */
	FMadePtr Prepare(const zbreak::Soup& Soup, bool bSolid, int32 Loose = INDEX_NONE);

	/** Game thread, quick. Takes what is in Made; null if there is nothing to draw. */
	UStaticMesh* Finish(UObject* Outer, FMade& Made, TConstArrayView<UMaterialInterface*> Materials);
}
