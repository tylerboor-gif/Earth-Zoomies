// Reads what place/pack.js writes. No Unreal here, so that it can be tested on its own.
#pragma once

#include <cstdint>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

namespace ZoomiesPlace
{
	/** The order of SLOTS in place/skin.js. */
	enum class ESlot : uint32_t { Siding, Battens, Shakes, Brick, Stone, Stucco, Concrete, Tile, Metal, Barn, Foundation, Trim, Glass, Door, RoofShingle, RoofTile, RoofMetal, RoofFlat, Facade, Paving, Soil, Ground, Bark, Leaves, TreeFar, Enamel, CarPaint, CarSkin, CarPanel, CarGlass, Wire, Water, Sign, Grass, Count };

	struct FSection { uint32_t Slot, First, Count; };
	/** Which triangles of a merged mesh belong to a building. */
	struct FRange { uint32_t Building, Section, First, Count; };

	/** Metres east, north and up from the middle of the tile, at sea level. Counter-clockwise from outside. Points into the file. */
	struct FMeshView
	{
		uint64_t Id = 0;
		uint32_t Corners = 0;
		uint32_t Indices = 0;
		const float* Position = nullptr;
		const float* Uv = nullptr;
		/** A second pair for each corner, for materials that need more numbers. May be missing. */
		const float* More = nullptr;
		const int8_t* Normal = nullptr;
		const uint8_t* Colour = nullptr;
		const uint32_t* Index = nullptr;
		std::vector<FSection> Sections;
		std::vector<FRange> Ranges;
	};

	struct FBuilding
	{
		uint64_t Key;
		float East, North, Base, Floor, Roof, Eave, Reach;
		uint32_t Kind, Block, FirstLoop, Loops, Spare[3];
	};
	static_assert(sizeof(FBuilding) == 64, "A building takes 64 bytes in the file.");

	/** One of many copies: a car, a mailbox, a shrub. How many numbers each has depends on the list. */
	struct FNumbers { const float* Data = nullptr; size_t Count = 0; };

	struct FPlace
	{
		std::shared_ptr<const std::vector<uint8_t>> File;
		int32_t X = 0, Y = 0, Zoom = 0;
		bool bIncomplete = false;
		double Lat = 0, Lon = 0, Wide = 0, High = 0;
		const FBuilding* Buildings = nullptr;
		size_t BuildingCount = 0;
		/** Pairs: the first point of a footprint loop, and how many. */
		const uint32_t* Loops = nullptr;
		size_t LoopCount = 0;
		/** Seven for each prop: kind, east, north, up, heading, colour as one number, seed. Seven for each car: kind, east, north, up, heading, colour, and how far its nose points up in radians. */
		FNumbers Points, Props, Cars;
		/** Eight for each: east, north, ground, height, kind, and from 0 to 1 a seed, how light and how warm its leaves are. */
		FNumbers Trees;
		uint32_t GroundSize = 0, GroundCells = 0;
		const float* Ground = nullptr;
		std::vector<FMeshView> Far, Middle, Near, Roads, Things, Land, Wires, Water;
		/** One metre tall. Id: the kind, and in the upper half the form: full, lighter, pictures for afar. */
		std::vector<FMeshView> TreeModels;
		// Squares of grass, half a metre to a side: for close by, further off and far away.
		std::vector<FMeshView> GrassModels;
		/** Life-size, facing east. Id as for trees, the finest form first. */
		std::vector<FMeshView> PropModels, CarModels;
		/** Two for each kind of prop: up to how many metres its first form is drawn, and its second. */
		FNumbers PropReach;
		/** Five for each solid part of a car: kind, from the tail, to the nose, half its width, height. */
		FNumbers CarBoxes;

		/** Metres above the sea, at metres east and north of the middle. */
		float GroundAt(double East, double North) const
		{
			if (!Ground || GroundSize < 2) return 0;
			const auto Clamp = [](double Value, double Most) { return Value < 0 ? 0.0 : Value > Most ? Most : Value; };
			const double Fx = Clamp((East / Wide + .5) * GroundCells + .5, GroundSize - 1.0001), Fy = Clamp((.5 - North / High) * GroundCells + .5, GroundSize - 1.0001);
			const size_t X0 = static_cast<size_t>(Fx), Y0 = static_cast<size_t>(Fy), I = Y0 * GroundSize + X0;
			const float Tx = static_cast<float>(Fx - X0), Ty = static_cast<float>(Fy - Y0);
			const float Top = Ground[I] + (Ground[I + 1] - Ground[I]) * Tx, Bottom = Ground[I + GroundSize] + (Ground[I + GroundSize + 1] - Ground[I + GroundSize]) * Tx;
			return Top + (Bottom - Top) * Ty;
		}

