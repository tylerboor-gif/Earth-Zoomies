#include "Photos.h"

#include <algorithm>
#include <array>
#include <cmath>

#include "PhotoAreas.h"

namespace ZoomiesTerrain
{
	namespace
	{
		constexpr double Pi = 3.14159265358979323846;
		constexpr int DeepestWorld = 13, DeepestAir = 16, DeepestStreets = 14;
		constexpr std::size_t MostBytes = 96u << 20;

		FAreaRings Boxes(std::initializer_list<std::array<float, 4>> All)
		{
			FAreaRings Out;
			for (const auto& [West, South, East, North] : All) Out.push_back({ { West, South }, { East, South }, { East, North }, { West, North } });
			return Out;
		}

		struct FSurvey
		{
			EPhotoSource Source;
			/** From this level of tiles on its photos are from the air, and finer than those from space. Further up some have other pictures in other colours. */
			int First;
			/** Its colours are compared at this zoom, the coarsest that looks like all finer ones. */
			int ToneZoom;
			/** The planes looked through some kilometres of bright air. */
			float Haze[3];
			FAreaRings Area;
			/** Made of photos of many years, side by side. Haze and contrast are then found for each cell. */
			bool bPatchwork = false;
		};
		/** Who has air photos where. The first one that has something at a spot is taken. Black, white or clear is nothing. */
		const std::vector<FSurvey>& Surveys()
		{
			static const std::vector<FSurvey> All =
			{
				{ EPhotoSource::America, 12, 12, { 0.040f, 0.050f, 0.046f }, Boxes({ { -124.9f, 24.4f, -66.8f, 49.4f }, { -160.4f, 18.8f, -154.7f, 22.3f }, { -67.4f, 17.8f, -65.2f, 18.6f } }) },
				{ EPhotoSource::France, 12, 13, { 0.014f, 0.018f, 0.021f }, FranceArea },
				{ EPhotoSource::Switzerland, 12, 12, { 0.008f, 0.010f, 0.008f }, SwitzerlandArea },
				{ EPhotoSource::Spain, 13, 14, { 0.014f, 0.017f, 0.012f }, SpainArea },
				{ EPhotoSource::Japan, 13, 14, { 0, 0, 0 }, JapanArea, true },
			};
			return All;
		}
		const FSurvey& SurveyOf(EPhotoSource Source) { return *std::find_if(Surveys().begin(), Surveys().end(), [Source](const FSurvey& One) { return One.Source == Source; }); }

		/** Where a line of latitude goes in and out of an area, from the west. */
		std::vector<double> CrossingsOf(const FAreaRings& Area, double Lat)
		{
			std::vector<double> Out;
			for (const auto& Ring : Area) for (std::size_t I = 0, J = Ring.size() - 1; I < Ring.size(); J = I++)
			{
				const FAreaPoint &A = Ring[I], &B = Ring[J];
				if ((A.Lat > Lat) != (B.Lat > Lat)) Out.push_back((double(B.Lon) - A.Lon) * (Lat - A.Lat) / (double(B.Lat) - A.Lat) + A.Lon);
			}
			std::sort(Out.begin(), Out.end());
			return Out;
		}

		struct FSquare { double West, North, Size; };
		FSquare SquareOf(const FTile& Tile)
		{
			const double Size = 180.0 / double(1 << Tile.Level);
			return { -180.0 + Tile.X * Size, -90.0 + (Tile.Y + 1) * Size, Size };
		}

		/** Column and row of the web map, with fractions. */
		double ColumnOf(double Lon, int Zoom) { return (Lon + 180.0) / 360.0 * double(1 << Zoom); }
		double RowOf(double Lat, int Zoom) { return (1.0 - std::asinh(std::tan(std::clamp(Lat, -85.05, 85.05) * Pi / 180.0)) / Pi) / 2.0 * double(1 << Zoom); }

		void AddWebTiles(const FSquare& Square, EPhotoSource Source, int Zoom, std::vector<FPhotoKey>& Out)
		{
			const int Last = (1 << Zoom) - 1;
			// Half a pixel further, for blending with the neighbours.
			const double Half = Square.Size / Edge / 2.0;
			const int X0 = std::max(0, int(std::floor(ColumnOf(Square.West - Half, Zoom)))), X1 = std::min(Last, int(std::floor(ColumnOf(Square.West + Square.Size + Half, Zoom))));
			const int Y0 = std::max(0, int(std::floor(RowOf(Square.North + Half, Zoom)))), Y1 = std::min(Last, int(std::floor(RowOf(Square.North - Square.Size - Half, Zoom))));
			for (int Y = Y0; Y <= Y1; ++Y) for (int X = X0; X <= X1; ++X) Out.push_back({ Source, Zoom, X, Y });
		}

		FPhotoKey WorldFor(const FTile& Tile)
		{
			const int Up = std::max(0, Tile.Level - DeepestWorld), Level = Tile.Level - Up;
			return { EPhotoSource::World, Level, Tile.X >> Up, (1 << Level) - 1 - (Tile.Y >> Up) };
		}

