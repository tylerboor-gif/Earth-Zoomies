#pragma once

#include "Core/PlaceFile.h"
#include "CoreMinimal.h"
#include "MeshDescription.h"

class UMaterialInterface;
class UStaticMesh;
class UTexture2D;

/** Turns meshes of a place file into Unreal's. Metres east, north, up become centimetres X, -Y, Z here and nowhere else. */
namespace PlaceMeshes
{
	struct FMade
	{
		FMeshDescription Description;
		TArray<uint32> Slots;
	};

	inline FVector3f ToUnreal(const float* P) { return FVector3f(P[0] * 100.f, P[1] * -100.f, P[2] * 100.f); }

	/** Any thread. Corners are moved by -Pivot, which is in metres. */
	TSharedRef<FMade> Prepare(const ZoomiesPlace::FMeshView& Mesh, const FVector3d& Pivot = FVector3d::ZeroVector);

	/** Game thread. bSolid: with collision on its own triangles, which is ready a little later. */
	UStaticMesh* Finish(UObject* Outer, const FMade& Made, bool bSolid);

	/** Game thread. The same thing in ever simpler forms, with a slim post in place of its trunk to run into. */
	UStaticMesh* FinishTree(UObject* Outer, const TArray<TSharedRef<FMade>>& Forms, bool bSolid);

	/** Game thread. A picture with its smaller copies, the largest first: blue, green, red, alpha, as sRGB. */
	UTexture2D* Picture(UObject* Outer, const TArray<TArray<uint8>>& Levels, int32 Size);

	/** Game thread. One for each slot, made by Content/Python/ZoomiesWorld_setup.py. */
	UMaterialInterface* MaterialOf(uint32 Slot);
	const TCHAR* NameOf(uint32 Slot);
}
