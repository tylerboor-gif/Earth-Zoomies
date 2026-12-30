#include "Terrain.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstring>

#include "ZoomiesGeo.h"

namespace ZoomiesTerrain
{
	using Zoomies::Pi;
	using Zoomies::Radians;

	namespace
	{
		/** The web map ends here. */
		constexpr double MapEnd = 85.0511287798066;
		/** South of this, only the coarse tiles show the ice. The finer ones show the rock below it, or nothing. */
		constexpr double Ice = -60.0;
		constexpr int IceZoom = 4;
		constexpr double SouthPole = 2835.0;
		constexpr int Cells = 64;
		constexpr int Points = Cells + 1;

		/** Places that stand on a built, level terrace. The same list as in src/level-ground.js, which the homes use. */
		struct FPad { double Lat, Lon, West, East, South, North, Altitude, Blend; };
		constexpr FPad Pads[] = {
			// The plaza under Cloud Gate, in metres from the sculpture.
			{ 41.88265, -87.6233, -30, 49, -37, 48, 178.9, 26 },
		};

		int Wrapped(int X, int Zoom) { const int Wide = 1 << Zoom; return (X % Wide + Wide) % Wide; }

		double LatOfRow(double Row, int Zoom) { return std::atan(std::sinh(Pi * (1.0 - 2.0 * Row / double(1 << Zoom)))) / Radians; }

		/** A spot in pixels of a zoom, counted from pixel centres. */
		struct FSpot
		{
			int Zoom, X, Y;
			double Across, Down;

			FSpot(double Lat, double Lon, int InZoom) : Zoom(Lat < Ice ? std::min(InZoom, IceZoom) : InZoom)
			{
				const double Wide = double(1 << Zoom) * Edge;
				const double Sine = std::asinh(std::tan(std::clamp(Lat, -MapEnd, MapEnd) * Radians));
				const double Px = (Lon + 180.0) / 360.0 * Wide - 0.5, Py = std::clamp((1.0 - Sine / Pi) / 2.0 * Wide - 0.5, 0.0, Wide - 1.0);
				X = int(std::floor(Px));
				Y = int(std::floor(Py));
				Across = Px - X;
				Down = Py - Y;
			}

			FPictureKey KeyOf(int I, int J) const
			{
				const int Last = (1 << Zoom) * Edge - 1;
				const int Px = X + I, Py = std::min(Y + J, Last);
				return { Zoom, Wrapped(Px >= 0 ? Px / Edge : -1, Zoom), Py / Edge };
			}

			int IndexOf(int I, int J) const
			{
				const int Last = (1 << Zoom) * Edge - 1;
				return (std::min(Y + J, Last) % Edge) * Edge + ((X + I) % Edge + Edge) % Edge;
			}
		};

		void AddKeys(const FSpot& Spot, std::vector<FPictureKey>& Out)
		{
			for (int J = 0; J < 2; ++J) for (int I = 0; I < 2; ++I) Out.push_back(Spot.KeyOf(I, J));
		}

		void Unique(std::vector<FPictureKey>& Keys)
		{
			std::sort(Keys.begin(), Keys.end());
			Keys.erase(std::unique(Keys.begin(), Keys.end()), Keys.end());
		}

		struct FSquare { double West, South, Size; };
		FSquare SquareOf(const FTile& Tile)
		{
			const double Size = 180.0 / double(1 << Tile.Level);
			return { -180.0 + Tile.X * Size, -90.0 + Tile.Y * Size, Size };
		}

		int ZoomOf(int Level) { return std::clamp(Level - 1, 0, DeepestZoom); }

		template <typename T> void Put(std::vector<std::uint8_t>& Out, const T& Value)
		{
			const auto* From = reinterpret_cast<const std::uint8_t*>(&Value);
			Out.insert(Out.end(), From, From + sizeof(T));
		}

		std::uint16_t ZigZag(int Value) { return std::uint16_t((Value << 1) ^ (Value >> 31)); }

		/** A direction in two bytes. */
		std::array<std::uint8_t, 2> Folded(const Zoomies::FVec3& N)
		{
			const double Sum = std::abs(N.X) + std::abs(N.Y) + std::abs(N.Z);
			double X = N.X / Sum, Y = N.Y / Sum;
			if (N.Z < 0)
			{
				const double Old = X;
				X = (1.0 - std::abs(Y)) * (Old < 0 ? -1.0 : 1.0);
				Y = (1.0 - std::abs(Old)) * (Y < 0 ? -1.0 : 1.0);
			}
			const auto Byte = [](double V) { return std::uint8_t(std::lround((std::clamp(V, -1.0, 1.0) * 0.5 + 0.5) * 255.0)); };
			return { Byte(X), Byte(Y) };
		}
	}

