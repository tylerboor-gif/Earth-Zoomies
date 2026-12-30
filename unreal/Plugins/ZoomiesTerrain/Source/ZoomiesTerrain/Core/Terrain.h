// The ground's heights: from the free elevation tiles to a mesh that Cesium can draw. Plain C++ without Unreal, so that
// it can be tested anywhere: see Tests/.
#pragma once

#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <vector>

#include "Seas.h"

namespace ZoomiesTerrain
{
	/** One elevation tile of the web map: zoom, column from longitude -180, row from the north. */
	struct FPictureKey
	{
		int Zoom = 0;
		int X = 0;
		int Y = 0;
		bool operator==(const FPictureKey& O) const { return Zoom == O.Zoom && X == O.X && Y == O.Y; }
		bool operator<(const FPictureKey& O) const { return Zoom != O.Zoom ? Zoom < O.Zoom : X != O.X ? X < O.X : Y < O.Y; }
	};

	/** One tile of Cesium's ground. The world is two tiles wide and one high at level 0; rows count from the south. */
	struct FTile
	{
		int Level = 0;
		int X = 0;
		int Y = 0;
		bool IsOnEarth() const;
	};

	constexpr int Edge = 256;
	/** The homes read the same zoom, so both stand on the same ground. */
	constexpr int DeepestZoom = 14;
	/** Its triangles are as wide as the pixels of the deepest zoom. */
	constexpr int DeepestLevel = 15;

	/** Metres above sea level, 256 by 256, from the north-west. */
	using FSheet = std::vector<float>;
	using FSheetPtr = std::shared_ptr<const FSheet>;

	/** Reads an elevation picture of 256 by 256 pixels, and settles built terraces and the sea in it. */
	FSheet ReadSheet(const FPictureKey& Key, const std::uint8_t* Pixels, int BytesPerPixel, const FSeas& Seas);
	/** For when a tile never comes: the same ground out of the coarser tile above it. */
	FSheet Quarter(const FPictureKey& Key, const FSheet& Parent);
	inline FPictureKey ParentOf(const FPictureKey& Key) { return { Key.Zoom - 1, Key.X >> 1, Key.Y >> 1 }; }

	using FFind = std::function<const FSheet*(const FPictureKey&)>;
	/** Metres that sea level lies above the ellipsoid at a latitude and longitude. */
	using FSeaLevel = std::function<double(double Lat, double Lon)>;

	/** The elevation tiles that one spot's height is made of. */
	std::vector<FPictureKey> SheetsAt(double Lat, double Lon, int Zoom = DeepestZoom);
	/** Metres above sea level. */
	double AltitudeAt(double Lat, double Lon, const FFind& Find, int Zoom = DeepestZoom);

	std::vector<FPictureKey> SheetsFor(const FTile& Tile);
	/** The tile as quantized-mesh-1.0 with normals. */
	std::vector<std::uint8_t> MakeMesh(const FTile& Tile, const FFind& Find, const FSeaLevel& SeaLevel);
	/** What Cesium asks for first: which tiles there are. */
	std::string LayerJson();
}