		/** The same on the two triangles of each square that are drawn, which meet from north-west to south-east. For what is only centimetres tall. */
		float DrawnAt(double East, double North) const
		{
			if (!Ground || GroundSize < 2) return 0;
			const auto Clamp = [](double Value, double Most) { return Value < 0 ? 0.0 : Value > Most ? Most : Value; };
			const double Fx = Clamp((East / Wide + .5) * GroundCells + .5, GroundSize - 1.0001), Fy = Clamp((.5 - North / High) * GroundCells + .5, GroundSize - 1.0001);
			const size_t X0 = static_cast<size_t>(Fx), Y0 = static_cast<size_t>(Fy), I = Y0 * GroundSize + X0;
			const float Tx = static_cast<float>(Fx - X0), Ty = static_cast<float>(Fy - Y0), Nw = Ground[I], Ne = Ground[I + 1], Sw = Ground[I + GroundSize], Se = Ground[I + GroundSize + 1];
			return Ty > Tx ? Nw + (Sw - Nw) * Ty + (Se - Sw) * Tx : Nw + (Ne - Nw) * Tx + (Se - Ne) * Ty;
		}
	};

	namespace Private
	{
		/** False if the block is shorter than it says. */
		inline bool ReadMesh(const uint8_t* Data, size_t Size, FMeshView& Out)
		{
			uint32_t Head[8];
			if (Size < sizeof(Head)) return false;
			std::memcpy(Head, Data, sizeof(Head));
			Out.Id = static_cast<uint64_t>(Head[1]) << 32 | Head[0];
			Out.Corners = Head[2];
			Out.Indices = Head[3];
			const uint64_t Needed = 32 + uint64_t(Head[2]) * (Head[6] ? 36 : 28) + uint64_t(Head[3]) * 4 + uint64_t(Head[4]) * 12 + uint64_t(Head[5]) * 16;
			if (Needed != Size) return false;
			const uint8_t* At = Data + 32;
			Out.Position = reinterpret_cast<const float*>(At);
			At += size_t(Out.Corners) * 12;
			Out.Uv = reinterpret_cast<const float*>(At);
			At += size_t(Out.Corners) * 8;
			if (Head[6])
			{
				Out.More = reinterpret_cast<const float*>(At);
				At += size_t(Out.Corners) * 8;
			}
			Out.Normal = reinterpret_cast<const int8_t*>(At);
			At += size_t(Out.Corners) * 4;
			Out.Colour = At;
			At += size_t(Out.Corners) * 4;
			Out.Index = reinterpret_cast<const uint32_t*>(At);
			At += size_t(Out.Indices) * 4;
			for (uint32_t I = 0; I < Out.Indices; I++) if (Out.Index[I] >= Out.Corners) return false;
			Out.Sections.resize(Head[4]);
			if (Head[4]) std::memcpy(Out.Sections.data(), At, size_t(Head[4]) * 12);
			At += size_t(Head[4]) * 12;
			Out.Ranges.resize(Head[5]);
			if (Head[5]) std::memcpy(Out.Ranges.data(), At, size_t(Head[5]) * 16);
			for (const FSection& One : Out.Sections) if (One.Slot >= static_cast<uint32_t>(ESlot::Count) || uint64_t(One.First) + One.Count > Out.Indices) return false;
			for (const FRange& One : Out.Ranges) if (One.Section >= Head[4] || uint64_t(One.First) + One.Count > Out.Indices) return false;
			return true;
		}
	}