	bool FTile::IsOnEarth() const
	{
		return Level >= 0 && Level <= DeepestLevel && X >= 0 && Y >= 0 && X < (2 << Level) && Y < (1 << Level);
	}

	FSheet ReadSheet(const FPictureKey& Key, const std::uint8_t* Pixels, int BytesPerPixel, const FSeas& Seas)
	{
		FSheet Sheet(Edge * Edge);
		for (int I = 0; I < Edge * Edge; ++I)
		{
			const std::uint8_t* P = Pixels + I * BytesPerPixel;
			Sheet[I] = float(P[0] * 256.0 + P[1] + P[2] / 256.0 - 32768.0);
		}

		const double Wide = double(1 << Key.Zoom);
		const auto LonAt = [&](double I) { return (Key.X + (I + 0.5) / Edge) / Wide * 360.0 - 180.0; };
		const auto LatAt = [&](double J) { return LatOfRow(Key.Y + (J + 0.5) / Edge, Key.Zoom); };

		for (const FPad& Pad : Pads)
		{
			constexpr double Metres = 111195.0;
			const double Across = Metres * std::cos(Pad.Lat * Radians);
			const auto East = [&](double I) { return (LonAt(I) - Pad.Lon) * Across; };
			const auto North = [&](double J) { return (LatAt(J) - Pad.Lat) * Metres; };
			if (East(Edge) < Pad.West - Pad.Blend || East(-1) > Pad.East + Pad.Blend || North(-1) < Pad.South - Pad.Blend || North(Edge) > Pad.North + Pad.Blend) continue;
			for (int J = 0; J < Edge; ++J)
			{
				const double V = North(J), OutV = std::max({ Pad.South - V, V - Pad.North, 0.0 });
				if (OutV >= Pad.Blend) continue;
				for (int I = 0; I < Edge; ++I)
				{
					const double U = East(I), Out = std::hypot(OutV, std::max({ Pad.West - U, U - Pad.East, 0.0 }));
					if (Out >= Pad.Blend) continue;
					const double T = Out / Pad.Blend, Keep = T * T * (3.0 - 2.0 * T);
					float& Height = Sheet[J * Edge + I];
					Height = float(Pad.Altitude + (Height - Pad.Altitude) * Keep);
				}
			}
		}

		for (int J = 0; J < Edge; ++J)
		{
			const double Lat = LatAt(J);
			for (int I = 0; I < Edge; ++I)
			{
				float& Height = Sheet[J * Edge + I];
				// Under the southern ice shelves the tiles hold the sea bed, and no dry land there lies below the sea.
				if (Height < 0) Height = Lat < Ice ? 0.0f : std::max(Height, float(Seas.Floor(Lat, LonAt(I))));
			}
		}
		return Sheet;
	}

	FSheet Quarter(const FPictureKey& Key, const FSheet& Parent)
	{
		FSheet Sheet(Edge * Edge);
		const double X0 = (Key.X & 1) * (Edge / 2) - 0.25, Y0 = (Key.Y & 1) * (Edge / 2) - 0.25;
		const auto At = [&Parent](int I, int J) { return double(Parent[std::clamp(J, 0, Edge - 1) * Edge + std::clamp(I, 0, Edge - 1)]); };
		for (int J = 0; J < Edge; ++J) for (int I = 0; I < Edge; ++I)
		{
			const double X = X0 + I * 0.5, Y = Y0 + J * 0.5, Left = std::floor(X), Top = std::floor(Y), Tx = X - Left, Ty = Y - Top;
			const int C = int(Left), R = int(Top);
			Sheet[J * Edge + I] = float((At(C, R) * (1 - Tx) + At(C + 1, R) * Tx) * (1 - Ty) + (At(C, R + 1) * (1 - Tx) + At(C + 1, R + 1) * Tx) * Ty);
		}
		return Sheet;
	}

