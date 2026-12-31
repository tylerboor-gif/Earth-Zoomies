#include "Water.h"

#include <algorithm>
#include <cmath>
#include <limits>
#include <string>

namespace ZoomiesTerrain
{
	namespace
	{
		constexpr int Wide = 1 << DeepestZoom;
		constexpr double Pi = 3.14159265358979323846, EarthRound = 40075016.69;
		constexpr float NoLevel = std::numeric_limits<float>::quiet_NaN();
		/** The shapes are first drawn this fine, about 2 m. */
		constexpr int Fine = FWaterTile::Cells * 2;
		constexpr std::size_t MostKept = 81;
		constexpr int MostUnderWay = 12;

		double RowOf(double Lat) { return (1.0 - std::asinh(std::tan(Lat * Pi / 180.0)) / Pi) / 2.0 * Wide; }
		double TileMetres(double Row) { return EarthRound / Wide / std::cosh(Pi * (1.0 - 2.0 * Row / Wide)); }

		/** Reads protocol buffers. After anything odd, bBroken is set and the rest is empty. */
		struct FReader
		{
			const std::uint8_t* At;
			const std::uint8_t* End;
			bool bBroken = false;

			std::uint64_t Number()
			{
				std::uint64_t Value = 0;
				for (int Shift = 0; Shift < 64 && At < End; Shift += 7)
				{
					const std::uint8_t Byte = *At++;
					Value |= std::uint64_t(Byte & 127) << Shift;
					if (Byte < 128) return Value;
				}
				Break();
				return 0;
			}
			FReader Part()
			{
				const std::uint64_t Size = Number();
				if (Size > std::uint64_t(End - At)) { Break(); return { End, End }; }
				const FReader Result{ At, At + Size };
				At += Size;
				return Result;
			}
			/** The next field's number, or 0 at the end. */
			int Field(int& Type)
			{
				if (At >= End) return 0;
				const std::uint64_t Tag = Number();
				Type = int(Tag & 7);
				if (bBroken || Tag >> 3 == 0 || Tag >> 3 > 100000) { Break(); return 0; }
				return int(Tag >> 3);
			}
			void Skip(int Type)
			{
				if (Type == 0) Number();
				else if (Type == 2) Part();
				else if (Type == 1 || Type == 5)
				{
					const std::ptrdiff_t Size = Type == 1 ? 8 : 4;
					if (End - At < Size) Break(); else At += Size;
				}
				else Break();
			}
			std::string Text() const { return std::string(At, End); }
			void Break() { bBroken = true; At = End; }
		};

		struct FEdge { double X0, Y0, X1, Y1; };

		/** The edges of a feature's rings, in tile units. */
		bool ReadShape(FReader Shape, std::vector<FEdge>& Out)
		{
			std::int64_t X = 0, Y = 0, StartX = 0, StartY = 0;
			const auto Step = [&Shape] { const std::uint64_t N = Shape.Number(); return std::int64_t(N >> 1) ^ -std::int64_t(N & 1); };
			while (Shape.At < Shape.End)
			{
				const std::uint64_t Order = Shape.Number();
				const int Id = int(Order & 7);
				if (Id == 7)
				{
					// The next ring still counts from here, not from the start.
					Out.push_back({ double(X), double(Y), double(StartX), double(StartY) });
					continue;
				}
				if (Id != 1 && Id != 2) return false;
				for (std::uint64_t Count = Order >> 3; Count > 0 && !Shape.bBroken; --Count)
				{
					const std::int64_t OldX = X, OldY = Y;
					X += Step(); Y += Step();
					// A shape can't be larger than the tile and its border. This also keeps the sums from running over.
					if (std::abs(X) > 1 << 24 || std::abs(Y) > 1 << 24) return false;
					if (Id == 1) { StartX = X; StartY = Y; }
					else Out.push_back({ double(OldX), double(OldY), double(X), double(Y) });
				}
			}
			return !Shape.bBroken;
		}

