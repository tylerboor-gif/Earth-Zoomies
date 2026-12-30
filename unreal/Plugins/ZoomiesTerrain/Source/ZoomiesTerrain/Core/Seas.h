// Where the sea is. The elevation tiles hold the sea bed, and nobody wants to land on that. Plain C++ without Unreal.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <vector>

namespace ZoomiesTerrain
{
	/**
	 * The lowest the ground may be anywhere, in metres above sea level: 0 at sea, the lake's surface on the Caspian, and
	 * far below any dry land elsewhere, so that Death Valley and the Dead Sea keep their depth. place/seas.js holds the
	 * same rule in JavaScript, for the homes. The map is made by Tools/make_seas.py.
	 */
	class FSeas
	{
	public:
		bool Load(const std::uint8_t* Bytes, std::size_t Size)
		{
			Rows.clear();
			Runs.clear();
			if (Size < 8 || std::memcmp(Bytes, "SEA1", 4) != 0) return false;
			std::uint16_t Shape[2];
			std::memcpy(Shape, Bytes + 4, 4);
			const std::size_t RowBytes = (std::size_t(Shape[1]) + 1) * 4;
			if (!Shape[0] || !Shape[1] || Size < 8 + RowBytes) return false;
			std::vector<std::uint32_t> Starts(Shape[1] + 1u);
			std::memcpy(Starts.data(), Bytes + 8, RowBytes);
			if (Size != 8 + RowBytes + std::size_t(Starts.back()) * 4) return false;
			for (std::size_t Row = 0; Row < Shape[1]; ++Row) if (Starts[Row] >= Starts[Row + 1]) return false;
			Width = Shape[0];
			Height = Shape[1];
			Runs.resize(Starts.back());
			std::memcpy(Runs.data(), Bytes + 8 + RowBytes, Runs.size() * 4);
			Rows = std::move(Starts);
			return true;
		}

		/** Metres above sea level. */
		double Floor(double Lat, double Lon) const
		{
			if (Rows.empty()) return Lowest;
			const double X = (Lon + 180.0) / 360.0 * Width - 0.5, Y = (90.0 - Lat) / 180.0 * Height - 0.5;
			const double Left = std::floor(X), Top = std::floor(Y), Across = X - Left, Down = Y - Top;
			const double Upper = At(int(Left), int(Top)) * (1.0 - Across) + At(int(Left) + 1, int(Top)) * Across;
			const double Under = At(int(Left), int(Top) + 1) * (1.0 - Across) + At(int(Left) + 1, int(Top) + 1) * Across;
			return Upper * (1.0 - Down) + Under * Down;
		}

		/** Sea, and nothing but sea for at least a cell all around: about 4 km. The map leaves out small islands. */
		bool IsOpenSea(double Lat, double Lon) const
		{
			if (Rows.empty()) return false;
			const int Column = int(std::floor((Lon + 180.0) / 360.0 * Width)), Row = int(std::floor((90.0 - Lat) / 180.0 * Height));
			// Cells grow narrow towards the poles.
			const int Reach = std::min(12, int(std::ceil(1.0 / std::max(0.05, std::cos(Lat * 0.017453292519943295)))));
			for (int J = -1; J <= 1; ++J) for (int I = -Reach; I <= Reach; ++I) if (At(Column + I, Row + J) != 0.0) return false;
			return true;
		}

		/** On the Caspian or its shore, whose water lies far below the oceans. */
		bool IsCaspian(double Lat, double Lon) const
		{
			if (Rows.empty()) return false;
			const double Level = At(int(std::floor((Lon + 180.0) / 360.0 * Width)), int(std::floor((90.0 - Lat) / 180.0 * Height)));
			return Level == Caspian || Level == -35.0;
		}
		static constexpr double Caspian = -29.0;

		/** Lower than any dry land on Earth. */
		static constexpr double Lowest = -500.0;

	private:
		double At(int Column, int Row) const
		{
			// Nothing, sea, a coast's neighbour, the Caspian, its neighbour. The neighbours make a slope instead of a step.
			static constexpr double Levels[] = { Lowest, 0.0, -6.0, Caspian, -35.0 };
			Column = (Column % Width + Width) % Width;
			Row = std::clamp(Row, 0, Height - 1);
			const auto First = Runs.begin() + Rows[Row], Last = Runs.begin() + Rows[Row + 1];
			// The run that starts at this column or before it. The first one of a row starts at 0.
			const auto Next = std::upper_bound(First, Last, std::uint32_t(Column), [](std::uint32_t C, std::uint32_t Run) { return C < (Run & 0x3FFFu); });
			const std::uint32_t Kind = Next == First ? 0 : *(Next - 1) >> 14;
			return Kind < 5 ? Levels[Kind] : Lowest;
		}

		int Width = 0;
		int Height = 0;
		std::vector<std::uint32_t> Rows;
		std::vector<std::uint32_t> Runs;
	};
}
