#pragma once

#include "Core/PlaceFile.h"
#include "CoreMinimal.h"
#include "UObject/WeakObjectPtr.h"
#include "UObject/WeakObjectPtrTemplates.h"

class AActor;
class UInstancedStaticMeshComponent;
class UStaticMesh;
class UStaticMeshComponent;

/** Blades of grass around the player, on one tile. They have no body and throw no shade. */
class FZoomiesLawn
{
public:
	/** Models of grass, from close by to far away. */
	static constexpr int32 Forms = 3;

	/** One bit for each dot, north-west first: does grass grow there? */
	void Sow(std::shared_ptr<const std::vector<uint8_t>> InMap);
	/** Game thread, each frame. Eye: in the tile, in centimetres. Paint gives a new component the tile's own colours. */
	void Grow(AActor& Tile, const ZoomiesPlace::FPlace& Place, const FVector& Eye, const TArray<UStaticMesh*>& Models, TFunctionRef<void(UStaticMeshComponent*)> Paint);
	/** Nothing grows here any more. In the tile, in centimetres. */
	void Flatten(const FVector& Where, float Radius);

	/** The map comes with the painted photo, often half a minute after the tile stands. */
	bool IsSown() const { return Map != nullptr; }
	/** Does the map have grass here, on the ground and not on a roof or bridge above it? In the tile, in centimetres. Craters don't count. */
	bool IsGrass(const FVector& Where, const ZoomiesPlace::FPlace& Place) const;

private:
	struct FPatch
	{
		TWeakObjectPtr<UInstancedStaticMeshComponent> Blades;
		int32 Form = INDEX_NONE;
		/** Its squares changed since. */
		bool bStale = false;
	};

	bool Grows(double East, double North, const ZoomiesPlace::FPlace& Place) const;
	void Fill(FPatch& Patch, const FIntPoint& At, AActor& Tile, const ZoomiesPlace::FPlace& Place, const TArray<UStaticMesh*>& Models, TFunctionRef<void(UStaticMeshComponent*)> Paint);

	std::shared_ptr<const std::vector<uint8_t>> Map;
	/** By their place, in steps of a patch from the middle of the tile. */
	TMap<FIntPoint, FPatch> Patches;
	/** Components that lie idle. */
	TArray<TWeakObjectPtr<UInstancedStaticMeshComponent>> Idle;
	/** Where the last blades lie flat, in centimetres from the eye. */
	float Faded = 0.0f;
	/** X, Y and radius of bare spots, in centimetres. */
	TArray<FVector> Bare;
};