		/** Fills a shape into the grid, by the rule that a ring within a ring is a hole. */
		void Fill(const std::vector<FEdge>& Edges, double Extent, EWaterKind Kind, std::vector<EWaterKind>& Grid)
		{
			std::vector<std::vector<float>> Crossings(Fine);
			const double Scale = Fine / Extent;
			for (const FEdge& Edge : Edges)
			{
				const double Y0 = Edge.Y0 * Scale - 0.5, Y1 = Edge.Y1 * Scale - 0.5, X0 = Edge.X0 * Scale - 0.5, X1 = Edge.X1 * Scale - 0.5;
				if (Y0 == Y1) continue;
				const int First = std::max(0, int(std::ceil(std::min(Y0, Y1)))), Last = std::min(Fine - 1, int(std::ceil(std::max(Y0, Y1))) - 1);
				for (int Row = First; Row <= Last; ++Row) Crossings[Row].push_back(float(X0 + (X1 - X0) * (Row - Y0) / (Y1 - Y0)));
			}
			for (int Row = 0; Row < Fine; ++Row)
			{
				std::vector<float>& Line = Crossings[Row];
				std::sort(Line.begin(), Line.end());
				for (std::size_t I = 0; I + 1 < Line.size(); I += 2)
				{
					const int From = int(std::ceil(std::clamp(Line[I], 0.0f, float(Fine)))), To = int(std::ceil(std::clamp(Line[I + 1], 0.0f, float(Fine))));
					std::fill(Grid.begin() + Row * Fine + From, Grid.begin() + Row * Fine + To, Kind);
				}
			}
		}

		/** Squared distance to the nearest zero, along one line (Felzenszwalb and Huttenlocher). */
		void Spread(std::vector<float>& Line, std::vector<float>& Out, std::vector<int>& Where, std::vector<float>& Bounds)
		{
			const int N = int(Line.size());
			int K = -1;
			for (int Q = 0; Q < N; ++Q)
			{
				if (Line[Q] >= 1e12f) continue;
				float From = -1e12f;
				while (K >= 0)
				{
					const int P = Where[K];
					From = ((Line[Q] + float(Q) * Q) - (Line[P] + float(P) * P)) / (2.0f * (Q - P));
					if (From > Bounds[K]) break;
					--K;
				}
				++K;
				Where[K] = Q;
				Bounds[K] = K ? From : -1e12f;
			}
			if (K < 0) { std::fill(Out.begin(), Out.end(), 1e12f); return; }
			for (int Q = 0, I = 0; Q < N; ++Q)
			{
				while (I < K && Bounds[I + 1] < Q) ++I;
				Out[Q] = float(Q - Where[I]) * (Q - Where[I]) + Line[Where[I]];
			}
		}

		/** Cells to the nearest one that is, or is not, water. */
		std::vector<float> Distances(const std::vector<EWaterKind>& Grid, bool bToWater)
		{
			std::vector<float> Far(Grid.size()), Line(Fine), Out(Fine), Bounds(Fine + 1);
			std::vector<int> Where(Fine);
			for (int X = 0; X < Fine; ++X)
			{
				for (int Y = 0; Y < Fine; ++Y) Line[Y] = (Grid[Y * Fine + X] != EWaterKind::Land) == bToWater ? 0.0f : 1e12f;
				Spread(Line, Out, Where, Bounds);
				for (int Y = 0; Y < Fine; ++Y) Far[Y * Fine + X] = Out[Y];
			}
			for (int Y = 0; Y < Fine; ++Y)
			{
				std::copy_n(Far.begin() + Y * Fine, Fine, Line.begin());
				Spread(Line, Out, Where, Bounds);
				for (int X = 0; X < Fine; ++X) Far[Y * Fine + X] = std::sqrt(Out[X]);
			}
			return Far;
		}

		/** The four points of a grid around a spot, and how much each counts. */
		struct FCorners
		{
			int At[4];
			double Weight[4];
			FCorners(double U, double V, int Size)
			{
				const double X = std::clamp(U * Size - 0.5, 0.0, Size - 1.0), Y = std::clamp(V * Size - 0.5, 0.0, Size - 1.0);
				const int Left = std::min(int(X), Size - 2), Top = std::min(int(Y), Size - 2);
				const double Fx = X - Left, Fy = Y - Top;
				At[0] = Top * Size + Left; At[1] = At[0] + 1; At[2] = At[0] + Size; At[3] = At[2] + 1;
				Weight[0] = (1 - Fx) * (1 - Fy); Weight[1] = Fx * (1 - Fy); Weight[2] = (1 - Fx) * Fy; Weight[3] = Fx * Fy;
			}
		};

		float Pick(std::vector<float>& From, double Share)
		{
			const auto Middle = From.begin() + std::ptrdiff_t((From.size() - 1) * Share);
			std::nth_element(From.begin(), Middle, From.end());
			return *Middle;
		}
	}

