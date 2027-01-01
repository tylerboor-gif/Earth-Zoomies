#pragma once

#include "Chaos/TriangleMeshImplicitObject.h"
#include "Core/PlaceFile.h"
#include "CoreMinimal.h"
#include "PhysicsEngine/BoxElem.h"
#include "PhysicsEngine/SphylElem.h"

class FStaticMeshRenderData;
class UMaterialInterface;
class UStaticMesh;
class UStaticMeshComponent;
class UTexture2D;
struct FTexturePlatformData;

/** Turns meshes of a place file into Unreal's. Metres east, north, up become centimetres X, -Y, Z here and nowhere else. */
namespace PlaceMeshes
{
	/** A mesh as the graphics chip and the physics want it. Made away from the game thread, since that takes long. */
	struct FMade
	{
		FMade();
		~FMade();
		TUniquePtr<FStaticMeshRenderData> Drawn;
		Chaos::FTriangleMeshImplicitObjectPtr Solid;
		/** What each material of the mesh is. */
		TArray<uint32> Slots;
	};

	inline FVector3f ToUnreal(const float* P) { return FVector3f(P[0] * 100.f, P[1] * -100.f, P[2] * 100.f); }

	/** Any thread. The same thing in ever simpler forms, the finest first. Corners are moved by -Pivot, which is in metres. bSolid: with collision on the triangles of the first form. */
	TSharedRef<FMade> Prepare(const TArray<const ZoomiesPlace::FMeshView*>& Forms, bool bSolid, const FVector3d& Pivot = FVector3d::ZeroVector);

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

	/** Game thread. Takes what is in Made. */
	UStaticMesh* Finish(UObject* Outer, FMade& Made, const FShape& Shape = FShape());

	/** Game thread. Once a mesh is on the graphics chip nobody reads our own copy again. */
	void Lighten(UStaticMesh* Mesh);
	/** Game thread. Ends the component, and its mesh with it if that belongs to the same actor. */
	void LetGo(UStaticMeshComponent* Component);

	/** The share of the screen's height that something of this radius fills from this far, both in the same unit, as seen through a usual lens. */
	inline float SizeAt(float Radius, float Away) { return 1.7f * Radius / Away; }

	/** Any thread. A square picture with its smaller copies, packed if the chip can read that: blue, green, red, alpha, as sRGB. */
	TUniquePtr<FTexturePlatformData> PreparePicture(const uint8* Pixels, int32 Size);
	/** How a picture was changed, in squares. Both are red, green, blue, 255. Holds a quarter of each factor. */
	TUniquePtr<FTexturePlatformData> PrepareTones(const TArray<uint8>& Before, const TArray<uint8>& After, int32 Size, int32 Cells);
	/** Game thread. */
	UTexture2D* FinishPicture(UObject* Outer, TUniquePtr<FTexturePlatformData> Data);

	/** Game thread. One for each slot, made by Content/Python/ZoomiesWorld_setup.py. */
	UMaterialInterface* MaterialOf(uint32 Slot, int32 Car = INDEX_NONE);
	const TCHAR* NameOf(uint32 Slot);
}