		int StreetsZoom(const FTile& Tile) { return std::clamp(Tile.Level - 1, 0, DeepestStreets); }

		bool Touches(const FAreaRings& Area, const FSquare& Square)
		{
			for (int I = 0; I <= 8; ++I)
			{
				const std::vector<double> At = CrossingsOf(Area, Square.North - Square.Size * I / 8.0);
				for (std::size_t K = 0; K + 1 < At.size(); K += 2) if (At[K] < Square.West + Square.Size && At[K + 1] > Square.West) return true;
			}
			return false;
		}

		/** The French survey is white where it has nothing. That becomes clear, but snow with anything in it stays. */
		void ClearWhite(FPixels& Pixels)
		{
			constexpr int Block = 8, Across = Edge / Block;
			const auto SumAt = [&Pixels](int X, int Y) { const std::uint8_t* P = Pixels.Bytes.data() + (std::size_t(Y) * Edge + std::size_t(X)) * 4; return P[0] + P[1] + P[2]; };
			std::array<bool, Across * Across> Empty;
			for (int B = 0; B < Across * Across; ++B)
			{
				bool& bAll = Empty[std::size_t(B)] = true;
				for (int K = 0; bAll && K < Block * Block; ++K) bAll = SumAt(B % Across * Block + K % Block, B / Across * Block + K / Block) >= 762;
			}
			for (int Y = 0; Y < Edge; ++Y) for (int X = 0; X < Edge; ++X)
			{
				// Its edge runs through a block, and packing has left that a little gray.
				bool bBeside = false;
				for (int K = 0; K < 9 && !bBeside; ++K)
				{
					const int Bx = X / Block + K % 3 - 1, By = Y / Block + K / 3 - 1;
					bBeside = Bx >= 0 && By >= 0 && Bx < Across && By < Across && Empty[std::size_t(By * Across + Bx)];
				}
				if (bBeside && SumAt(X, Y) >= 720) Pixels.Bytes[(std::size_t(Y) * Edge + std::size_t(X)) * 4 + 3] = 0;
			}
		}

		std::array<float, 256> MakeLinear()
		{
			std::array<float, 256> Table;
			for (int I = 0; I < 256; ++I)
			{
				const double C = I / 255.0;
				Table[std::size_t(I)] = float(C <= 0.04045 ? C / 12.92 : std::pow((C + 0.055) / 1.055, 2.4));
			}
			return Table;
		}
		const std::array<float, 256>& Linear() { static const std::array<float, 256> Table = MakeLinear(); return Table; }

		/** Back to a byte, by a table that is finest in the dark. */
		std::uint8_t ToByte(float Value)
		{
			static const std::array<std::uint8_t, 4096> Table = []
			{
				std::array<std::uint8_t, 4096> T;
				for (int I = 0; I < 4096; ++I)
				{
					const double L = (I / 4095.0) * (I / 4095.0), C = L <= 0.0031308 ? L * 12.92 : 1.055 * std::pow(L, 1 / 2.4) - 0.055;
					T[std::size_t(I)] = std::uint8_t(std::lround(std::clamp(C, 0.0, 1.0) * 255.0));
				}
				return T;
			}();
			return Table[std::size_t(std::sqrt(std::clamp(Value, 0.0f, 1.0f)) * 4095.0f + 0.5f)];
		}

		float LightOf(const float (&C)[3]) { return C[0] * 0.2126f + C[1] * 0.7152f + C[2] * 0.0722f; }

		/** Four neighbours in a picture, held at its edge. Out: linear colour. Returns the darkest neighbour's sum of bytes. */
		int Sample(const FPixels& From, double X, double Y, float (&Out)[3])
		{
			const std::array<float, 256>& Table = Linear();
			X = std::clamp(X - 0.5, 0.0, Edge - 1.0);
			Y = std::clamp(Y - 0.5, 0.0, Edge - 1.0);
			const int Left = std::min(int(X), Edge - 2), Top = std::min(int(Y), Edge - 2);
			const float Fx = float(X - Left), Fy = float(Y - Top);
			const float Weight[4] = { (1 - Fx) * (1 - Fy), Fx * (1 - Fy), (1 - Fx) * Fy, Fx * Fy };
			int Darkest = 765;
			Out[0] = Out[1] = Out[2] = 0;
			for (int K = 0; K < 4; ++K)
			{
				const std::uint8_t* P = From.Bytes.data() + (std::size_t(Top + K / 2) * Edge + std::size_t(Left + K % 2)) * std::size_t(From.BytesPerPixel);
				for (int C = 0; C < 3; ++C) Out[C] += Table[P[C]] * Weight[K];
				// Along the border the pictures are clear instead of black.
				Darkest = std::min(Darkest, From.BytesPerPixel == 4 && P[3] < 255 ? 0 : P[0] + P[1] + P[2]);
			}
			return Darkest;
		}
	}