	bool DrawWater(const std::uint8_t* Bytes, std::size_t Size, std::vector<EWaterKind>& Grid)
	{
		static_assert(Fine == WaterEdge);
		Grid.assign(std::size_t(Fine) * Fine, EWaterKind::Land);
		FReader File{ Bytes, Bytes + Size };
		int Type = 0;
		while (const int Id = File.Field(Type))
		{
			if (Id != 3 || Type != 2) { File.Skip(Type); continue; }
			FReader Layer = File.Part(), Again = Layer;
			std::string Name;
			std::vector<std::string> Words;
			/** Each value as text, or whether it is true. */
			std::vector<std::pair<std::string, bool>> Values;
			double Extent = 4096;
			// Names and values stand behind the shapes that use them.
			while (const int Part = Layer.Field(Type))
			{
				if (Part == 1 && Type == 2) Name = Layer.Part().Text();
				else if (Part == 3 && Type == 2) Words.push_back(Layer.Part().Text());
				else if (Part == 5 && Type == 0) Extent = double(Layer.Number());
				else if (Part == 4 && Type == 2)
				{
					FReader Value = Layer.Part();
					std::pair<std::string, bool> Is;
					while (const int Sort = Value.Field(Type))
					{
						if (Sort == 1 && Type == 2) Is.first = Value.Part().Text();
						else if (Sort >= 4 && Type == 0) Is.second = Value.Number() != 0;
						else Value.Skip(Type);
					}
					Values.push_back(std::move(Is));
				}
				else Layer.Skip(Type);
			}
			if (Layer.bBroken) return false;
			if (Name != "water") continue;
			if (!(Extent >= 1)) return false;
			while (const int Part = Again.Field(Type))
			{
				if (Part != 2 || Type != 2) { Again.Skip(Type); continue; }
				FReader Feature = Again.Part(), Shape{ nullptr, nullptr };
				std::uint64_t Sort = 0;
				EWaterKind Kind = EWaterKind::Lake;
				bool bWet = true;
				while (const int Of = Feature.Field(Type))
				{
					if (Of == 3 && Type == 0) Sort = Feature.Number();
					else if (Of == 4 && Type == 2) Shape = Feature.Part();
					else if (Of == 2 && Type == 2)
					{
						FReader Tags = Feature.Part();
						while (Tags.At < Tags.End)
						{
							const std::uint64_t Key = Tags.Number(), Value = Tags.Number();
							if (Tags.bBroken || Key >= Words.size() || Value >= Values.size()) return false;
							const auto& [Text, bTrue] = Values[Value];
							if (Words[Key] == "class") Kind = Text == "ocean" ? EWaterKind::Sea : Text == "river" ? EWaterKind::River : EWaterKind::Lake;
							else if (Words[Key] == "brunnel" && Text == "tunnel") bWet = false;
							// A river that runs dry is not one to dive into.
							else if (Words[Key] == "intermittent" && bTrue) bWet = false;
						}
					}
					else Feature.Skip(Type);
				}
				if (Feature.bBroken) return false;
				std::vector<FEdge> Edges;
				if (Sort != 3 || !bWet) continue;
				if (!ReadShape(Shape, Edges)) return false;
				Fill(Edges, Extent, Kind, Grid);
			}
			if (Again.bBroken) return false;
		}
		if (File.bBroken) return false;
		return true;
	}