	/** The same file without its meshes: what the game still asks about once all of them stand, at a hundredth of the size. */
	inline std::shared_ptr<const std::vector<uint8_t>> WithoutMeshes(const std::vector<uint8_t>& File)
	{
		const auto Out = std::make_shared<std::vector<uint8_t>>();
		for (size_t At = 0; At + 8 <= File.size();)
		{
			uint32_t Size;
			std::memcpy(&Size, File.data() + At + 4, 4);
			const size_t Next = At + 8 + ((size_t(Size) + 7) & ~size_t(7));
			if (Next > File.size()) break;
			for (const char* const Name : { "ZPL1", "PLAC", "BLDG", "LOOP", "PNTS", "GRND" }) if (!std::memcmp(File.data() + At, Name, 4)) Out->insert(Out->end(), File.begin() + static_cast<std::ptrdiff_t>(At), File.begin() + static_cast<std::ptrdiff_t>(Next));
			At = Next;
		}
		return Out;
	}

	/** Keeps the file alive as long as the place. */
	inline bool ReadPlace(std::shared_ptr<const std::vector<uint8_t>> File, FPlace& Out)
	{
		if (!File) return false;
		const uint8_t* const Data = File->data();
		const size_t Total = File->size();
		bool bKnown = false;
		for (size_t At = 0; At + 8 <= Total;)
		{
			uint32_t Size;
			std::memcpy(&Size, Data + At + 4, 4);
			const std::string Name(reinterpret_cast<const char*>(Data + At), 4);
			const uint8_t* Block = Data + At + 8;
			if (Size > Total - At - 8) return false;
			const auto Numbers = [Block, Size] { return FNumbers{ reinterpret_cast<const float*>(Block), Size / 4u }; };
			const auto Mesh = [Block, Size](std::vector<FMeshView>& List) { List.emplace_back(); return Private::ReadMesh(Block, Size, List.back()); };
			if (Name == "ZPL1")
			{
				uint32_t Version;
				if (Size < 4) return false;
				std::memcpy(&Version, Block, 4);
				if (Version != 2) return false;
				bKnown = true;
			}
			else if (!bKnown) return false;
			else if (Name == "PLAC" && Size >= 48)
			{
				int32_t Whole[4];
				double Real[4];
				std::memcpy(Whole, Block, 16);
				std::memcpy(Real, Block + 16, 32);
				Out.X = Whole[0], Out.Y = Whole[1], Out.Zoom = Whole[2], Out.bIncomplete = Whole[3] != 0;
				Out.Lat = Real[0], Out.Lon = Real[1], Out.Wide = Real[2], Out.High = Real[3];
			}
			else if (Name == "BLDG") Out.Buildings = reinterpret_cast<const FBuilding*>(Block), Out.BuildingCount = Size / sizeof(FBuilding);
			else if (Name == "LOOP") Out.Loops = reinterpret_cast<const uint32_t*>(Block), Out.LoopCount = Size / 8;
			else if (Name == "PNTS") Out.Points = Numbers();
			else if (Name == "PROP") Out.Props = Numbers();
			else if (Name == "CARS") Out.Cars = Numbers();
			else if (Name == "REAC") Out.PropReach = Numbers();
			else if (Name == "CBOX") Out.CarBoxes = Numbers();
			else if (Name == "TREE") Out.Trees = Numbers();
			else if (Name == "GRND" && Size >= 8)
			{
				std::memcpy(&Out.GroundSize, Block, 4);
				std::memcpy(&Out.GroundCells, Block + 4, 4);
				if (uint64_t(Out.GroundSize) * Out.GroundSize * 4 + 8 != Size) return false;
				Out.Ground = reinterpret_cast<const float*>(Block + 8);
			}
			else if (Name == "FAR_" ? !Mesh(Out.Far) : Name == "MID_" ? !Mesh(Out.Middle) : Name == "NEAR" ? !Mesh(Out.Near) : Name == "ROAD" ? !Mesh(Out.Roads) : Name == "THNG" ? !Mesh(Out.Things) : Name == "LAND" ? !Mesh(Out.Land) : Name == "WIRE" ? !Mesh(Out.Wires) : Name == "WATR" ? !Mesh(Out.Water) : Name == "TMDL" ? !Mesh(Out.TreeModels) : Name == "GMDL" ? !Mesh(Out.GrassModels) : Name == "PMDL" ? !Mesh(Out.PropModels) : Name == "CMDL" ? !Mesh(Out.CarModels) : false) return false;
			At += 8 + ((size_t(Size) + 7) & ~size_t(7));
		}
		Out.File = std::move(File);
		return bKnown;
	}
}
