#pragma once

#include "CoreMinimal.h"
#include "Engine/HitResult.h"
#include "Subsystems/WorldSubsystem.h"
#include "ZoomiesGeo.h"

#include "ZoomiesEarth.generated.h"

/**
 * OldToNew turns a world position, direction or rotation from before the move into the same
 * thing after it. Directions and velocities: OldToNew.TransformVectorNoScale(V).
 */
DECLARE_MULTICAST_DELEGATE_OneParam(FZoomiesOriginMoved, const FTransform& /*OldToNew*/);

/**
 * Where Unreal's world lies on the real Earth. The only thing that moves the origin.
 *
 * World: centimetres, X east, Y south, Z up at the origin. Longitudes and latitudes are in
 * degrees. "Height" is metres above the WGS84 ellipsoid (what Cesium uses), "Altitude" is
 * metres above sea level (what maps and place files use).
 */
UCLASS()
class ZOOMIESCORE_API UZoomiesEarth : public UWorldSubsystem
{
	GENERATED_BODY()

public:
	/** Null where there is no world, such as in a class default object. */
	static UZoomiesEarth* Get(const UObject* WorldContext);

	virtual void Initialize(FSubsystemCollectionBase& Collection) override;

	/** Told on every move, before anything is drawn or stepped in the new place. */
	FZoomiesOriginMoved OnOriginMoved;

	/** For a new drop: puts the origin on the ellipsoid at this place, then tells everyone. */
	void MoveOrigin(double Lon, double Lat);

	/**
	 * Call each frame with the player's position. Moves the origin below the player once they
	 * are more than 30 km from it and more than 3 km up, so nothing jumps near the ground.
	 * Returns true if it moved, after which the position passed in is out of date.
	 */
	bool KeepOriginNear(const FVector& PlayerPosition);

	const Zoomies::FGeo& GetOrigin() const { return Frame.GetOrigin(); }

	FVector GeoToWorld(double Lon, double Lat, double Height) const;
	Zoomies::FGeo WorldToGeo(const FVector& World) const;

	/** Straight up at a world position. Not the same as +Z away from the origin. */
	FVector UpAt(const FVector& World) const;

	/** Metres that sea level lies above the ellipsoid here. Height = Altitude + SeaLevelAt. */
	double SeaLevelAt(double Lon, double Lat) const;
	double AltitudeAt(const FVector& World) const;

	/**
	 * Stands a place on Earth: its own X east, Y south, Z up, at an altitude in metres above
	 * sea level. Set this as an actor's transform, and multiply by OldToNew when the origin moves.
	 */
	FTransform PlaceToWorld(double Lon, double Lat, double Altitude) const;

	/** The first solid thing below (or a little above) a position, ground or building. */
	bool FindGround(const FVector& World, FHitResult& Out, const AActor* Ignore = nullptr, double ReachMetres = 20000.0) const;

private:
	Zoomies::FFrame Frame;
	TArray<uint8> Geoid;
};