	FWaterTilePtr FWaterTile::Read(int Row, const std::uint8_t* Bytes, std::size_t Size)
	{
		std::vector<EWaterKind> Grid;
		if (!DrawWater(Bytes, Size, Grid)) return nullptr;

		const auto Tile = std::make_shared<FWaterTile>();
		Tile->bNeedsLevels = std::any_of(Grid.begin(), Grid.end(), [](EWaterKind Kind) { return Kind == EWaterKind::Lake || Kind == EWaterKind::River; });
		if (std::all_of(Grid.begin(), Grid.end(), [&Grid](EWaterKind Kind) { return Kind == Grid[0]; }))
		{
			Tile->All = Grid[0];
			return Tile;
		}
		const std::vector<float> ToWater = Distances(Grid, true), ToLand = Distances(Grid, false);
		Tile->Shores.resize(Cells * Cells);
		Tile->Kinds.resize(Cells * Cells);
		const double Metres = TileMetres(Row + 0.5) / Fine;
		for (int Y = 0; Y < Cells; ++Y) for (int X = 0; X < Cells; ++X)
		{
			double Sum = 0.0;
			EWaterKind Kind = EWaterKind::Land;
			for (int Part = 0; Part < 4; ++Part)
			{
				const std::size_t At = std::size_t(Y * 2 + Part / 2) * Fine + X * 2 + Part % 2;
				const bool bWater = Grid[At] != EWaterKind::Land;
				// The shore runs between two cells, half a cell from the middle of each.
				const double Far = std::min(FarFromShore, (double(bWater ? ToLand[At] : ToWater[At]) - 0.5) * Metres);
				Sum += bWater ? Far : -Far;
				if (bWater) Kind = Grid[At];
			}
			Tile->Shores[Y * Cells + X] = std::int16_t(std::lround(Sum / 4.0 * 10.0));
			Tile->Kinds[Y * Cells + X] = Kind;
		}
		return Tile;
	}

	FWaterTilePtr FWaterTile::WithLevels(const FSheet& Ground) const
	{
		const auto Tile = std::make_shared<FWaterTile>(*this);
		Tile->bNeedsLevels = false;
		Tile->Levels.assign(Blocks * Blocks, NoLevel);
		constexpr int PerPixel = Cells / Edge, PerBlock = Cells / Blocks;
		const auto KindOf = [this](int Cell) { return Kinds.empty() ? All : Kinds[Cell]; };
		const auto GroundAt = [&Ground](int Cell) { return Ground[(Cell / Cells / PerPixel) * Edge + Cell % Cells / PerPixel]; };
		const auto BlockOf = [](int Cell) { return (Cell / Cells / PerBlock) * Blocks + Cell % Cells / PerBlock; };
		// Within 12 m of the shore the pictures mix the bank in.
		const auto IsClear = [this](int Cell) { return Shores.empty() || Shores[Cell] > 120; };

		// A lake is level, so each gets one height.
		std::vector<bool> Seen(Cells * Cells);
		std::vector<int> Lake;
		std::vector<float> Clear, Any;
		for (int Start = 0; Start < Cells * Cells; ++Start)
		{
			if (Seen[Start] || KindOf(Start) != EWaterKind::Lake) continue;
			Lake.assign(1, Start);
			Seen[Start] = true;
			Clear.clear(); Any.clear();
			for (std::size_t I = 0; I < Lake.size(); ++I)
			{
				const int Cell = Lake[I], X = Cell % Cells, Y = Cell / Cells;
				Any.push_back(GroundAt(Cell));
				if (IsClear(Cell)) Clear.push_back(Any.back());
				const auto Go = [&](bool bInside, int Next) { if (bInside && !Seen[Next] && KindOf(Next) == EWaterKind::Lake) { Seen[Next] = true; Lake.push_back(Next); } };
				Go(X > 0, Cell - 1); Go(X + 1 < Cells, Cell + 1); Go(Y > 0, Cell - Cells); Go(Y + 1 < Cells, Cell + Cells);
			}
			const float Level = Clear.empty() ? Pick(Any, 0.25) : Pick(Clear, 0.5);
			for (const int Cell : Lake) Tile->Levels[BlockOf(Cell)] = Level;
		}

		// A river falls along its way. The low part of what is seen around each spot leaves out banks and bridges.
		std::vector<float> Raw(Blocks * Blocks, NoLevel), Around;
		std::vector<std::vector<float>> Samples(Blocks * Blocks);
		for (int Cell = 0; Cell < Cells * Cells; ++Cell) if (KindOf(Cell) == EWaterKind::River) Samples[BlockOf(Cell)].push_back(GroundAt(Cell));
		for (int B = 0; B < Blocks * Blocks; ++B) if (!Samples[B].empty()) Raw[B] = Pick(Samples[B], 0.25);
		constexpr int Reach = 4;
		for (int B = 0; B < Blocks * Blocks; ++B)
		{
			if (std::isnan(Raw[B]) || !std::isnan(Tile->Levels[B])) continue;
			Around.clear();
			for (int Y = std::max(0, B / Blocks - Reach); Y <= std::min(Blocks - 1, B / Blocks + Reach); ++Y)
				for (int X = std::max(0, B % Blocks - Reach); X <= std::min(Blocks - 1, B % Blocks + Reach); ++X)
					if (!std::isnan(Raw[Y * Blocks + X])) Around.push_back(Raw[Y * Blocks + X]);
			Tile->Levels[B] = Pick(Around, 0.35);
		}
		return Tile;
	}

