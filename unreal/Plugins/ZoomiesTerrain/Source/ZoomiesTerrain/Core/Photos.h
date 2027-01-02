// The photographs on the ground: one picture for each of Cesium's tiles, made out of several sources, the same light in all of
// them, with the water of the street map in its fourth number. Plain C++ without Unreal.
#pragma once

#include <cstdint>
#include <functional>
#include <list>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

#include "Seas.h"
#include "Terrain.h"
#include "TerrainService.h"
#include "Water.h"

namespace ZoomiesTerrain
{
	enum class EPhotoSource : std::uint8_t
	{
		/** EOX, the whole Earth from space, 10 m a pixel. Tiles as Cesium's, but rows count from the north. */
		World,
		/** USGS, the United States from the air. Tiles of the web map. */
		America,
		/** The surveys of other countries, from the air too. Tiles of the web map. */
		France, Switzerland, Spain, Japan,
		/** The street map, for its water. Tiles of the web map. */
		Streets,
		/** Not a download: how far the air photos of one tile are from the light of the photo from space. */
		Tone,
	};

	struct FPhotoKey
	{
		EPhotoSource Source = EPhotoSource::World;
		int Zoom = 0, X = 0, Y = 0;
		/** Whose tones these are. */
		EPhotoSource Of = EPhotoSource::World;
		bool operator<(const FPhotoKey& O) const { return Of != O.Of ? Of < O.Of : Source != O.Source ? Source < O.Source : Zoom != O.Zoom ? Zoom < O.Zoom : X != O.X ? X < O.X : Y < O.Y; }
	};

	/** Where a photograph is, and a name to keep it under. */
	struct FPhotoPlace { std::string Name, Address; };
	FPhotoPlace PlaceOf(const FPhotoKey& Key);

	struct FPhotoHelpers
	{
		/** A photograph, taken apart into 256 by 256 pixels, or nothing. All clear if its survey says that there is none. */
		std::function<void(const FPhotoKey&, std::function<void(FPixels)>)> Fetch;
		/** A tile of the street map: whether it came, and its file. */
		std::function<void(const FPhotoKey&, std::function<void(bool, std::vector<std::uint8_t>)>)> FetchStreets;
		std::function<void(std::function<void()>)> Work;
	};

	/**
	 * What the ground's own colour is under the haze that the air photos have and the false green of the ones from space.
	 * Linear, 0 to 1. Each survey has its own haze.
	 */
	void ClearAirPhoto(float (&Colour)[3], EPhotoSource Source = EPhotoSource::America);
	void ClearSpacePhoto(float (&Colour)[3]);

	/**
	 * Turns a photo's colours into those of another one of the same place, without touching what is small in it. Cells of
	 * a tile, from the north-west.
	 */
	struct FTones
	{
		static constexpr int Across = 8;
		/** What to multiply with, in the middle of each cell. */
		float By[Across * Across][3];
		/** And what to add then. */
		float Add[Across * Across][3] = {};
	};
	/**
	 * Colours gives both photos' linear colours at a spot from 0 to 1, or says that the spot doesn't count. A patchwork is
	 * of many years and lights, so each of its cells also gets the contrast of the other photo.
	 */
	FTones MatchTones(const std::function<bool(double U, double V, float (&Have)[3], float (&Want)[3])>& Colours, bool bPatchwork = false);

	/** Open water as the homes' M_Water has it, linear. */
	constexpr float SeaColour[3] = { 0.006f, 0.022f, 0.036f }, InlandColour[3] = { 0.0102f, 0.0256f, 0.0342f };

	class FPhotoService : public std::enable_shared_from_this<FPhotoService>
	{
	public:
		FPhotoService(FPhotoHelpers InHelpers, FSeas InSeas) : Helpers(std::move(InHelpers)), Seas(std::move(InSeas)) {}

		/** The finest pictures there are anywhere. */
		static constexpr int Deepest = 15;

		/**
		 * The picture for a tile, as a TGA file. Red, green and blue are the ground's colour, or that of the water where the
		 * fourth number says water. Calls back with nothing if no source answered, so that Cesium asks again later.
		 */
		void MakePhoto(const FTile& Tile, std::function<void(std::vector<std::uint8_t>)> Done);

		/** A photo that the homes lay on their own ground: a whole tile of the web map at zoom 14, from its north-west. */
		struct FOwnPhoto
		{
			int X = 0, Y = 0;
			/** Pixels across and down, and red, green, blue and perhaps more for each. */
			int Size = 0, BytesPerPixel = 4;
			std::uint8_t* Pixels = nullptr;
		};
		/** Gives it the colours of the ground around, so that no edge shows. The pixels must live until Done, which always comes unless the game goes. */
		void Recolour(const FOwnPhoto& Photo, std::function<void()> Done);

		/** Forgets who is waiting. Call before the game goes. */
		void Stop();

	private:
		/** One thing that came: pixels, or the drawn water. */
		struct FPiece
		{
			FPixels Pixels;
			/** Empty if there is none in it, or all of it is one kind. */
			std::vector<EWaterKind> Water;
			EWaterKind AllWater = EWaterKind::Land;
			FTones Tones;
			bool bCame = false;
			std::size_t Bytes() const { return Pixels.Bytes.size() + Water.size() + sizeof(FPiece); }
		};
		using FPiecePtr = std::shared_ptr<const FPiece>;
		using FPieces = std::map<FPhotoKey, FPiecePtr>;
		using FTake = std::function<void(FPiecePtr)>;

		void Gather(std::vector<FPhotoKey> Keys, std::function<void(FPieces)> Done);
		void Get(const FPhotoKey& Key, FTake Take);
		void Settle(const FPhotoKey& Key, FPiecePtr Piece);
		void FindTones(const FPhotoKey& Key);
		std::vector<std::uint8_t> Draw(const FTile& Tile, const FPieces& Pieces, bool& bWantsWorld) const;

		struct FKept { FPiecePtr Piece; std::list<FPhotoKey>::iterator Use; };

		const FPhotoHelpers Helpers;
		const FSeas Seas;
		std::mutex Lock;
		std::map<FPhotoKey, FKept> Kept;
		std::list<FPhotoKey> Uses;
		std::size_t KeptBytes = 0;
		std::map<FPhotoKey, std::vector<FTake>> Waiting;
		bool bStopped = false;
	};
}