	namespace
	{
		float LiftOf(float Light)
		{
			// Too slow to work out for each pixel. Even steps of the root are finest in the dark, where it is steepest.
			static const std::array<float, 1026> Table = []
			{
				std::array<float, 1026> T;
				const auto Step = [](double From, double To, double At) { At = std::clamp((At - From) / (To - From), 0.0, 1.0); return At * At * (3.0 - 2.0 * At); };
				for (int I = 0; I < 1026; ++I)
				{
					// Roofs and dry fields burn out in full sun, so they lose a quarter. Snow and salt stay white.
					const double L = std::max(I / 1024.0 * (I / 1024.0), 0.0005);
					T[std::size_t(I)] = float(0.66 * std::pow(L, -0.30) * (1.0 - 0.27 * Step(0.06, 0.30, L) * (1.0 - Step(0.4, 1.0, L))));
				}
				return T;
			}();
			const float At = std::sqrt(std::min(Light, 1.0f)) * 1024.0f;
			const int I = int(At);
			return Table[std::size_t(I)] + (Table[std::size_t(I) + 1] - Table[std::size_t(I)]) * (At - float(I));
		}
	}

	void ClearAirPhoto(float (&Colour)[3], EPhotoSource Source)
	{
		const FSurvey& Survey = SurveyOf(Source);
		if (Survey.bPatchwork) return;
		const float (&Haze)[3] = Survey.Haze;
		for (int C = 0; C < 3; ++C) Colour[C] = std::max(Colour[C] - Haze[C], 0.0f);
		const float Light = LightOf(Colour);
		for (float& C : Colour) C = std::max(0.0f, Light + (C - Light) * 0.9f) * 0.95f + 0.004f;
	}

	void ClearSpacePhoto(float (&Colour)[3])
	{
		// Its makers deepened the shade and the colours. A forest is not black, nor a desert orange.
		const float Light = std::max(LightOf(Colour), 0.0005f), Lift = LiftOf(Light);
		for (float& C : Colour) C = std::max(0.0f, Light + (C - Light) * 0.62f) * Lift;
		// Dry grass and soil are tan. With the blue of the air on top, a brown any redder than this turns pink.
		if (const float Red = Colour[0] - Colour[1]; Red > 0.0f)
		{
			Colour[0] -= 0.15f * Red;
			Colour[1] += 0.12f * Red;
			Colour[2] -= std::min(0.5f * Red, 0.3f * Colour[2]);
		}
	}

	FTones MatchTones(const std::function<bool(double U, double V, float (&Have)[3], float (&Want)[3])>& Colours, bool bPatchwork)
	{
		constexpr int Cells = FTones::Across, Spots = 12;
		// The whole tile's means stand in where a cell has too little to go by.
		double Have[Cells * Cells + 1][3] = {}, Want[Cells * Cells + 1][3] = {};
		double HaveSquares[Cells * Cells + 1] = {}, WantSquares[Cells * Cells + 1] = {};
		int Count[Cells * Cells + 1] = {};
		for (int J = 0; J < Cells * Spots; ++J) for (int I = 0; I < Cells * Spots; ++I)
		{
			float A[3], B[3];
			if (!Colours((I + 0.5) / (Cells * Spots), (J + 0.5) / (Cells * Spots), A, B)) continue;
			for (const int Cell : { J / Spots * Cells + I / Spots, Cells * Cells })
			{
				++Count[Cell];
				HaveSquares[Cell] += double(LightOf(A)) * LightOf(A);
				WantSquares[Cell] += double(LightOf(B)) * LightOf(B);
				for (int C = 0; C < 3; ++C) { Have[Cell][C] += A[C]; Want[Cell][C] += B[C]; }
			}
		}
		const auto By = [&](int Cell, int C) { return Count[Cell] < Spots ? 1.0 : std::clamp((Want[Cell][C] + 0.004 * Count[Cell]) / (Have[Cell][C] + 0.004 * Count[Cell]), 0.35, 2.5); };
		FTones Out;
		for (int Cell = 0; Cell < Cells * Cells; ++Cell) for (int C = 0; C < 3; ++C)
			Out.By[Cell][C] = float(By(Count[Cell] < Spots * Spots / 5 ? Cells * Cells : Cell, C));
		if (bPatchwork && Count[Cells * Cells] >= Spots) for (int Cell = 0; Cell < Cells * Cells; ++Cell)
		{
			const int From = Count[Cell] < Spots * Spots / 5 ? Cells * Cells : Cell;
			const double N = Count[From];
			const auto Spread = [N](const double (&Sum)[3], double Squares) { const double Mean = (Sum[0] * 0.2126 + Sum[1] * 0.7152 + Sum[2] * 0.0722) / N; return std::sqrt(std::max(Squares / N - Mean * Mean, 0.0)); };
			const double Gain = std::clamp((Spread(Want[From], WantSquares[From]) + 0.002) / (Spread(Have[From], HaveSquares[From]) + 0.002), 0.35, 2.5);
			for (int C = 0; C < 3; ++C)
			{
				Out.By[Cell][C] = float(Gain);
				Out.Add[Cell][C] = float((Want[From][C] - Gain * Have[From][C]) / N);
			}
		}
		return Out;
	}