	double FWaterTile::ShoreAt(double U, double V) const
	{
		if (Shores.empty()) return All == EWaterKind::Land ? -FarFromShore : FarFromShore;
		const FCorners Corners(U, V, Cells);
		double Sum = 0.0;
		for (int I = 0; I < 4; ++I) Sum += Shores[Corners.At[I]] * Corners.Weight[I];
		return Sum / 10.0;
	}

	EWaterKind FWaterTile::KindAt(double U, double V) const
	{
		if (Kinds.empty()) return All;
		const FCorners Corners(U, V, Cells);
		EWaterKind Kind = EWaterKind::Land;
		double Most = -1.0;
		for (int I = 0; I < 4; ++I)
		{
			if (Kinds[Corners.At[I]] != EWaterKind::Land && Corners.Weight[I] > Most) { Kind = Kinds[Corners.At[I]]; Most = Corners.Weight[I]; }
		}
		return Kind;
	}

	bool FWaterTile::LevelAt(double U, double V, double& Out) const
	{
		if (Levels.empty()) return false;
		const FCorners Corners(U, V, Blocks);
		double Sum = 0.0, Total = 0.0;
		for (int I = 0; I < 4; ++I)
		{
			if (std::isnan(Levels[Corners.At[I]])) continue;
			Sum += Levels[Corners.At[I]] * (Corners.Weight[I] + 1e-6);
			Total += Corners.Weight[I] + 1e-6;
		}
		if (Total <= 0.0) return false;
		Out = Sum / Total;
		return true;
	}

	const FWaterTile* FWaterService::Want(int X, int Y, std::vector<FSpot>& Wanted)
	{
		if (Y < 0 || Y >= Wide) return nullptr;
		const FSpot Spot((X % Wide + Wide) % Wide, Y);
		FEntry& Entry = Entries[Spot];
		Entry.Used = ++Turn;
		if (!Entry.bLoading && (!Entry.Tile || Entry.Tile->NeedsLevels()) && UnderWay < MostUnderWay && !bStopped && FClock::now() >= Entry.NotBefore)
		{
			Entry.bLoading = true;
			++UnderWay;
			Wanted.push_back(Spot);
		}
		return Entry.Tile.get();
	}

	FWaterAnswer FWaterService::Find(double Lat, double Lon)
	{
		FWaterAnswer Answer;
		// The web map ends here.
		if (!(std::abs(Lat) < 85.05) || !std::isfinite(Lon)) return Answer;
		const double Column = (Lon + 180.0) / 360.0 * Wide, Row = RowOf(Lat);
		const int X = int(std::floor(Column)), Y = std::clamp(int(std::floor(Row)), 0, Wide - 1);
		const double U = Column - X, V = Row - Y;
		std::vector<FSpot> Wanted;
		{
			std::lock_guard<std::mutex> Hold(Lock);
			const FWaterTile* const Here = Want(X, Y, Wanted);
			const double Metres = TileMetres(Row);
			if (Here)
			{
				Answer.bKnown = true;
				Answer.Shore = Here->ShoreAt(U, V);
				Answer.Kind = Answer.Shore > 0 ? Here->KindAt(U, V) : EWaterKind::Land;
				if (Answer.Kind == EWaterKind::Lake || Answer.Kind == EWaterKind::River) Answer.bSurfaceKnown = Here->LevelAt(U, V, Answer.Altitude);
			}
			// The nearest shore may lie in the next tile.
			const double Side = Answer.Shore > 0 ? 1.0 : -1.0;
			double Far = std::abs(Answer.Shore);
			for (int J = -1; J <= 1; ++J) for (int I = -1; I <= 1; ++I)
			{
				const FWaterTile* const Next = I || J ? Want(X + I, Y + J, Wanted) : nullptr;
				if (!Next || !Here) continue;
				const double NearU = I < 0 ? 0.0 : I > 0 ? 1.0 : U, NearV = J < 0 ? 0.0 : J > 0 ? 1.0 : V;
				const double Gap = std::hypot(NearU - U, NearV - V) * Metres;
				if (Gap >= Far) continue;
				Far = std::min(Far, Gap + std::max(0.0, Next->ShoreAt(NearU - I, NearV - J) * Side));
			}
			Answer.Shore = Far * Side;
		}
		Load(Wanted);

		if (!Answer.bKnown && Seas.IsOpenSea(Lat, Lon))
		{
			// The tile is on its way, and may still know of an island.
			Answer.bKnown = true;
			Answer.Kind = EWaterKind::Sea;
			Answer.Shore = FarFromShore;
		}
		if (Answer.Kind == EWaterKind::Sea)
		{
			Answer.bSurfaceKnown = true;
			Answer.Altitude = Seas.IsCaspian(Lat, Lon) ? FSeas::Caspian : 0.0;
		}
		return Answer;
	}