	std::vector<FPictureKey> SheetsAt(double Lat, double Lon, int Zoom)
	{
		std::vector<FPictureKey> Keys;
		AddKeys(FSpot(Lat, Lon, Zoom), Keys);
		Unique(Keys);
		return Keys;
	}

	double AltitudeAt(double Lat, double Lon, const FFind& Find, int Zoom)
	{
		const FSpot Spot(Lat, Lon, Zoom);
		// Four neighbours, nearly always out of one tile.
		FPictureKey Last{ -1, 0, 0 };
		const FSheet* Sheet = nullptr;
		const auto At = [&](int I, int J)
		{
			const FPictureKey Key = Spot.KeyOf(I, J);
			if (!(Key == Last)) { Sheet = Find(Key); Last = Key; }
			return Sheet ? double((*Sheet)[Spot.IndexOf(I, J)]) : 0.0;
		};
		const double Top = At(0, 0) * (1.0 - Spot.Across) + At(1, 0) * Spot.Across;
		const double Under = At(0, 1) * (1.0 - Spot.Across) + At(1, 1) * Spot.Across;
		const double Altitude = Top * (1.0 - Spot.Down) + Under * Spot.Down;
		// Past the end of the map every column would run to the pole at its own height.
		const double Beyond = std::max(0.0, std::abs(Lat) - MapEnd) / (90.0 - MapEnd);
		return Altitude + ((Lat < 0 ? SouthPole : 0.0) - Altitude) * Beyond;
	}

	std::vector<FPictureKey> SheetsFor(const FTile& Tile)
	{
		const FSquare Square = SquareOf(Tile);
		const double Step = Square.Size / Cells;
		std::vector<FPictureKey> Keys;
		// One point further than the tile on every side, for the slopes at its edge.
		for (int J = -1; J <= Points; ++J) for (int I = -1; I <= Points; ++I)
			AddKeys(FSpot(std::clamp(Square.South + J * Step, -90.0, 90.0), Square.West + I * Step, ZoomOf(Tile.Level)), Keys);
		Unique(Keys);
		return Keys;
	}