	FPhotoPlace PlaceOf(const FPhotoKey& Key)
	{
		const std::string Z = std::to_string(Key.Zoom), X = std::to_string(Key.X), Y = std::to_string(Key.Y), End = "-" + Z + "-" + X + "-" + Y + ".jpg";
		const auto Asked = [&](const char* Service, const char* Layer, const char* Style, const char* Set)
		{
			return std::string(Service) + "?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=" + Layer + "&STYLE=" + Style + "&TILEMATRIXSET=" + Set + "&FORMAT=image/jpeg&TILEMATRIX=" + Z + "&TILEROW=" + Y + "&TILECOL=" + X;
		};
		switch (Key.Source)
		{
		case EPhotoSource::America: return { "america" + End, "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/" + Z + "/" + Y + "/" + X };
		case EPhotoSource::France: return { "france" + End, Asked("https://data.geopf.fr/wmts", "ORTHOIMAGERY.ORTHOPHOTOS", "normal", "PM") };
		case EPhotoSource::Switzerland: return { "switzerland" + End, "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/" + Z + "/" + X + "/" + Y + ".jpeg" };
		case EPhotoSource::Spain: return { "spain" + End, Asked("https://www.ign.es/wmts/pnoa-ma", "OI.OrthoimageCoverage", "default", "GoogleMapsCompatible") };
		case EPhotoSource::Japan: return { "japan" + End, "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/" + Z + "/" + X + "/" + Y + ".jpg" };
		default: return { "world" + End, "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025/default/WGS84/" + Z + "/" + Y + "/" + X + ".jpg" };
		}
	}

	void FPhotoService::MakePhoto(const FTile& Tile, std::function<void(std::vector<std::uint8_t>)> Done)
	{
		const FSquare Square = SquareOf(Tile);
		std::vector<FPhotoKey> Keys;
		for (const FSurvey& Survey : Surveys())
		{
			if (Tile.Level < Survey.First || !Touches(Survey.Area, Square)) continue;
			AddWebTiles(Square, Survey.Source, std::min(Tile.Level + 1, DeepestAir), Keys);
			// And half a cell further, for the tones between two tiles.
			const double More = 360.0 / double(1 << Survey.ToneZoom) / FTones::Across / 2.0;
			const std::size_t Before = Keys.size();
			AddWebTiles({ Square.West - More, Square.North + More, Square.Size + 2.0 * More }, EPhotoSource::Tone, Survey.ToneZoom, Keys);
			for (std::size_t I = Before; I < Keys.size(); ++I) Keys[I].Of = Survey.Source;
		}
		if (Keys.empty()) Keys.push_back(WorldFor(Tile));
		AddWebTiles(Square, EPhotoSource::Streets, StreetsZoom(Tile), Keys);

		Gather(std::move(Keys), [Self = shared_from_this(), Tile, Done = std::move(Done)](FPieces Pieces)
		{
			Self->Helpers.Work([Self, Tile, Done, Pieces = std::move(Pieces)]
			{
				bool bWantsWorld = false;
				std::vector<std::uint8_t> File = Self->Draw(Tile, Pieces, bWantsWorld);
				if (!bWantsWorld) { Done(std::move(File)); return; }
				// Along the border and the coast, the air photos end within the tile.
				const FPhotoKey World = WorldFor(Tile);
				Self->Get(World, [Self, Tile, Done, Pieces, World](FPiecePtr Piece)
				{
					Self->Helpers.Work([Self, Tile, Done, Pieces = Pieces, World, Piece]() mutable
					{
						Pieces[World] = Piece;
						bool bAgain = false;
						Done(Self->Draw(Tile, Pieces, bAgain));
					});
				});
			});
		});
	}