	void FWaterService::LookAhead(double Lat, double Lon, double Metres)
	{
		if (!(std::abs(Lat) < 85.05) || !std::isfinite(Lon) || !(Metres >= 0)) return;
		const double Column = (Lon + 180.0) / 360.0 * Wide, Row = RowOf(Lat), Reach = std::min(3.0, Metres / TileMetres(Row));
		std::vector<std::pair<double, FSpot>> Near;
		for (int Y = int(std::floor(Row - Reach)); Y <= int(std::floor(Row + Reach)); ++Y)
		{
			for (int X = int(std::floor(Column - Reach)); X <= int(std::floor(Column + Reach)); ++X)
			{
				const double Far = std::hypot(std::max({ X - Column, Column - X - 1, 0.0 }), std::max({ Y - Row, Row - Y - 1, 0.0 }));
				if (Far <= Reach) Near.push_back({ Far, { X, Y } });
			}
		}
		std::sort(Near.begin(), Near.end());
		std::vector<FSpot> Wanted;
		{
			std::lock_guard<std::mutex> Hold(Lock);
			for (const auto& [Far, Spot] : Near) Want(Spot.first, Spot.second, Wanted);
		}
		Load(Wanted);
	}

	void FWaterService::Load(const std::vector<FSpot>& Wanted)
	{
		for (const FSpot& Spot : Wanted)
		{
			FWaterTilePtr Shapes;
			{
				std::lock_guard<std::mutex> Hold(Lock);
				Shapes = Entries[Spot].Tile;
			}
			const auto Level = [Self = shared_from_this(), Spot](FWaterTilePtr Tile)
			{
				Self->Helpers.Ground({ DeepestZoom, Spot.first, Spot.second }, [Self, Spot, Tile](FSheetPtr Ground)
				{
					Self->Helpers.Work([Self, Spot, Tile, Ground] { Self->Settle(Spot, Tile->WithLevels(*Ground), true); });
				});
			};
			if (Shapes) { Level(Shapes); continue; }
			Helpers.Fetch(Spot.first, Spot.second, [Self = shared_from_this(), Spot, Level](bool bCame, std::vector<std::uint8_t> File)
			{
				if (!bCame) { Self->Settle(Spot, nullptr, true); return; }
				Self->Helpers.Work([Self, Spot, Level, File = std::move(File)]
				{
					const FWaterTilePtr Tile = FWaterTile::Read(Spot.second, File.data(), File.size());
					const bool bMore = Tile && Tile->NeedsLevels();
					Self->Settle(Spot, Tile, !bMore);
					if (bMore) Level(Tile);
				});
			});
		}
	}

	void FWaterService::Settle(const FSpot& Spot, FWaterTilePtr Tile, bool bDone)
	{
		std::lock_guard<std::mutex> Hold(Lock);
		if (bStopped) return;
		FEntry& Entry = Entries[Spot];
		if (Tile) Entry.Tile = std::move(Tile);
		else Entry.NotBefore = FClock::now() + Helpers.RetryTime;
		if (!bDone) return;
		Entry.bLoading = false;
		--UnderWay;
		while (Entries.size() > MostKept)
		{
			auto Oldest = Entries.end();
			for (auto It = Entries.begin(); It != Entries.end(); ++It)
			{
				if (!It->second.bLoading && (Oldest == Entries.end() || It->second.Used < Oldest->second.Used)) Oldest = It;
			}
			if (Oldest == Entries.end()) break;
			Entries.erase(Oldest);
		}
	}

	void FWaterService::Stop()
	{
		std::lock_guard<std::mutex> Hold(Lock);
		bStopped = true;
	}
}
