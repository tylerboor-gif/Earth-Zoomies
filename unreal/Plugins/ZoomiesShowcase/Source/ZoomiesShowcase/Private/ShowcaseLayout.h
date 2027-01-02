#pragma once

#include "CoreMinimal.h"

/** What stands where, written by tools/showcase/pack.py. Centimetres, X east, Y south, Z up from the area's middle. */
struct FShowcaseLayout
{
	enum class EKind : uint8 { Ground, House, Tree, Car, Prop, Water, Fence };

	/** Many copies of one model. */
	struct FGroup
	{
		FString Model;
		EKind Kind = EKind::Prop;
		uint8 Numbers = 0;          // of the floats that each copy hands its material
		float Reach = 0.0f;         // drawn up to here, or 0 for no end
		bool bSolid = true;         // one can bump into it, and the laser hits it
		TArray<FTransform3f> Copies;
		TArray<float> Data;         // Numbers for each copy
	};
	/** What the laser needs to know of a building. Its triangles lie in Homes.zsm under the same number. */
	struct FHouse
	{
		uint64 Key = 0;
		FVector3f At = FVector3f::ZeroVector;
		float Yaw = 0.0f, Base = 0.0f, Eave = 0.0f, Storey = 280.0f;
		FString Model;
		TArray<FVector2f> Outline;
	};

	double Lon = 0.0, Lat = 0.0, Altitude = 0.0, Heading = 0.0, SpotLon = 0.0, SpotLat = 0.0;
	FVector2D Corners[4];            // south-west, south-east, north-east, north-west: longitude, latitude
	TArray<FVector> Edges[4];        // south, east, north, west: points of the ground a metre and a half inside, longitude, latitude, metres above the sea
	TArray<FGroup> Groups;
	TArray<FHouse> Houses;

	int64 LawnAt = 0;                // where the lawn map begins in the file

	/** Only where it lies and where to land, if bHead. */
	bool Load(const FString& File, bool bHead = false);
};

/** What grows where: Side by Side cells of Cell centimetres, north-west first. 28 MB, so only pieces close to him keep it. */
struct FShowcaseLawn
{
	int32 Side = 0;
	float Cell = 50.0f;
	TArray<uint8> Growth;            // 0 nothing, 1 mown lawn, 2 rough grass, 3 forest floor
	TArray<int16> Heights;           // centimetres
	TArray<FColor> Tints;

	bool Load(const FString& File, int64 At);
};