	void FPhotoService::Recolour(const FOwnPhoto& Photo, std::function<void()> Done)
	{
		constexpr int Zoom = 14, Level = 13;
		const double Across = 360.0 / double(1 << Zoom), West = -180.0 + Photo.X * Across, Step = 180.0 / double(1 << Level);
		const auto LatOf = [Photo](double V) { return std::atan(std::sinh(Pi * (1.0 - 2.0 * (Photo.Y + V) / double(1 << Zoom)))) * 180.0 / Pi; };
		const int X = int((West + Across / 2.0 + 180.0) / Step), First = int((LatOf(1) + 90.0) / Step), Last = int((LatOf(0) + 90.0) / Step);
		// The homes take their photo from the same survey.
		const double MiddleLat = LatOf(0.5), MiddleLon = West + Across / 2.0;
		EPhotoSource Source = EPhotoSource::America;
		for (const FSurvey& Survey : Surveys())
			if (Touches(Survey.Area, { MiddleLon, MiddleLat, 0.0001 })) { Source = Survey.Source; break; }
		struct FGathering { std::mutex Lock; std::map<int, std::vector<std::uint8_t>> Files; int Missing; };
		const auto All = std::make_shared<FGathering>();
		All->Missing = Last - First + 1;
		for (int Row = First; Row <= Last; ++Row) MakePhoto({ Level, X, Row }, [Self = shared_from_this(), All, Row, Photo, Step, LatOf, Source, Done](std::vector<std::uint8_t> File)
		{
			{
				std::lock_guard<std::mutex> Hold(All->Lock);
				All->Files[Row] = std::move(File);
				if (--All->Missing) return;
			}
			Self->Helpers.Work([All, Photo, Step, LatOf, Source, Done]
			{
				const std::array<float, 256>& Table = Linear();
				const auto PixelAt = [&Photo](double U, double V) { return Photo.Pixels + (std::size_t(V * Photo.Size) * std::size_t(Photo.Size) + std::size_t(U * Photo.Size)) * std::size_t(Photo.BytesPerPixel); };
				const FTones Tones = MatchTones([&](double U, double V, float (&Have)[3], float (&Want)[3])
				{
					const double Down = (LatOf(V) + 90.0) / Step;
					const std::vector<std::uint8_t>& File = All->Files[int(Down)];
					if (File.empty()) return false;
					const std::uint8_t* Ground = File.data() + 18 + (std::size_t((1.0 - (Down - int(Down))) * (Edge - 0.01)) * Edge + std::size_t(U * Edge)) * 4;
					if (Ground[3] > 30) return false;
					// Single pixels are noise. A small block of them is not.
					const double Reach = 1.0 / (FTones::Across * 12 * 3);
					Have[0] = Have[1] = Have[2] = 0;
					for (int K = 0; K < 9; ++K)
					{
						const std::uint8_t* P = PixelAt(U + (K % 3 - 1) * Reach, V + (K / 3 - 1) * Reach);
						for (int C = 0; C < 3; ++C) Have[C] += Table[P[C]] / 9.0f;
					}
					ClearAirPhoto(Have, Source);
					for (int C = 0; C < 3; ++C) Want[C] = Table[Ground[2 - C]];
					return true;
				}, SurveyOf(Source).bPatchwork);
				for (int J = 0; J < Photo.Size; ++J)
				{
					const double Row = std::clamp((J + 0.5) / Photo.Size * FTones::Across - 0.5, 0.0, FTones::Across - 1.001);
					for (int I = 0; I < Photo.Size; ++I)
					{
						const double Column = std::clamp((I + 0.5) / Photo.Size * FTones::Across - 0.5, 0.0, FTones::Across - 1.001);
						const int Cell = int(Row) * FTones::Across + int(Column);
						const float Fx = float(Column - int(Column)), Fy = float(Row - int(Row));
						std::uint8_t* P = Photo.Pixels + (std::size_t(J) * std::size_t(Photo.Size) + std::size_t(I)) * std::size_t(Photo.BytesPerPixel);
						float Colour[3] = { Table[P[0]], Table[P[1]], Table[P[2]] };
						ClearAirPhoto(Colour, Source);
						for (int C = 0; C < 3; ++C)
						{
							const auto Blend = [&](const float (&Of)[FTones::Across * FTones::Across][3]) { return (Of[Cell][C] * (1 - Fx) + Of[Cell + 1][C] * Fx) * (1 - Fy) + (Of[Cell + FTones::Across][C] * (1 - Fx) + Of[Cell + FTones::Across + 1][C] * Fx) * Fy; };
							P[C] = ToByte(Colour[C] * Blend(Tones.By) + Blend(Tones.Add));
						}
					}
				}
				Done();
			});
		});
	}

