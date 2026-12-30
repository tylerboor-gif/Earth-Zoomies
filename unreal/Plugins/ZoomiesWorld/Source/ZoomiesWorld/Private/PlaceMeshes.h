#pragma once

#include "Core/PlaceFile.h"
#include "CoreMinimal.h"
#include "MeshDescription.h"
#include "PhysicsEngine/BoxElem.h"
#include "PhysicsEngine/SphylElem.h"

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

	/** What a thing that stands in many copies needs besides its forms. */
	struct FShape
	{
		/** Shares of the height of the screen below which the next form takes over, one for each form. */
		TArray<float> Sizes;
		/** To run into. Without any of these it is not solid. */
		TArray<FKSphylElem> Posts;
		TArray<FKBoxElem> Boxes;
		/** The number of a car, which has pictures of its own. */
		int32 Car = INDEX_NONE;
	};

	/** Game thread. The same thing in ever simpler forms, the finest first. */
	UStaticMesh* FinishForms(UObject* Outer, const TArray<TSharedRef<FMade>>& Forms, const FShape& Shape);

	/** The share of the screen's height that something of this radius fills from this far, both in the same unit, as seen through a usual lens. */
	inline float SizeAt(float Radius, float Away) { return 1.7f * Radius / Away; }

	/** Game thread. A picture with its smaller copies, the largest first: blue, green, red, alpha, as sRGB. */
	UTexture2D* Picture(UObject* Outer, const TArray<TArray<uint8>>& Levels, int32 Size);

	/** Game thread. One for each slot, made by Content/Python/ZoomiesWorld_setup.py. */
	UMaterialInterface* MaterialOf(uint32 Slot, int32 Car = INDEX_NONE);
	const TCHAR* NameOf(uint32 Slot);
}