	std::vector<std::uint8_t> MakeMesh(const FTile& Tile, const FFind& Find, const FSeaLevel& SeaLevel)
	{
		const FSquare Square = SquareOf(Tile);
		const double Step = Square.Size / Cells;
		const int Zoom = ZoomOf(Tile.Level);
		constexpr int Wide = Points + 2;
		const auto LatOf = [&](int J) { return std::clamp(Square.South + J * Step, -90.0, 90.0); };
		const auto LonOf = [&](int I) { return Square.West + I * Step; };

		std::vector<double> Heights(Wide * Wide);
		const auto H = [&Heights](int I, int J) -> double& { return Heights[(J + 1) * Wide + I + 1]; };
		for (int J = -1; J <= Points; ++J) for (int I = -1; I <= Points; ++I)
			H(I, J) = AltitudeAt(LatOf(J), LonOf(I), Find, Zoom) + SeaLevel(LatOf(J), LonOf(I));

		double Low = 1e9, High = -1e9;
		for (int J = 0; J < Points; ++J) for (int I = 0; I < Points; ++I) { Low = std::min(Low, H(I, J)); High = std::max(High, H(I, J)); }

		// The format wants every corner numbered in the order in which the triangles first use it.
		std::vector<int> Number(Points * Points, -1), Order;
		std::vector<std::uint16_t> Indices;
		Order.reserve(Points * Points);
		Indices.reserve(Cells * Cells * 6);
		int Next = 0;
		const auto Use = [&](int I, int J)
		{
			int& N = Number[J * Points + I];
			if (N < 0) { N = int(Order.size()); Order.push_back(J * Points + I); }
			Indices.push_back(std::uint16_t(Next - N));
			if (N == Next) ++Next;
		};
		for (int J = 0; J < Cells; ++J) for (int I = 0; I < Cells; ++I)
		{
			Use(I, J); Use(I + 1, J); Use(I + 1, J + 1);
			Use(I, J); Use(I + 1, J + 1); Use(I, J + 1);
		}

		std::vector<std::uint8_t> Out;
		Out.reserve(100000);
		const double MidLat = Square.South + Square.Size / 2, MidLon = Square.West + Square.Size / 2;
		const Zoomies::FVec3 Middle = Zoomies::GeoToEcef({ MidLon, MidLat, (Low + High) / 2 });
		double Radius = 0;
		for (int J = 0; J < Points; J += Cells / 4) for (int I = 0; I < Points; I += Cells / 4) for (const double Height : { Low, High })
		{
			const Zoomies::FVec3 P = Zoomies::GeoToEcef({ LonOf(I), LatOf(J), Height });
			Radius = std::max(Radius, std::sqrt((P.X - Middle.X) * (P.X - Middle.X) + (P.Y - Middle.Y) * (P.Y - Middle.Y) + (P.Z - Middle.Z) * (P.Z - Middle.Z)));
		}
		for (const double V : { Middle.X, Middle.Y, Middle.Z }) Put(Out, V);
		Put(Out, float(Low));
		Put(Out, float(High));
		for (const double V : { Middle.X, Middle.Y, Middle.Z, Radius }) Put(Out, V);
		// The point that tells when the tile is behind the horizon. Cesium's native code works that out by itself.
		for (const double V : { Middle.X, Middle.Y, Middle.Z }) Put(Out, V / Zoomies::EquatorRadius);

		Put(Out, std::uint32_t(Order.size()));
		const double Range = std::max(High - Low, 0.001);
		const auto Stream = [&](const auto& ValueOf)
		{
			int Before = 0;
			for (const int At : Order)
			{
				const int Value = ValueOf(At % Points, At / Points);
				Put(Out, ZigZag(Value - Before));
				Before = Value;
			}
		};
		Stream([](int I, int) { return (I * 32767 + Cells / 2) / Cells; });
		Stream([](int, int J) { return (J * 32767 + Cells / 2) / Cells; });
		Stream([&](int I, int J) { return int(std::lround((H(I, J) - Low) / Range * 32767.0)); });

		Put(Out, std::uint32_t(Indices.size() / 3));
		for (const std::uint16_t Index : Indices) Put(Out, Index);

		const auto Side = [&](int I0, int J0, int DI, int DJ)
		{
			Put(Out, std::uint32_t(Points));
			for (int K = 0; K < Points; ++K) Put(Out, std::uint16_t(Number[(J0 + K * DJ) * Points + I0 + K * DI]));
		};
		Side(0, 0, 0, 1);
		Side(0, 0, 1, 0);
		Side(Cells, 0, 0, 1);
		Side(0, Cells, 1, 0);

		// Extension 1: a normal for each corner, from the slope of the ground, so that no seam shows between tiles.
		Out.push_back(1);
		Put(Out, std::uint32_t(Order.size() * 2));
		for (const int At : Order)
		{
			const int I = At % Points, J = At / Points;
			const double Lat = LatOf(J) * Radians, Lon = LonOf(I) * Radians, Metres = Step * Radians * Zoomies::EquatorRadius;
			const double Up = LatOf(J + 1) - LatOf(J - 1);
			const double East = (H(I + 1, J) - H(I - 1, J)) / (2.0 * Metres * std::max(std::cos(Lat), 1e-3));
			const double North = (H(I, J + 1) - H(I, J - 1)) / (Up * Radians * Zoomies::EquatorRadius);
			const double SinLat = std::sin(Lat), CosLat = std::cos(Lat), SinLon = std::sin(Lon), CosLon = std::cos(Lon);
			const auto Folds = Folded({
				CosLat * CosLon + East * SinLon + North * SinLat * CosLon,
				CosLat * SinLon - East * CosLon + North * SinLat * SinLon,
				SinLat - North * CosLat });
			Out.insert(Out.end(), Folds.begin(), Folds.end());
		}
		return Out;
	}

	std::string LayerJson()
	{
		std::string Json = R"({"tilejson":"2.1.0","name":"Earth Zoomies terrain","version":"1.0.0","format":"quantized-mesh-1.0","scheme":"tms","projection":"EPSG:4326","bounds":[-180,-90,180,90],)"
			R"("extensions":["octvertexnormals"],"attribution":"Terrain: Mapzen, USGS 3DEP, SRTM, GMTED2010, ETOPO1 and others","tiles":["{z}/{x}/{y}.terrain"],"available":[)";
		for (int Level = 0; Level <= DeepestLevel; ++Level)
		{
			if (Level) Json += ',';
			Json += "[{\"startX\":0,\"startY\":0,\"endX\":" + std::to_string((2 << Level) - 1) + ",\"endY\":" + std::to_string((1 << Level) - 1) + "}]";
		}
		return Json + "]}";
	}
}