	std::vector<std::uint8_t> FPhotoService::Draw(const FTile& Tile, const FPieces& Pieces, bool& bWantsWorld) const
	{
		const FSquare Square = SquareOf(Tile);
		const double Step = Square.Size / Edge;

		// The photo from space, if it is here, and which part of it.
		const FPhotoKey WorldKey = WorldFor(Tile);
		const auto FoundWorld = Pieces.find(WorldKey);
		const FPiece* World = FoundWorld == Pieces.end() || !FoundWorld->second->bCame ? nullptr : FoundWorld->second.get();
		const FSquare WorldSquare = SquareOf({ WorldKey.Zoom, WorldKey.X, (1 << WorldKey.Zoom) - 1 - WorldKey.Y });

		const int AirZoom = std::min(Tile.Level + 1, DeepestAir), MapZoom = StreetsZoom(Tile);
		// The last tile looked into is nearly always the next one too.
		struct FLast { int X = -1, Y = -1; const FPiece* Piece = nullptr; } Map;
		struct FHere { const FSurvey* Survey; FLast Air, Tone; std::vector<double> Crossings; double ToneRow; };
		std::vector<FHere> Here;
		bool bAny = World != nullptr;
		for (const FSurvey& Survey : Surveys())
		{
			bool bAsked = false;
			for (const auto& [Key, Piece] : Pieces) if (Key.Source == Survey.Source) { bAsked = true; bAny |= Piece->bCame; }
			if (bAsked) Here.push_back({ &Survey, {}, {}, {}, 0 });
		}
		const bool bAir = !Here.empty();
		if (!bAny)
		{
			if (bAir && FoundWorld == Pieces.end()) bWantsWorld = true;
			return {};
		}

		std::vector<std::uint8_t> File(18 + std::size_t(Edge) * Edge * 4);
		// Colours without a table, not packed, 32 bits with a fourth number of 8, from the top.
		File[2] = 2; File[12] = Edge & 255; File[13] = Edge >> 8; File[14] = Edge & 255; File[15] = Edge >> 8; File[16] = 32; File[17] = 0x28;
		std::uint8_t* Out = File.data() + 18;

		const auto Look = [&Pieces](FLast& Last, EPhotoSource Source, int Zoom, int X, int Y, EPhotoSource Of = EPhotoSource::World)
		{
			if (Last.X != X || Last.Y != Y)
			{
				const auto Found = Pieces.find({ Source, Zoom, X, Y, Of });
				Last = { X, Y, Found == Pieces.end() || !Found->second->bCame ? nullptr : Found->second.get() };
			}
			return Last.Piece;
		};
		const int MapLast = (1 << MapZoom) - 1;

		for (int J = 0; J < Edge; ++J)
		{
			const double Lat = Square.North - (J + 0.5) * Step;
			const double AirRow = RowOf(Lat, AirZoom), MapRow = std::clamp(RowOf(Lat, MapZoom) * WaterEdge - 0.5, 0.0, double(MapLast + 1) * WaterEdge - 1.0);
			// The street map ends before the poles.
			const bool bMap = std::abs(Lat) < 85.0;
			for (FHere& One : Here)
			{
				One.Crossings = CrossingsOf(One.Survey->Area, Lat);
				One.ToneRow = RowOf(Lat, One.Survey->ToneZoom) * FTones::Across - 0.5;
			}
			for (int I = 0; I < Edge; ++I, Out += 4)
			{
				const double Lon = Square.West + (I + 0.5) * Step;
				float Colour[3] = { 0, 0, 0 }, Space[3] = { 0, 0, 0 };
				bool bColoured = false;
				for (FHere& One : Here)
				{
					if ((std::lower_bound(One.Crossings.begin(), One.Crossings.end(), Lon) - One.Crossings.begin()) % 2 == 0) continue;
					const double AirColumn = ColumnOf(Lon, AirZoom);
					const int X = int(std::floor(AirColumn)), Y = int(std::floor(AirRow));
					const FPiece* Piece = Look(One.Air, One.Survey->Source, AirZoom, X, Y);
					// Where there is no photo, the picture is black but for the noise of its packing.
					if (!Piece || Sample(Piece->Pixels, (AirColumn - X) * Edge, (AirRow - Y) * Edge, Colour) <= 24) continue;
					bColoured = true;
					ClearAirPhoto(Colour, One.Survey->Source);
					const int Zoom = One.Survey->ToneZoom;
					const double Column = ColumnOf(Lon, Zoom) * FTones::Across - 0.5, Row = One.ToneRow, Left = std::floor(Column), Top = std::floor(Row);
					const float Fx = float(Column - Left), Fy = float(Row - Top), Weight[4] = { (1 - Fx) * (1 - Fy), Fx * (1 - Fy), (1 - Fx) * Fy, Fx * Fy };
					float By[3] = { 0, 0, 0 }, Add[3] = { 0, 0, 0 };
					for (int K = 0; K < 4; ++K)
					{
						const int Cx = int(Left) + K % 2, Cy = int(Top) + K / 2;
						const FPiece* Tones = Look(One.Tone, EPhotoSource::Tone, Zoom, Cx / FTones::Across, Cy / FTones::Across, One.Survey->Source);
						const int Cell = (Cy % FTones::Across) * FTones::Across + Cx % FTones::Across;
						for (int C = 0; C < 3; ++C)
						{
							By[C] += Weight[K] * (Tones ? Tones->Tones.By[Cell][C] : 1.0f);
							if (Tones) Add[C] += Weight[K] * Tones->Tones.Add[Cell][C];
						}
					}
					for (int C = 0; C < 3; ++C) Colour[C] = std::max(0.0f, Colour[C] * By[C] + Add[C]);
					break;
				}
				if (World)
				{
					Sample(World->Pixels, (Lon - WorldSquare.West) / WorldSquare.Size * Edge, (WorldSquare.North - Lat) / WorldSquare.Size * Edge, Space);
					if (!bColoured) for (int C = 0; C < 3; ++C) Colour[C] = Space[C];
					if (!bColoured) ClearSpacePhoto(Colour);
				}

				// How much of the pixel is water, and how much of that is the sea.
				float Wet = 0, Salt = 0;
				bool bKnown = false;
				if (bMap)
				{
					const double Column = std::clamp(ColumnOf(Lon, MapZoom) * WaterEdge - 0.5, 0.0, double(MapLast + 1) * WaterEdge - 1.0);
					// At the finest level a pixel spans two cells of the map.
					const int Px = int(Column), Py = int(MapRow);
					const float Fx = float(Column - Px), Fy = float(MapRow - Py), Weight[4] = { (1 - Fx) * (1 - Fy), Fx * (1 - Fy), (1 - Fx) * Fy, Fx * Fy };
					float Known = 0;
					const FPiece* Only = Px % WaterEdge + 1 < WaterEdge && Py % WaterEdge + 1 < WaterEdge ? Look(Map, EPhotoSource::Streets, MapZoom, Px / WaterEdge, Py / WaterEdge) : nullptr;
					if (Only && Only->Water.empty())
					{
						Known = 1;
						Wet = Only->AllWater != EWaterKind::Land;
						Salt = Only->AllWater == EWaterKind::Sea;
					}
					else for (int K = 0; K < 4; ++K)
					{
						const int Cx = std::min(Px + K % 2, (MapLast + 1) * WaterEdge - 1), Cy = std::min(Py + K / 2, (MapLast + 1) * WaterEdge - 1);
						const FPiece* Piece = Look(Map, EPhotoSource::Streets, MapZoom, Cx / WaterEdge, Cy / WaterEdge);
						if (!Piece) continue;
						Known += Weight[K];
						const EWaterKind Kind = Piece->Water.empty() ? Piece->AllWater : Piece->Water[std::size_t(Cy % WaterEdge) * WaterEdge + std::size_t(Cx % WaterEdge)];
						if (Kind != EWaterKind::Land) Wet += Weight[K];
						if (Kind == EWaterKind::Sea) Salt += Weight[K];
					}
					bKnown = Known > 0.01f;
					if (bKnown) { Wet /= Known; Salt /= Known; }
				}
				if (!bKnown && Lat > -60.0 && Seas.IsOpenSea(Lat, Lon)) Wet = Salt = 1;
				// Ice floats on the sea at both ends of the Earth, and the photo shows it.
				if (Wet > 0 && !bColoured && std::abs(Lat) > 60.0)
				{
					const float Ice = std::clamp((LightOf(Colour) - 0.25f) / 0.15f, 0.0f, 1.0f);
					Wet *= 1 - Ice; Salt *= 1 - Ice;
				}
				if (!bColoured && !World)
				{
					// A photo is missing and nothing stands in: something between a field and a street.
					Colour[0] = 0.10f; Colour[1] = 0.11f; Colour[2] = 0.08f;
				}

				if (Wet > 0)
				{
					const float Sea = Salt / Wet;
					for (int C = 0; C < 3; ++C)
					{
						// Shallow tropical water is bright from space, and should stay so.
						const float Shoal = World && !bAir ? std::max(0.0f, Space[C] - 0.05f) * 0.6f * Sea : 0.0f;
						const float Water = InlandColour[C] + (SeaColour[C] - InlandColour[C]) * Sea + Shoal;
						Colour[C] += (Water - Colour[C]) * Wet;
					}
				}
				else if (!bColoured && bAir && !World) bWantsWorld = true;
				Out[0] = ToByte(Colour[2]);
				Out[1] = ToByte(Colour[1]);
				Out[2] = ToByte(Colour[0]);
				Out[3] = std::uint8_t(std::lround(std::clamp(Wet, 0.0f, 1.0f) * 255.0f));
			}
		}
		if (FoundWorld != Pieces.end()) bWantsWorld = false;
		return File;
	}

