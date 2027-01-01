#pragma once

#include "CesiumTileExcluder.h"
#include "CoreMinimal.h"

#include "ZoomiesHoles.generated.h"

class UZoomiesEarth;

/**
 * The places where our own homes have better ground than Cesium's. The ground's material leaves it out there: it reads the
 * holes from MPC_Space. Cesium's own way, an overlay of polygons, makes every tile of the ground wait until its part of the
 * overlay is drawn again, so with each new block of homes the land blinked out as far as one can see.
 * As a component of the ground it also takes away the tiles that lie wholly inside a hole, because unseen ones stay solid.
 */
UCLASS()
class UZoomiesHoles : public UCesiumTileExcluder
{
	GENERATED_BODY()

public:
	/** As many as the material knows. ZoomiesTerrain_setup.py has the same number. */
	static constexpr int32 Most = 16;

	explicit UZoomiesHoles(const FObjectInitializer& Initializer) : Super(Initializer) {}

	/** Corners in longitude and latitude, each shape convex. Kept: where the land stays, whatever the holes say. Again whenever the origin has moved. */
	void Set(const TArray<TArray<FVector2D>>& Shapes, const TArray<TArray<FVector2D>>& KeptShapes, const UZoomiesEarth& Earth);

	/** Whether this spot of the world lies in a hole, so that other ground is there. */
	bool Covers(const FVector2D& Spot) const
	{
		const int32 First = Holes.IndexOfByPredicate([&Spot](const FHole& Hole) { return Holds(Hole, Spot, 0.0); });
		return First >= Kept;
	}

	virtual bool ShouldExclude_Implementation(const UCesiumTile* Tile) override;

private:
	/** Clockwise seen from above, in the world's centimetres. */
	struct FHole { FVector2D Corner[4]; };
	static bool Holds(const FHole& Hole, const FVector2D& Spot, double Slack);
	/** Two that share a whole side become one, so that a field of squares side by side needs few. */
	static void Merge(TArray<FHole>& Found);
	void Add(const TArray<TArray<FVector2D>>& Shapes, const UZoomiesEarth& Earth, int32 UpTo);
	/** The first that holds a spot decides. In the first Kept of them the land stays. */
	TArray<FHole> Holes;
	int32 Kept = 0;
};