	void FPhotoService::Stop()
	{
		std::map<FPhotoKey, std::vector<FTake>> Gone;
		std::lock_guard<std::mutex> Hold(Lock);
		bStopped = true;
		Gone.swap(Waiting);
	}

	void FPhotoService::Gather(std::vector<FPhotoKey> Keys, std::function<void(FPieces)> Done)
	{
		struct FGathering { std::mutex Lock; FPieces Pieces; std::size_t Missing; };
		const auto All = std::make_shared<FGathering>();
		All->Missing = Keys.size();
		for (const FPhotoKey& Key : Keys)
		{
			Get(Key, [All, Key, Done](FPiecePtr Piece)
			{
				{
					std::lock_guard<std::mutex> Hold(All->Lock);
					All->Pieces[Key] = std::move(Piece);
					if (--All->Missing) return;
				}
				Done(std::move(All->Pieces));
			});
		}
	}

	void FPhotoService::Get(const FPhotoKey& Key, FTake Take)
	{
		FPiecePtr Here;
		{
			std::lock_guard<std::mutex> Hold(Lock);
			if (bStopped) return;
			const auto Found = Kept.find(Key);
			if (Found != Kept.end())
			{
				Uses.splice(Uses.begin(), Uses, Found->second.Use);
				Here = Found->second.Piece;
			}
			else
			{
				std::vector<FTake>& Others = Waiting[Key];
				Others.push_back(std::move(Take));
				if (Others.size() > 1) return;
			}
		}
		if (Here) { Take(std::move(Here)); return; }

		if (Key.Source == EPhotoSource::Streets)
		{
			Helpers.FetchStreets(Key, [Self = shared_from_this(), Key](bool bCame, std::vector<std::uint8_t> File)
			{
				Self->Helpers.Work([Self, Key, bCame, File = std::move(File)]
				{
					const auto Piece = std::make_shared<FPiece>();
					Piece->bCame = bCame && DrawWater(File.data(), File.size(), Piece->Water);
					if (!Piece->bCame) Piece->Water.clear();
					if (!Piece->Water.empty() && std::all_of(Piece->Water.begin(), Piece->Water.end(), [&](EWaterKind Kind) { return Kind == Piece->Water[0]; }))
					{
						Piece->AllWater = Piece->Water[0];
						Piece->Water = {};
					}
					Self->Settle(Key, Piece);
				});
			});
			return;
		}
		if (Key.Source == EPhotoSource::Tone) { FindTones(Key); return; }
		Helpers.Fetch(Key, [Self = shared_from_this(), Key](FPixels Pixels)
		{
			const auto Piece = std::make_shared<FPiece>();
			Piece->bCame = Pixels.IsWhole();
			if (Piece->bCame) Piece->Pixels = std::move(Pixels);
			if (Piece->bCame && Key.Source == EPhotoSource::France) ClearWhite(Piece->Pixels);
			Self->Settle(Key, Piece);
		});
	}

	void FPhotoService::FindTones(const FPhotoKey& Key)
	{
		const double Size = 360.0 / double(1 << Key.Zoom), West = -180.0 + Key.X * Size;
		const auto LatOf = [Key](double V) { return std::atan(std::sinh(Pi * (1.0 - 2.0 * (Key.Y + V) / double(1 << Key.Zoom)))) * 180.0 / Pi; };
		// Two and a half times coarser is enough here.
		const int Level = Key.Zoom - 1;
		const double Step = 180.0 / double(1 << Level);
		const FPhotoKey AirKey{ Key.Of, Key.Zoom, Key.X, Key.Y };
		std::vector<FPhotoKey> Keys{ AirKey };
		for (int Y = int((90.0 - LatOf(0)) / Step); Y <= int((90.0 - LatOf(1)) / Step); ++Y) for (int X = int((West + 180.0) / Step); X <= int((West + Size * 0.9999 + 180.0) / Step); ++X)
			Keys.push_back({ EPhotoSource::World, Level, X, Y });
		Gather(std::move(Keys), [Self = shared_from_this(), Key, AirKey, Level, West, Size, Step, LatOf](FPieces Pieces)
		{
			Self->Helpers.Work([Self, Key, AirKey, Level, West, Size, Step, LatOf, Pieces = std::move(Pieces)]
			{
				const auto Piece = std::make_shared<FPiece>();
				Piece->bCame = std::all_of(Pieces.begin(), Pieces.end(), [](const auto& One) { return One.second->bCame; });
				if (Piece->bCame)
				{
					const FPixels& Air = Pieces.at(AirKey)->Pixels;
					Piece->Tones = MatchTones([&](double U, double V, float (&Have)[3], float (&Want)[3])
					{
						if (Sample(Air, U * Edge, V * Edge, Have) <= 24) return false;
						const double X = (West + U * Size + 180.0) / Step, Y = (90.0 - LatOf(V)) / Step;
						const auto World = Pieces.find({ EPhotoSource::World, Level, int(X), int(Y) });
						if (World == Pieces.end()) return false;
						Sample(World->second->Pixels, (X - int(X)) * Edge, (Y - int(Y)) * Edge, Want);
						// Water is drawn anew anyway, and must not colour the shore.
						if (Want[2] > Want[0] * 1.3f && Want[2] > Want[1] * 0.75f && LightOf(Want) < 0.08f) return false;
						ClearAirPhoto(Have, Key.Of);
						ClearSpacePhoto(Want);
						return true;
					}, SurveyOf(Key.Of).bPatchwork);
				}
				Self->Settle(Key, Piece);
			});
		});
	}

	void FPhotoService::Settle(const FPhotoKey& Key, FPiecePtr Piece)
	{
		std::vector<FTake> Takers;
		{
			std::lock_guard<std::mutex> Hold(Lock);
			if (bStopped) return;
			// What didn't come is asked for again next time.
			if (Piece->bCame)
			{
				Uses.push_front(Key);
				Kept[Key] = { Piece, Uses.begin() };
				KeptBytes += Piece->Bytes();
				while (KeptBytes > MostBytes && Kept.size() > 1)
				{
					const auto Oldest = Kept.find(Uses.back());
					KeptBytes -= Oldest->second.Piece->Bytes();
					Kept.erase(Oldest);
					Uses.pop_back();
				}
			}
			const auto Found = Waiting.find(Key);
			if (Found != Waiting.end()) { Takers = std::move(Found->second); Waiting.erase(Found); }
		}
		for (const FTake& Take : Takers) Take(Piece);
	}
}
