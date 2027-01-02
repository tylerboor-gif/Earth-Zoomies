#pragma once

#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <vector>

/**
 * How the land's files are packed. Plain C++ without Unreal: the game unpacks with it, and tools/showcase/coder.cpp packs with the very same
 * functions, each written once for both ways ("Code" is a writer or a reader; what a reader returns, a writer was given).
 *
 * Every yes or no is written with odds learned from those before it in the same situation (a range coder), so what is nearly sure costs nearly
 * nothing. What can be guessed is guessed: a corner from the triangle beside it, a direction from the shape, a picture's place from the wall.
 * Situations follow from whole numbers alone, so a Mac and a PC never disagree about them.
 */
namespace Tight
{
using FInt = int64_t;

/** The odds of a yes, as learned by a fast and by a slow pupil. */
struct FOdds
{
	uint16_t Fast = 32768, Slow = 32768;
	uint32_t No() const
	{
		const uint32_t P = (uint32_t(Fast) + Slow) >> 2;
		return P < 40 ? 40 : P > 32728 ? 32728 : P;
	}
	void Learn(bool Yes)
	{
		if (Yes) { Fast -= Fast >> 4; Slow -= Slow >> 7; }
		else { Fast += (65535 - Fast) >> 4; Slow += (65535 - Slow) >> 7; }
	}
};

class FWriter
{
public:
	static constexpr bool Writes = true;
	std::vector<uint8_t> Bytes;
	bool Bad = false;

	bool Bit(FOdds& Odds, bool Yes)
	{
		const uint32_t Edge = (Range >> 15) * Odds.No();
		if (Yes) { Low += Edge; Range -= Edge; }
		else Range = Edge;
		Odds.Learn(Yes);
		Roll();
		return Yes;
	}
	/** Bits nobody can guess. */
	uint32_t Plain(uint32_t Value, int Bits)
	{
		for (int K = Bits - 1; K >= 0; K--)
		{
			Range >>= 1;
			if (Value >> K & 1) Low += Range;
			Roll();
		}
		return Value;
	}
	void Finish() { for (int K = 0; K < 5; K++) Shift(); }

private:
	uint64_t Low = 0;
	uint32_t Range = 0xffffffffu;
	uint8_t Held = 0;
	uint64_t Waiting = 1;
	void Roll() { while (Range < 1u << 24) { Range <<= 8; Shift(); } }
	void Shift()
	{
		if (uint32_t(Low) < 0xff000000u || Low >> 32)
		{
			const uint8_t Carry = uint8_t(Low >> 32);
			for (uint8_t Out = Held; Waiting; Waiting--, Out = 0xff) Bytes.push_back(uint8_t(Out + Carry));
			Held = uint8_t(Low >> 24);
		}
		Waiting++;
		Low = (Low & 0x00ffffffu) << 8;
	}
};

class FReader
{
public:
	static constexpr bool Writes = false;
	bool Bad = false;

	FReader(const uint8_t* In, size_t Num) : At(In), End(In + Num) { for (int K = 0; K < 5; K++) Code = Code << 8 | Next(); }
	bool Bit(FOdds& Odds, bool = false)
	{
		const uint32_t Edge = (Range >> 15) * Odds.No();
		const bool Yes = Code >= Edge;
		if (Yes) { Code -= Edge; Range -= Edge; }
		else Range = Edge;
		Odds.Learn(Yes);
		Roll();
		return Yes;
	}
	uint32_t Plain(uint32_t, int Bits)
	{
		uint32_t Value = 0;
		for (int K = 0; K < Bits; K++)
		{
			Range >>= 1;
			const bool Yes = Code >= Range;
			if (Yes) Code -= Range;
			Value = Value << 1 | uint32_t(Yes);
			Roll();
		}
		return Value;
	}

private:
	const uint8_t* At;
	const uint8_t* End;
	uint32_t Range = 0xffffffffu, Code = 0;
	int Past = 0;
	uint8_t Next()
	{
		if (At < End) return *At++;
		if (++Past > 8) Bad = true; // a file that was cut off
		return 0;
	}
	void Roll() { while (Range < 1u << 24) { Range <<= 8; Code = Code << 8 | Next(); } }
};

inline int Size(uint64_t V)
{
	int N = 0;
	while (V) { V >>= 1; N++; }
	return N;
}

/** Whole numbers that are mostly small, either way from nought. How large the last ones were tells how large the next will be. */
class FNumber
{
public:
	template <class C> FInt Do(C& Code, FInt V, int Case = -1)
	{
		const int In = Case >= 0 ? (Case < Cases ? Case : Cases - 1) : (Last + 1) / 2;
		const uint64_t Much = V < 0 ? uint64_t(0) - uint64_t(V) : uint64_t(V);
		int N = C::Writes ? Size(Much) : 0, K = 0;
		while (K < 40 && Code.Bit(Long[In][K], K < N)) K++;
		N = K;
		Last = (Last + 2 * N + 1) / 2;
		if (!N) return 0;
		uint64_t Out = 1;
		for (K = N - 2; K >= 0; K--)
		{
			const int Top = N - 2 - K; // the first two bits after the leading one still have a habit, the rest is noise
			if (Top < 2) Out = Out << 1 | uint64_t(Code.Bit(Lead[N][Top ? 1 + int(Out & 1) : 0], Much >> K & 1));
			else
			{
				const int Rest = K + 1 > 16 ? 16 : K + 1;
				Out = Out << Rest | Code.Plain(uint32_t(Much >> (K + 1 - Rest) & ((1u << Rest) - 1)), Rest);
				K -= Rest - 1;
			}
		}
		return Code.Bit(Minus[In][N > 2 ? 2 : N - 1], V < 0) ? -FInt(Out) : FInt(Out);
	}

private:
	static constexpr int Cases = 42;
	FOdds Long[Cases][41], Lead[41][3], Minus[Cases][3];
	int Last = 8;
};

/** One of a few things, known by a number below 2^Bits. */
template <int Bits> class FChoice
{
public:
	template <class C> uint32_t Do(C& Code, uint32_t V)
	{
		uint32_t At = 1;
		for (int K = Bits - 1; K >= 0; K--) At = At << 1 | uint32_t(Code.Bit(Odds[At], V >> K & 1));
		return At - (1u << Bits);
	}

private:
	FOdds Odds[1u << Bits];
};

struct FSpot { int32_t X[3]; };
struct FLook { int32_t UV[2][2] = {}; uint8_t Colour[4] = {}; };
struct FThree { int32_t V[3]; };

/**
 * A model as it is packed. Spots: where its corners are, each place once. Corners: a spot with a look. Triangles: three spots, three corners, a kind.
 */
struct FMesh
{
	std::vector<FSpot> Spots;
	std::vector<FThree> Faces, Uses;    // spots and corners of each triangle
	std::vector<uint8_t> Kinds;         // of each triangle
	std::vector<int32_t> Beside;        // the triangle over whose edge each one came, or -1
	std::vector<int32_t> Came;          // for writing: three times the number a triangle had before, and which of its corners is the first now
	std::vector<int32_t> SpotOf;        // of each corner
	std::vector<FLook> Looks;           // of each corner
	std::vector<float> Normals;         // three to a corner
	std::vector<int32_t> CornerCame;    // for writing: the number a corner had before
	std::vector<double> Rules;          // for each kind and sheet, see Move
	int Sheets = 1, NormalBits = 8, Grid = 0; // Grid: inside a lawn corners stand on a grid of 2 to the power of this many steps, 0 if not
	double Inward = 1;                  // -1 if directions point against the triangles' cross products
	int Slack = 2;                      // for writing: pictures this many steps off are where they belong
	double Still = 0.9997;              // directions closer than this (cosine) to the shape's own are the shape's own
};
constexpr int RuleSize = 9;

/** Three numbers of at most 15 bits that point as the triangle does. */
inline void Facing(const FMesh& M, size_t T, FInt Out[3])
{
	const int32_t *A = M.Spots[M.Faces[T].V[0]].X, *B = M.Spots[M.Faces[T].V[1]].X, *C = M.Spots[M.Faces[T].V[2]].X;
	FInt U[3], W[3];
	uint64_t Most = 0;
	for (int K = 0; K < 3; K++) { U[K] = FInt(B[K]) - A[K]; W[K] = FInt(C[K]) - A[K]; }
	for (int K = 0; K < 3; K++)
	{
		// Steps stay below 2^30, so their products fit.
		Out[K] = U[(K + 1) % 3] * W[(K + 2) % 3] - U[(K + 2) % 3] * W[(K + 1) % 3];
		const uint64_t Much = uint64_t(Out[K] < 0 ? -Out[K] : Out[K]);
		if (Much > Most) Most = Much;
	}
	const int Down = Size(Most) - 15;
	if (Down > 0) for (int K = 0; K < 3; K++) Out[K] = Out[K] < 0 ? -(-Out[K] >> Down) : Out[K] >> Down;
}

/** 0: the same plane, 1: a gentle bend, 2: an edge. */
inline int Bend(const FInt A[3], const FInt B[3])
{
	const FInt Dot = A[0] * B[0] + A[1] * B[1] + A[2] * B[2];
	if (Dot <= 0) return 2;
	const uint64_t D = uint64_t(Dot >> 1) * uint64_t(Dot >> 1) >> 6, // below 2^58
		L = (uint64_t(A[0] * A[0] + A[1] * A[1] + A[2] * A[2]) >> 4) * (uint64_t(B[0] * B[0] + B[1] * B[1] + B[2] * B[2]) >> 4);
	return D >= L - L / 256 ? 0 : D >= L / 2 + L / 4 ? 1 : 2;
}

/** The shape: triangle after triangle, each across an open edge of those before it. */
template <class C> void Shape(C& Code, FMesh& M, size_t NumSpots, size_t NumFaces, int NumKinds)
{
	struct FGate { int32_t A, B, Face, NextA, NextB; bool Shut; }; // the next triangle would run from A to B
	std::vector<FGate> Gates;
	std::vector<int32_t> FromA(NumSpots, -1), FromB(NumSpots, -1);

	// For writing: the model as it came, and who has which edge.
	std::vector<FThree> Given;
	std::vector<uint8_t> GivenKinds, Done;
	std::vector<FSpot> GivenSpots;
	std::vector<int32_t> New, Old, First, NextEdge; // First: of each spot, the edges that start there
	size_t Fresh = 0;
	if constexpr (C::Writes)
	{
		Given.swap(M.Faces);
		GivenKinds.swap(M.Kinds);
		GivenSpots.swap(M.Spots);
		Done.assign(NumFaces, 0);
		New.assign(NumSpots, -1);
		First.assign(NumSpots, -1);
		NextEdge.assign(NumFaces * 3, -1);
		for (size_t E = NumFaces * 3; E-- > 0;)
		{
			const int32_t S = Given[E / 3].V[E % 3];
			NextEdge[E] = First[S];
			First[S] = int32_t(E);
		}
	}
	M.Spots.clear(); M.Faces.clear(); M.Kinds.clear();
	M.Spots.reserve(NumSpots); M.Faces.reserve(NumFaces); M.Kinds.reserve(NumFaces);

	FOdds Here[5][5][6], Which[4][3][6], IsNew[2], Known[4], SameKind[3];
	FNumber Far[3], Side[2][3], Leap[3], Height, Cells[2], Slope;
	FOdds OnGrid[2];
	int WasOnGrid = 0;
	FChoice<8> Kind;
	int LastStep = 0;
	FSpot Before{};

	// What was built once is often built again: after the same three steps as before, the next one may be the same too.
	std::vector<FSpot> Steps{ FSpot{} };
	std::vector<int32_t> Seen(1 << 15, 0);
	FOdds Again[9];
	uint32_t Trail[3] = {};
	int Run = 0;
	const auto Step = [&](FSpot& D, auto&& Spell) // D: how far a spot lies from the guess
	{
		const uint32_t Slot = (Trail[0] * 0x9E3779B1u ^ Trail[1] * 0x85EBCA77u ^ Trail[2] * 0xC2B2AE3Du) >> 17;
		const int32_t Like = Seen[Slot];
		const FSpot Was = Steps[size_t(Like)];
		if (Like && Code.Bit(Again[Run], D.X[0] == Was.X[0] && D.X[1] == Was.X[1] && D.X[2] == Was.X[2])) { D = Was; if (Run < 8) Run++; }
		else { Spell(); Run = Like ? 0 : Run; }
		Seen[Slot] = int32_t(Steps.size());
		Steps.push_back(D);
		Trail[2] = Trail[1]; Trail[1] = Trail[0];
		Trail[0] = (uint32_t(D.X[0]) * 31u + uint32_t(D.X[1])) * 1009u + uint32_t(D.X[2]) + 1u;
	};

	const auto Push = [&](int32_t A, int32_t B, int32_t Face)
	{
		// Does an open edge wait for just this one? Then both are closed.
		for (int32_t G = FromA[B]; G >= 0; G = Gates[G].NextA)
			if (!Gates[G].Shut && Gates[G].B == A) { Gates[G].Shut = true; return; }
		Gates.push_back({ A, B, Face, FromA[A], FromB[B], false });
		FromA[A] = FromB[B] = int32_t(Gates.size()) - 1;
	};
	const auto Pop = [&]()
	{
		FromA[Gates.back().A] = Gates.back().NextA;
		FromB[Gates.back().B] = Gates.back().NextB;
		Gates.pop_back();
	};
	const auto Pick = [&](int32_t V) -> int32_t // one of the spots there are
	{
		const int Bits = Size(M.Spots.size() - 1);
		const uint32_t Back = Code.Plain(uint32_t(M.Spots.size() - 1 - size_t(V)), Bits);
		if (Back >= M.Spots.size()) { Code.Bad = true; return 0; }
		return int32_t(M.Spots.size() - 1 - Back);
	};
	const auto AddFace = [&](int32_t A, int32_t B, int32_t X, int32_t From, uint8_t GivenKind)
	{
		const uint8_t Like = From >= 0 ? M.Kinds[From] : M.Kinds.empty() ? 0 : M.Kinds.back();
		uint8_t Is = Like;
		if (NumKinds > 1 && !Code.Bit(SameKind[From < 0 ? 0 : 1], GivenKind == Like)) Is = uint8_t(Kind.Do(Code, GivenKind));
		if (Is >= NumKinds) { Code.Bad = true; Is = 0; }
		M.Faces.push_back({ { A, B, X } });
		M.Beside.push_back(From);
		M.Kinds.push_back(Is);
	};

	while (M.Faces.size() < NumFaces && !Code.Bad)
	{
		while (!Gates.empty() && Gates.back().Shut) Pop();
		if (Gates.empty())
		{
			// A piece that hangs on nothing so far.
			int32_t In[3] = {}, V[3];
			uint8_t IsKind = 0;
			if constexpr (C::Writes)
			{
				while (Done[Fresh]) Fresh++;
				Done[Fresh] = 1;
				M.Came.push_back(int32_t(Fresh * 3));
				IsKind = GivenKinds[Fresh];
				for (int K = 0; K < 3; K++) In[K] = Given[Fresh].V[K];
			}
			for (int K = 0; K < 3; K++)
			{
				bool Is = false;
				if constexpr (C::Writes) Is = New[In[K]] >= 0;
				if (!M.Spots.empty() && Code.Bit(Known[K], Is))
				{
					int32_t Was = 0;
					if constexpr (C::Writes) Was = New[In[K]];
					V[K] = Pick(Was);
					continue;
				}
				if (M.Spots.size() >= NumSpots) { Code.Bad = true; return; }
				const FSpot Guess = K ? M.Spots[V[K - 1]] : Before;
				FSpot Is3{};
				if constexpr (C::Writes) Is3 = GivenSpots[In[K]];
				FSpot D{};
				for (int J = 0; J < 3; J++) D.X[J] = Is3.X[J] - Guess.X[J];
				const auto Spell = [&]() { for (int J = 0; J < 3; J++) D.X[J] = int32_t((K ? Side[K - 1][J] : Leap[J]).Do(Code, D.X[J])); };
				if (K) Step(D, Spell);
				else Spell();
				for (int J = 0; J < 3; J++) Is3.X[J] = Guess.X[J] + D.X[J];
				V[K] = int32_t(M.Spots.size());
				M.Spots.push_back(Is3);
				if constexpr (C::Writes) { New[In[K]] = V[K]; Old.push_back(In[K]); }
				if (!K) Before = Is3;
			}
			const int32_t Face = int32_t(M.Faces.size());
			AddFace(V[0], V[1], V[2], -1, IsKind);
			for (int K = 0; K < 3; K++) Push(V[(K + 1) % 3], V[K], Face);
			LastStep = 0;
			continue;
		}

		const int32_t Top = int32_t(Gates.size()) - 1;
		const FGate G = Gates[Top];
		const FSpot &A = M.Spots[G.A], &B = M.Spots[G.B];
		FSpot Guess;
		{
			const FThree& F = M.Faces[G.Face];
			const int32_t Over = F.V[0] != G.A && F.V[0] != G.B ? F.V[0] : F.V[1] != G.A && F.V[1] != G.B ? F.V[1] : F.V[2];
			for (int K = 0; K < 3; K++) Guess.X[K] = int32_t(FInt(A.X[K]) + B.X[K] - M.Spots[Over].X[K]);
		}
		FInt Wide = 1;
		for (int K = 0; K < 3; K++) { const FInt D = FInt(A.X[K]) - B.X[K]; Wide += D * D; }

		// Spots across open edges that touch this one: most triangles that bring no new spot go to one of them.
		struct FMaybe { int32_t Spot; int Sure; FInt Off; } Maybe[4];
		int Num = 0;
		const auto Offer = [&](int32_t Spot)
		{
			for (int K = 0; K < Num; K++) if (Maybe[K].Spot == Spot) { Maybe[K].Sure = 1; return; }
			if (Num == 4 || Spot == G.A || Spot == G.B) return;
			FMaybe One{ Spot, 0, 0 };
			for (int K = 0; K < 3; K++) { const FInt D = FInt(M.Spots[Spot].X[K]) - Guess.X[K]; One.Off += D * D; }
			Maybe[Num++] = One;
		};
		int Tries = 0;
		for (int32_t E = FromA[G.B]; E >= 0 && Tries < 24; E = Gates[E].NextA, Tries++) if (!Gates[E].Shut) Offer(Gates[E].B);
		Tries = 0;
		for (int32_t E = FromB[G.A]; E >= 0 && Tries < 24; E = Gates[E].NextB, Tries++) if (!Gates[E].Shut) Offer(Gates[E].A);
		for (int K = 1; K < Num; K++) // surest first, then nearest to the guess
			for (int J = K; J > 0 && (Maybe[J].Sure > Maybe[J - 1].Sure || (Maybe[J].Sure == Maybe[J - 1].Sure && Maybe[J].Off < Maybe[J - 1].Off)); J--)
			{
				const FMaybe Swap = Maybe[J]; Maybe[J] = Maybe[J - 1]; Maybe[J - 1] = Swap;
			}
		const auto Near = [&](const FMaybe& One) { return One.Off == 0 ? 0 : One.Off < Wide / 8 ? 1 : One.Off < Wide ? 2 : One.Off < Wide * 4 ? 3 : 4; };

		int32_t Edge = -1, Want = -1; // Edge: the given triangle that lies across, and where it starts
		if constexpr (C::Writes)
			for (int32_t E = First[Old[G.A]]; E >= 0; E = NextEdge[E])
				if (!Done[E / 3] && Given[E / 3].V[(E % 3 + 1) % 3] == Old[G.B]) { Edge = E; Want = Given[E / 3].V[(E % 3 + 2) % 3]; break; }

		const int Case = Num ? Near(Maybe[0]) : 5;
		const int Many = Num ? (Maybe[0].Sure ? 4 : Num > 3 ? 3 : Num) : 0;
		Gates[Top].Shut = true;
		if (!Code.Bit(Here[LastStep][Many][Case], Edge >= 0)) { LastStep = 1; continue; }
		int32_t X = -1;
		for (int K = 0; K < Num && X < 0; K++)
			if (Code.Bit(Which[K][Maybe[K].Sure ? 2 : Num > 1 ? 1 : 0][Near(Maybe[K])], C::Writes && New[Want] == Maybe[K].Spot)) { X = Maybe[K].Spot; LastStep = 2; }
		if (X < 0)
		{
			bool Is = false;
			if constexpr (C::Writes) Is = New[Want] < 0;
			if (Code.Bit(IsNew[Num ? 1 : 0], Is))
			{
				if (M.Spots.size() >= NumSpots) { Code.Bad = true; return; }
				FSpot Is3{};
				if constexpr (C::Writes) Is3 = GivenSpots[Want];
				const int Long = Size(uint64_t(Wide)) / 2;
				// On ground and roofs the height goes on as the triangle beside it rises, wherever the spot lies.
				FInt N[3];
				Facing(M, size_t(G.Face), N);
				const bool bLevel = 2 * std::abs(N[2]) > std::abs(N[0]) + std::abs(N[1]);
				const auto Rise = [&](const FSpot& At)
				{
					if (!bLevel) return Guess.X[2];
					const FInt Up = -(N[0] * (FInt(At.X[0]) - A.X[0]) + N[1] * (FInt(At.X[1]) - A.X[1]));
					return int32_t(A.X[2] + (2 * Up + (Up < 0 ? -1 : 1) * std::abs(N[2])) / (2 * N[2]));
				};
				const int32_t Cell = 1 << M.Grid, Rest = Cell - 1;
				if (M.Grid && Code.Bit(OnGrid[WasOnGrid], !(Is3.X[0] & Rest) && !(Is3.X[1] & Rest)))
				{
					WasOnGrid = 1;
					for (int K = 0; K < 2; K++)
					{
						const int32_t About = (Guess.X[K] + Cell / 2) >> M.Grid;
						Is3.X[K] = int32_t((About + Cells[K].Do(Code, FInt(Is3.X[K] >> M.Grid) - About)) * Cell);
					}
					const int32_t Z = Rise(Is3);
					Is3.X[2] = int32_t(Z + Slope.Do(Code, FInt(Is3.X[2]) - Z));
				}
				else
				{
					WasOnGrid = 0;
					FSpot D{};
					for (int K = 0; K < 2; K++) D.X[K] = Is3.X[K] - Guess.X[K];
					D.X[2] = Is3.X[2] - Rise(Is3);
					Step(D, [&]()
					{
						for (int K = 0; K < 2; K++) D.X[K] = int32_t(Far[K].Do(Code, D.X[K], Long));
						D.X[2] = int32_t(Height.Do(Code, D.X[2]));
					});
					for (int K = 0; K < 2; K++) Is3.X[K] = Guess.X[K] + D.X[K];
					Is3.X[2] = Rise(Is3) + D.X[2];
				}
				X = int32_t(M.Spots.size());
				M.Spots.push_back(Is3);
				if constexpr (C::Writes) { New[Want] = X; Old.push_back(Want); }
				LastStep = 3;
			}
			else
			{
				int32_t Was = 0;
				if constexpr (C::Writes) Was = New[Want];
				X = Pick(Was);
				LastStep = 4;
			}
		}
		const int32_t Face = int32_t(M.Faces.size());
		uint8_t IsKind = 0;
		if constexpr (C::Writes) { Done[Edge / 3] = 1; IsKind = GivenKinds[Edge / 3]; M.Came.push_back(Edge); }
		AddFace(G.A, G.B, X, G.Face, IsKind);
		Push(X, G.B, Face);
		Push(G.A, X, Face);
	}
}

/** Two directions in the plane of a triangle: level, and up the slope. On level ground east and south. */
inline void Frame(const FInt N[3], double Level[3], double Up[3])
{
	const double X = double(N[0]), Y = double(N[1]), Z = double(N[2]), Flat = std::sqrt(X * X + Y * Y), All = std::sqrt(X * X + Y * Y + Z * Z);
	if (Flat <= All * 0.001) { Level[0] = 1; Level[1] = Level[2] = 0; Up[0] = 0; Up[1] = 1; Up[2] = 0; return; }
	Level[0] = -Y / Flat; Level[1] = X / Flat; Level[2] = 0;
	Up[0] = -Z * Level[1] / All; Up[1] = Z * Level[0] / All; Up[2] = (X * Level[1] - Y * Level[0]) / All;
}

/**
 * What the rule of a kind says a picture moves by over a step. A rule is 2 x 3 numbers and a start, and begins with how to read them:
 * 0: along the wall, level and up the slope; 1: straight from the place; 2: as 0, but each face has a picture of its own that begins in its corner,
 * and nothing is written for it.
 */
inline void Move(const double* Rule, const FInt N[3], const int32_t From[3], const int32_t To[3], double Out[2])
{
	double D[3] = { double(To[0]) - From[0], double(To[1]) - From[1], double(To[2]) - From[2] };
	if (Rule[0] != 1)
	{
		double Level[3], Up[3];
		Frame(N, Level, Up);
		const double L = D[0] * Level[0] + D[1] * Level[1] + D[2] * Level[2], U = D[0] * Up[0] + D[1] * Up[1] + D[2] * Up[2];
		D[0] = L; D[1] = U; D[2] = 0;
	}
	for (int K = 0; K < 2; K++) Out[K] = Rule[1 + K * 3] * D[0] + Rule[2 + K * 3] * D[1] + Rule[3 + K * 3] * D[2];
}

/** Gives each face with a picture of its own the place on it, beginning with 0. Given: how far the model's own pictures are from that, if asked. */
inline void Own(FMesh& M)
{
	std::vector<int32_t> Up(M.Looks.size()), First(M.Looks.size(), -1);
	for (size_t I = 0; I < Up.size(); I++) Up[I] = int32_t(I);
	const auto Root = [&](int32_t V) { while (Up[V] != V) { Up[V] = Up[Up[V]]; V = Up[V]; } return V; };
	for (const FThree& U : M.Uses) for (int K = 1; K < 3; K++) { const int32_t A = Root(U.V[0]), B = Root(U.V[K]); if (A != B) Up[A > B ? A : B] = A < B ? A : B; }
	std::vector<uint8_t> Kind(M.Looks.size(), 0);
	for (size_t T = 0; T < M.Uses.size(); T++)
	{
		const int32_t R = Root(M.Uses[T].V[0]);
		if (First[R] < 0) First[R] = int32_t(T);
		for (int K = 0; K < 3; K++) Kind[M.Uses[T].V[K]] = M.Kinds[T];
	}
	for (int Sheet = 0; Sheet < M.Sheets; Sheet++)
	{
		std::vector<double> At(M.Looks.size() * 2), Least(M.Looks.size() * 2, 1e30);
		const int32_t Zero[3] = {};
		for (size_t I = 0; I < M.Looks.size(); I++)
		{
			const double* Rule = &M.Rules[(size_t(Kind[I]) * 2 + Sheet) * RuleSize];
			if (Rule[0] != 2) continue;
			const int32_t R = Root(int32_t(I));
			if (First[R] < 0) continue;
			FInt N[3];
			Facing(M, size_t(First[R]), N);
			Move(Rule, N, Zero, M.Spots[M.SpotOf[I]].X, &At[I * 2]);
			for (int K = 0; K < 2; K++) if (At[I * 2 + K] < Least[size_t(R) * 2 + K]) Least[size_t(R) * 2 + K] = At[I * 2 + K];
		}
		for (size_t I = 0; I < M.Looks.size(); I++)
			if (M.Rules[(size_t(Kind[I]) * 2 + Sheet) * RuleSize] == 2)
				for (int K = 0; K < 2; K++) M.Looks[I].UV[Sheet][K] = int32_t(std::floor(At[I * 2 + K] - Least[size_t(Root(int32_t(I))) * 2 + K] + 0.5));
	}
}

/** How far P lies from the line from A to B, squared and times the line's length squared: twice the triangle, squared. In whole numbers as long as it can be, or two processors differ. */
inline double Beside(const int32_t* A, const int32_t* B, const int32_t* P)
{
	double Sum = 0;
	for (int K = 0; K < 3; K++)
	{
		const int I = (K + 1) % 3, J = (K + 2) % 3;
		const double N = double((FInt(B[I]) - A[I]) * (FInt(P[J]) - A[J]) - (FInt(B[J]) - A[J]) * (FInt(P[I]) - A[I]));
		Sum += N * N;
	}
	return Sum;
}

/** The looks: which corners share one, and what each new one shows. GivenUses and GivenLooks are for writing. */
template <class C> void Dress(C& Code, FMesh& M, const std::vector<FThree>& GivenUses, const std::vector<FLook>& GivenLooks)
{
	const size_t NumFaces = M.Faces.size();
	std::vector<int32_t> Newest(M.Spots.size(), -1), Older, FaceOf, New, LastOf(256, -1);
	if constexpr (C::Writes) New.assign(GivenLooks.size(), -1);
	std::vector<int32_t> Dirs(NumFaces * 3);
	for (size_t T = 0; T < NumFaces; T++) { FInt N[3]; Facing(M, T, N); for (int K = 0; K < 3; K++) Dirs[T * 3 + K] = int32_t(N[K]); }
	const auto Dir = [&](int32_t T, FInt Out[3]) { for (int K = 0; K < 3; K++) Out[K] = Dirs[size_t(T) * 3 + K]; };

	FOdds Same[4][3][2][3], SameColour[2][2][2];
	FNumber Shade[4], Slide[2][4][2];
	FOdds SameUV[2][2][2], Turned[4][3];
	uint8_t Habit[256][2] = {}, Way[256] = {};
	M.Uses.clear(); M.Uses.reserve(NumFaces);
	M.SpotOf.clear(); M.Looks.clear();
	for (size_t T = 0; T < NumFaces && !Code.Bad; T++)
	{
		FInt N[3];
		Dir(int32_t(T), N);
		const uint8_t Kind = M.Kinds[T];
		FThree Use{ { -1, -1, -1 } };
		int Went = 2;
		for (int K = 0; K < 3; K++)
		{
			const int32_t Spot = M.Faces[T].V[K];
			struct FHad { int32_t Corner; int Like; } Had[8];
			int Num = 0;
			for (int32_t Q = Newest[Spot]; Q >= 0 && Num < 8; Q = Older[Q])
			{
				FInt O[3];
				Dir(FaceOf[Q], O);
				FHad One{ Q, Bend(N, O) + (M.Kinds[FaceOf[Q]] == Kind ? 0 : 3) };
				int At = Num++;
				for (; At > 0 && Had[At - 1].Like > One.Like; At--) Had[At] = Had[At - 1];
				Had[At] = One;
			}
			int32_t Given = -1, Want = -1;
			if constexpr (C::Writes) { const int32_t E = M.Came[T]; Given = GivenUses[E / 3].V[(E % 3 + K) % 3]; Want = New[Given]; }
			int32_t Is = -1;
			for (int J = 0; J < Num && Is < 0; J++)
				if (Code.Bit(Same[J < 3 ? J : 3][Had[J].Like % 3][Had[J].Like / 3][Went], Had[J].Corner == Want)) Is = Had[J].Corner;
			if (Is >= 0) { Use.V[K] = Is; FaceOf[Is] = int32_t(T); Went = 0; continue; }
			Went = Num ? 1 : Went;

			FLook Look{};
			if constexpr (C::Writes) Look = GivenLooks[Given];
			const int32_t Here = Num && Had[0].Like < 3 ? Had[0].Corner : -1, Last = LastOf[Kind] >= 0 ? LastOf[Kind] : M.Looks.empty() ? -1 : int32_t(M.Looks.size()) - 1;
			{
				const int32_t One = K ? Use.V[K - 1] : Here >= 0 ? Here : Last, Two = Here >= 0 && K ? Here : Last;
				const FLook Plain{};
				const uint8_t *A = One >= 0 ? M.Looks[One].Colour : Plain.Colour, *B = Two >= 0 ? M.Looks[Two].Colour : Plain.Colour;
				const auto Equal = [&](const uint8_t* To) { return Look.Colour[0] == To[0] && Look.Colour[1] == To[1] && Look.Colour[2] == To[2] && Look.Colour[3] == To[3]; };
				const uint8_t* Take = Code.Bit(SameColour[0][K > 0][Here >= 0], Equal(A)) ? A : Code.Bit(SameColour[1][K > 0][Here >= 0], Equal(B)) ? B : nullptr;
				for (int J = 0; J < 4; J++) Look.Colour[J] = Take ? Take[J] : uint8_t(A[J] + Shade[J].Do(Code, FInt(Look.Colour[J]) - A[J]));
			}
			for (int Sheet = 0; Sheet < M.Sheets; Sheet++)
			{
				const double* Rule = &M.Rules[(size_t(Kind) * 2 + Sheet) * RuleSize];
				if (Rule[0] == 2) { Look.UV[Sheet][0] = Look.UV[Sheet][1] = 0; continue; }
				double Guess[2] = {};
				int Case = 3;
				const int32_t Over = M.Beside[T];
				int32_t Third = -1;
				if (K == 2 && Over >= 0 && Rule[0] == 0) // the triangle beside it lies on the same picture: fold it flat and go on
				{
					const FThree& O = M.Uses[Over];
					int Both = 0;
					for (int J = 0; J < 3; J++) if (O.V[J] == Use.V[0] || O.V[J] == Use.V[1]) Both++; else Third = O.V[J];
					if (Both != 2) Third = -1;
				}
				if (Third >= 0)
				{
					const int32_t *A = M.Spots[M.Faces[T].V[0]].X, *B = M.Spots[M.Faces[T].V[1]].X, *P = M.Spots[Spot].X, *Q = M.Spots[M.SpotOf[Third]].X;
					double EE = 0, EP = 0, EQ = 0;
					for (int J = 0; J < 3; J++)
					{
						const double E = double(B[J]) - A[J], Pj = double(P[J]) - A[J], Qj = double(Q[J]) - A[J];
						EE += E * E; EP += E * Pj; EQ += E * Qj;
					}
					if (EE > 0)
					{
						const double Sp = EP / EE, Sq = EQ / EE, Hq = Beside(A, B, Q), Hp = Beside(A, B, P), Turn = Hq > EE ? -std::sqrt(Hp / Hq) : 0;
						for (int J = 0; J < 2; J++)
						{
							const double Ua = M.Looks[Use.V[0]].UV[Sheet][J], Ue = M.Looks[Use.V[1]].UV[Sheet][J] - Ua, Uq = M.Looks[Third].UV[Sheet][J] - Ua;
							Guess[J] = Ua + Sp * Ue + Turn * (Uq - Sq * Ue);
						}
						Case = 0;
					}
				}
				if (Case && Here >= 0)
				{
					// Around an edge a strip's picture often just goes on.
					const int32_t* There = M.Looks[Here].UV[Sheet];
					const bool bOn = Code.Bit(SameUV[Sheet][K > 0][Habit[Kind][Sheet]], std::abs(FInt(Look.UV[Sheet][0]) - There[0]) <= M.Slack && std::abs(FInt(Look.UV[Sheet][1]) - There[1]) <= M.Slack);
					Habit[Kind][Sheet] = bOn;
					if (bOn) { Look.UV[Sheet][0] = There[0]; Look.UV[Sheet][1] = There[1]; continue; }
				}
				if (Case && K == 2 && Rule[0] == 0)
				{
					// Two corners are known, and the picture is as large everywhere: that leaves one place for the third.
					const int32_t *A = M.Spots[M.Faces[T].V[0]].X, *B = M.Spots[M.Faces[T].V[1]].X, *P = M.Spots[Spot].X;
					double EE = 0, EP = 0;
					for (int J = 0; J < 3; J++) { const double E = double(B[J]) - A[J], Pj = double(P[J]) - A[J]; EE += E * E; EP += E * Pj; }
					const int32_t *Ua = M.Looks[Use.V[0]].UV[Sheet], *Ub = M.Looks[Use.V[1]].UV[Sheet];
					const double U[2] = { double(Ub[0]) - Ua[0], double(Ub[1]) - Ua[1] }, Hand = Rule[1] * Rule[5] - Rule[2] * Rule[4], Long = U[0] * U[0] + U[1] * U[1];
					if (EE > 0 && std::fabs(Long - std::fabs(Hand) * EE) < 0.2 * Long)
					{
						const double Along = EP / EE, Off = std::sqrt(Beside(A, B, P)) / EE * (Hand < 0 ? -1 : 1);
						Guess[0] = Ua[0] + Along * U[0] - Off * U[1];
						Guess[1] = Ua[1] + Along * U[1] + Off * U[0];
						Case = 0;
					}
				}
				if (Case)
				{
					const int32_t Ref = K ? Use.V[K - 1] : Here >= 0 ? Here : Last;
					if (!K && Here < 0 && Rule[0] == 0)
					{
						const int32_t Zero[3] = {};
						Move(Rule, N, Zero, M.Spots[Spot].X, Guess);
						Guess[0] += Rule[7];
						Guess[1] += Rule[8];
					}
					else if (Ref >= 0)
					{
						Move(Rule, N, M.Spots[M.SpotOf[Ref]].X, M.Spots[Spot].X, Guess);
						if (K == 1 && Rule[0] == 0)
						{
							// Boards and caps lie any way round.
							int Best = 0;
							if constexpr (C::Writes)
							{
								double Least = 1e300, G[2] = { Guess[0], Guess[1] };
								for (int J = 0; J < 4; J++)
								{
									const double Off = std::fabs(Look.UV[Sheet][0] - M.Looks[Ref].UV[Sheet][0] - G[0]) + std::fabs(Look.UV[Sheet][1] - M.Looks[Ref].UV[Sheet][1] - G[1]);
									if (Off < Least - 2) { Least = Off; Best = J; }
									const double Was = G[0]; G[0] = -G[1]; G[1] = Was;
								}
							}
							FOdds* const Odds = Turned[Way[Kind]];
							const int Odd = Code.Bit(Odds[0], Best & 1);
							Best = Odd | Code.Bit(Odds[1 + Odd], Best >> 1) << 1;
							Way[Kind] = uint8_t(Best);
							for (int J = 0; J < Best; J++) { const double Was = Guess[0]; Guess[0] = -Guess[1]; Guess[1] = Was; }
						}
						for (int J = 0; J < 2; J++) Guess[J] += M.Looks[Ref].UV[Sheet][J];
						Case = K ? 1 : Here >= 0 ? 2 : 3;
					}
				}
				for (int J = 0; J < 2; J++)
				{
					// Halves are common, and two processors may see one from different sides: so the cut lies where no guess falls by itself.
					const FInt From = std::fabs(Guess[J]) < 1e9 ? FInt(std::floor(Guess[J] + 0.50137214)) : 0;
					FInt Off = FInt(Look.UV[Sheet][J]) - From;
					if (C::Writes && std::abs(Off) <= M.Slack) Off = 0;
					Look.UV[Sheet][J] = int32_t(From + Slide[Sheet][Case][J].Do(Code, Off));
				}
			}
			Is = int32_t(M.Looks.size());
			M.Looks.push_back(Look);
			M.SpotOf.push_back(Spot);
			Older.push_back(Newest[Spot]);
			FaceOf.push_back(int32_t(T));
			Newest[Spot] = LastOf[Kind] = Is;
			if constexpr (C::Writes) { New[Given] = Is; M.CornerCame.push_back(Given); }
			Use.V[K] = Is;
		}
		M.Uses.push_back(Use);
	}
}

/** A direction on the unfolded octahedron, each way from -Half to Half. */
inline void Fold(const double In[3], int Half, int32_t Out[2])
{
	const double All = std::fabs(In[0]) + std::fabs(In[1]) + std::fabs(In[2]);
	double X = All > 0 ? In[0] / All : 0, Y = All > 0 ? In[1] / All : 0;
	if (In[2] < 0)
	{
		const double Was = X;
		X = (1 - std::fabs(Y)) * (X >= 0 ? 1 : -1);
		Y = (1 - std::fabs(Was)) * (Y >= 0 ? 1 : -1);
	}
	Out[0] = int32_t(std::floor(X * Half + 0.5));
	Out[1] = int32_t(std::floor(Y * Half + 0.5));
}
inline void Unfold(const int32_t In[2], int Half, double Out[3])
{
	double X = double(In[0]) / Half, Y = double(In[1]) / Half;
	const double Z = 1 - std::fabs(X) - std::fabs(Y);
	if (Z < 0)
	{
		const double Was = X;
		X = (1 - std::fabs(Y)) * (X >= 0 ? 1 : -1);
		Y = (1 - std::fabs(Was)) * (Y >= 0 ? 1 : -1);
	}
	const double L = std::sqrt(X * X + Y * Y + Z * Z);
	Out[0] = X / L; Out[1] = Y / L; Out[2] = Z / L;
}

/** The directions: a corner looks the way its triangles do together, and only what differs from that is written. */
template <class C> void Turn(C& Code, FMesh& M, const float* Given)
{
	std::vector<double> Sum(M.Looks.size() * 3, 0.0);
	for (size_t T = 0; T < M.Uses.size(); T++)
	{
		const int32_t *A = M.Spots[M.Faces[T].V[0]].X, *B = M.Spots[M.Faces[T].V[1]].X, *D = M.Spots[M.Faces[T].V[2]].X;
		for (int K = 0; K < 3; K++)
		{
			const int I = (K + 1) % 3, J = (K + 2) % 3;
			const double N = double((FInt(B[I]) - A[I]) * (FInt(D[J]) - A[J]) - (FInt(B[J]) - A[J]) * (FInt(D[I]) - A[I]));
			for (int Q = 0; Q < 3; Q++) Sum[size_t(M.Uses[T].V[Q]) * 3 + K] += N;
		}
	}
	const int Half = (1 << (M.NormalBits - 1)) - 1;
	FOdds IsShape[3];
	FNumber Off[2];
	int Was = 1;
	M.Normals.resize(M.Looks.size() * 3);
	for (size_t I = 0; I < M.Looks.size() && !Code.Bad; I++)
	{
		double N[3] = { Sum[I * 3], Sum[I * 3 + 1], Sum[I * 3 + 2] };
		const double L = std::sqrt(N[0] * N[0] + N[1] * N[1] + N[2] * N[2]);
		if (L > 0) for (double& K : N) K /= L;
		else { N[0] = N[1] = 0; N[2] = 1; }
		// Our triangles run so that their cross product points inwards (Unreal's way round); the sign is the model's own.
		for (double& K : N) K *= M.Inward;
		double Is[3] = { 0, 0, 1 };
		bool Like = false;
		if constexpr (C::Writes)
		{
			const float* G = Given + size_t(M.CornerCame[I]) * 3;
			for (int K = 0; K < 3; K++) Is[K] = G[K];
			Like = Is[0] * N[0] + Is[1] * N[1] + Is[2] * N[2] >= M.Still;
		}
		if (Code.Bit(IsShape[Was], Like)) { Was = 1; for (int K = 0; K < 3; K++) M.Normals[I * 3 + K] = float(N[K]); continue; }
		Was = 0;
		int32_t From[2], To[2];
		Fold(N, Half, From);
		Fold(Is, Half, To);
		for (int K = 0; K < 2; K++) To[K] = int32_t(From[K] + Off[K].Do(Code, FInt(To[K]) - From[K]));
		Unfold(To, Half, Is);
		for (int K = 0; K < 3; K++) M.Normals[I * 3 + K] = float(Is[K]);
	}
}

/**
 * A map of whole numbers, row by row. Where Skip says 1 nothing is written, and the map goes on as its neighbours do.
 * Slack: for writing, numbers may be off by this much. Few: how many different numbers there are, if they are names rather than heights, else 0.
 */
template <class C> void Map(C& Code, int32_t* At, int Wide, int High, const uint8_t* Skip, int Slack, int Few)
{
	std::vector<FNumber> Off(1);
	std::vector<FOdds> Flat(64);
	if (Few > 0 && Few <= 32)
	{
		// Names: what the four before it are, tells which one it is.
		std::vector<FChoice<5>> Name(size_t(Few) * Few * Few * 3);
		std::vector<FOdds> Same(size_t(Few) * Few * Few * 3 * Few);
		for (int Y = 0; Y < High && !Code.Bad; Y++)
			for (int X = 0; X < Wide; X++)
			{
				int32_t& Is = At[size_t(Y) * Wide + X];
				const auto Near = [&](int Dx, int Dy) { const int Qx = X + Dx < 0 ? 0 : X + Dx >= Wide ? Wide - 1 : X + Dx; return Y + Dy < 0 || (Dy == 0 && X + Dx < 0) ? 0 : At[size_t(Y + Dy) * Wide + Qx]; };
				const int W = Near(-1, 0), N = Near(0, -1), Nw = Near(-1, -1), Ne = Near(1, -1), Nn = Near(0, -2);
				if (Skip && Skip[size_t(Y) * Wide + X]) { Is = W; continue; }
				const size_t Case = ((size_t(W) * Few + N) * Few + Nw) * 3 + (Ne == N ? 0 : Ne == W ? 1 : 2);
				const int Guess = W == Nw && N != W ? N : W; // an edge that runs up or across goes on
				if (Code.Bit(Same[Case * Few + Nn], Is == Guess)) Is = Guess;
				else Is = int32_t(Name[Case].Do(Code, uint32_t(Is)));
				if (Is >= Few) { Code.Bad = true; Is = 0; }
			}
		return;
	}
	std::vector<int32_t> Miss(size_t(Wide) + 2, 0); // how far off the guesses of the last row were
	for (int Y = 0; Y < High && !Code.Bad; Y++)
	{
		int32_t Last = 0;
		for (int X = 0; X < Wide; X++)
		{
			int32_t* const Is = At + size_t(Y) * Wide + X;
			const int32_t W = X ? Is[-1] : Y ? Is[-Wide] : 0, N = Y ? Is[-Wide] : W, Nw = X && Y ? Is[-Wide - 1] : N, Ne = Y && X + 1 < Wide ? Is[-Wide + 1] : N;
			const int32_t Most = W > N ? W : N, Least = W < N ? W : N;
			const int32_t Guess = Nw >= Most ? Least : Nw <= Least ? Most : W + N - Nw;
			if (Skip && Skip[size_t(Y) * Wide + X]) { *Is = Guess; Last = 0; Miss[X + 1] = 0; continue; }
			const auto Far = [](int32_t V) { return V < 0 ? -FInt(V) : FInt(V); };
			const FInt Wild = Far(W - Nw) + Far(N - Nw) + Far(Ne - N) + 2 * (Far(Last) + Miss[X + 1] + Miss[X + 2]);
			const int Case = Wild < 4 ? int(Wild) : Size(uint64_t(Wild)) * 2 + int(Wild >> (Size(uint64_t(Wild)) - 2) & 1) - 2;
			FInt D = FInt(*Is) - Guess;
			if (C::Writes && Slack) D = (D >= 0 ? (D + Slack) / (2 * Slack + 1) : -((-D + Slack) / (2 * Slack + 1)));
			D = Off[0].Do(Code, D, Case);
			*Is = int32_t(Guess + D * (2 * Slack + 1));
			Miss[X + 1] = Last = int32_t(Far(int32_t(D)));
		}
	}
}

/** Rows of whole numbers, each column for itself: how far on from the row before. */
template <class C> void Table(C& Code, int32_t* At, size_t Rows, int Columns)
{
	std::vector<FNumber> Step(size_t(Columns) * 3);
	std::vector<int32_t> Was(size_t(Columns), 0);
	for (size_t Row = 0; Row < Rows && !Code.Bad; Row++)
	{
		int Moved = 0; // how many columns before this one changed
		for (int K = 0; K < Columns; K++)
		{
			int32_t& Is = At[Row * Columns + K];
			const FInt D = Step[size_t(K) * 3 + Moved].Do(Code, FInt(Is) - Was[K]);
			Was[K] = Is = int32_t(Was[K] + D);
			Moved = D ? 2 : Moved ? 1 : 0;
		}
	}
}

template <class C> uint32_t Word(C& Code, uint32_t V) { const uint32_t High = Code.Plain(V >> 16, 16); return High << 16 | Code.Plain(V & 0xffff, 16); }
template <class C> float Real(C& Code, float V)
{
	uint32_t W;
	std::memcpy(&W, &V, 4);
	W = Word(Code, W);
	std::memcpy(&V, &W, 4);
	return V;
}

/**
 * The leaves of a tree. They are all cut from one shape, so a leaf is no more than a place, two directions and a size. Which way the crown swells
 * there, and a tone of its own, follow from those.
 */
struct FLeaves
{
	static constexpr int MaxCorners = 8, MaxFaces = 6, UpBits = 6, RollBits = 6, SizeBits = 3, DeepBits = 5;
	struct FLeaf { int32_t Place[3]; int32_t Up[2], Roll, Long, Wide, Deep; };

	uint32_t Num = 0;
	int Corners = 0, Faces = 0, Kind = 0, Bits = 0;    // Bits: of a place, in each direction
	float Shape[MaxCorners][3] = {};                   // of each corner: how far along, across and above, in lengths, widths and lengths
	float UV[MaxCorners][2] = {}, Lean[MaxCorners] = {}, Tip[MaxCorners] = {}; // Lean: how far its direction leans to the side, Tip: 1 where the blue is full
	uint8_t Face[MaxFaces][3] = {};
	float Step = 1, From[3] = {};                      // centimetres of a step, and where places are counted from
	float Middle[3] = {}, Share[3] = {};               // what the crown swells away from; how much of a leaf's direction is that, its own, and the sky
	float Rise[2] = {}, Long[2] = {}, Wide[2] = {}, Hand = 1; // Rise: the blue, as start and slope over the height. Smallest and largest size
	std::vector<FLeaf> All;
};

inline uint64_t Weave(const int32_t P[3], int Bits)
{
	uint64_t W = 0;
	for (int K = Bits - 1; K >= 0; K--) for (int J = 0; J < 3; J++) W = W << 1 | uint64_t(P[J] >> K & 1);
	return W;
}

template <class C> void Foliage(C& Code, FLeaves& L)
{
	L.Num = Word(Code, L.Num);
	L.Corners = int(Code.Plain(uint32_t(L.Corners), 4)); L.Faces = int(Code.Plain(uint32_t(L.Faces), 4)); L.Kind = int(Code.Plain(uint32_t(L.Kind), 8)); L.Bits = int(Code.Plain(uint32_t(L.Bits), 5));
	if (L.Corners > FLeaves::MaxCorners || L.Faces > FLeaves::MaxFaces || L.Bits > 16 || L.Num > 4'000'000u) { Code.Bad = true; return; }
	for (int K = 0; K < L.Corners; K++)
	{
		for (float& V : L.Shape[K]) V = Real(Code, V);
		for (float& V : L.UV[K]) V = Real(Code, V);
		L.Lean[K] = Real(Code, L.Lean[K]);
		L.Tip[K] = Real(Code, L.Tip[K]);
	}
	for (int K = 0; K < L.Faces; K++) for (uint8_t& V : L.Face[K]) { V = uint8_t(Code.Plain(V, 3)); if (V >= L.Corners) { Code.Bad = true; return; } }
	for (float* V : { &L.Step, &L.From[0], &L.From[1], &L.From[2], &L.Middle[0], &L.Middle[1], &L.Middle[2], &L.Share[0], &L.Share[1], &L.Share[2], &L.Rise[0], &L.Rise[1], &L.Long[0], &L.Long[1], &L.Wide[0], &L.Wide[1], &L.Hand }) *V = Real(Code, *V);

	// In the order of a curve that fills the crown: then only the way to the next leaf is written.
	FNumber Gap;
	std::vector<FChoice<FLeaves::UpBits>> UpY(size_t(1) << FLeaves::UpBits);
	FChoice<FLeaves::UpBits> UpX;
	FChoice<FLeaves::RollBits> Roll;
	FChoice<FLeaves::SizeBits> Long, Wide;
	std::vector<FChoice<FLeaves::DeepBits>> Deep(size_t(1) << FLeaves::DeepBits);
	uint64_t At = 0;
	int WasDeep = 0;
	if constexpr (!C::Writes) L.All.resize(L.Num);
	for (FLeaves::FLeaf& One : L.All)
	{
		if (Code.Bad) return;
		const uint64_t To = At + uint64_t(Gap.Do(Code, C::Writes ? FInt(Weave(One.Place, L.Bits) - At) : 0));
		At = To;
		for (int32_t& P : One.Place) P = 0;
		for (int K = 0; K < L.Bits * 3; K++) One.Place[2 - K % 3] |= int32_t(To >> K & 1) << (K / 3);
		One.Up[0] = int32_t(UpX.Do(Code, uint32_t(One.Up[0])));
		One.Up[1] = int32_t(UpY[size_t(One.Up[0])].Do(Code, uint32_t(One.Up[1])));
		One.Roll = int32_t(Roll.Do(Code, uint32_t(One.Roll)));
		One.Long = int32_t(Long.Do(Code, uint32_t(One.Long)));
		if (L.Wide[1] > L.Wide[0]) One.Wide = int32_t(Wide.Do(Code, uint32_t(One.Wide)));
		One.Deep = WasDeep = int32_t(Deep[size_t(WasDeep)].Do(Code, uint32_t(One.Deep)));
	}
}

/** Two directions that stand upright on each other and on N, by N alone. */
inline void Aside(const double N[3], double A[3], double B[3])
{
	const double S = N[2] >= 0 ? 1 : -1, Q = -1 / (S + N[2]), R = N[0] * N[1] * Q;
	A[0] = 1 + S * N[0] * N[0] * Q; A[1] = S * R; A[2] = -S * N[0];
	B[0] = R; B[1] = S + N[1] * N[1] * Q; B[2] = -N[1];
}

/** A model as the game and the tools take it, in centimetres. */
struct FModel
{
	std::vector<float> Places, Normals, UVs[2];
	std::vector<uint8_t> Colours, Kinds;
	std::vector<uint32_t> Index;
};

inline void Grow(const FLeaves& L, FModel& Out)
{
	const int Half = (1 << (FLeaves::UpBits - 1)) - 1;
	uint32_t Base = uint32_t(Out.Places.size() / 3);
	const size_t More = size_t(L.Num) * L.Corners;
	Out.Places.reserve(Out.Places.size() + More * 3); Out.Normals.reserve(Out.Normals.size() + More * 3); Out.UVs[0].reserve(Out.UVs[0].size() + More * 2); Out.Colours.reserve(Out.Colours.size() + More * 4);
	for (uint32_t I = 0; I < L.Num; I++)
	{
		const FLeaves::FLeaf& One = L.All[I];
		const int32_t Folded[2] = { One.Up[0] - Half, One.Up[1] - Half };
		double Up[3], A[3], B[3], Along[3], Across[3], P[3], Swell[3];
		Unfold(Folded, Half, Up);
		Aside(Up, A, B);
		const double Turn = One.Roll * (6.283185307179586 / (1 << FLeaves::RollBits)), Cos = std::cos(Turn), Sin = std::sin(Turn);
		for (int K = 0; K < 3; K++) { Along[K] = A[K] * Cos + B[K] * Sin; P[K] = L.From[K] + One.Place[K] * double(L.Step); Swell[K] = P[K] - L.Middle[K]; }
		for (int K = 0; K < 3; K++) Across[K] = L.Hand * (Along[(K + 1) % 3] * Up[(K + 2) % 3] - Along[(K + 2) % 3] * Up[(K + 1) % 3]);
		const double Most = (1 << FLeaves::SizeBits) - 1, Long = L.Long[0] + (L.Long[1] - L.Long[0]) * One.Long / Most, Wide = L.Wide[0] + (L.Wide[1] - L.Wide[0]) * One.Wide / Most;
		const double Far = std::sqrt(Swell[0] * Swell[0] + Swell[1] * Swell[1] + Swell[2] * Swell[2]) + 1e-6;
		const uint8_t Tone = uint8_t((I * 2654435761u) >> 24), Green = uint8_t(One.Deep * 255 / ((1 << FLeaves::DeepBits) - 1));
		const double Rise = (L.Rise[0] + L.Rise[1] * P[2]) * 255;
		const uint8_t Blue = uint8_t(Rise < 0 ? 0 : Rise > 255 ? 255 : Rise);
		for (int C = 0; C < L.Corners; C++)
		{
			double N[3], Len = 0;
			for (int K = 0; K < 3; K++)
			{
				Out.Places.push_back(float(P[K] + Along[K] * Long * L.Shape[C][0] + Across[K] * Wide * L.Shape[C][1] + Up[K] * Long * L.Shape[C][2]));
				N[K] = L.Share[0] * Swell[K] / Far + L.Share[1] * Up[K] + (K == 2 ? L.Share[2] : 0);
				Len += N[K] * N[K];
			}
			Len = std::sqrt(Len) + 1e-9;
			double Full = 0;
			for (int K = 0; K < 3; K++) { N[K] = N[K] / Len + Across[K] * L.Lean[C]; Full += N[K] * N[K]; }
			Full = std::sqrt(Full) + 1e-9;
			for (int K = 0; K < 3; K++) Out.Normals.push_back(float(N[K] / Full));
			for (int K = 0; K < 2; K++) Out.UVs[0].push_back(L.UV[C][K]);
			for (const uint8_t V : { L.Tip[C] > 0 ? uint8_t(255) : Blue, Green, Tone, uint8_t(255) }) Out.Colours.push_back(V);
		}
		for (int F = 0; F < L.Faces; F++) { for (const uint8_t V : L.Face[F]) Out.Index.push_back(Base + V); Out.Kinds.push_back(uint8_t(L.Kind)); }
		Base += uint32_t(L.Corners);
	}
}

/** Everything of a mesh. GivenUses, GivenLooks and GivenNormals are for writing. */
template <class C> void Whole(C& Code, FMesh& M, int& NumKinds, const std::vector<FThree>& GivenUses, const std::vector<FLook>& GivenLooks, const float* GivenNormals)
{
	const uint32_t NumSpots = Word(Code, uint32_t(M.Spots.size())), NumFaces = Word(Code, uint32_t(M.Faces.size()));
	NumKinds = int(Code.Plain(uint32_t(NumKinds), 8));
	M.Sheets = int(Code.Plain(uint32_t(M.Sheets), 2));
	M.NormalBits = int(Code.Plain(uint32_t(M.NormalBits), 5));
	M.Grid = int(Code.Plain(uint32_t(M.Grid), 4));
	M.Inward = Code.Plain(M.Inward < 0, 1) ? -1 : 1;
	if (NumSpots > 40'000'000u || NumFaces > 40'000'000u || M.Sheets > 2 || M.NormalBits < 2 || M.NormalBits > 16) { Code.Bad = true; return; }
	if constexpr (!C::Writes) M.Rules.assign(size_t(NumKinds) * 2 * RuleSize, 0.0);
	for (int I = 0; I < NumKinds; I++) for (int Sheet = 0; Sheet < M.Sheets; Sheet++) for (int K = 0; K < RuleSize; K++)
	{
		double& V = M.Rules[(size_t(I) * 2 + Sheet) * RuleSize + K];
		V = Real(Code, float(V));
	}
	if (!NumFaces) return;
	Shape(Code, M, NumSpots, NumFaces, NumKinds);
	if (Code.Bad || M.Faces.size() != NumFaces) { Code.Bad = true; return; }
	Dress(Code, M, GivenUses, GivenLooks);
	if (Code.Bad) return;
	Turn(Code, M, GivenNormals);
}

/** Reads a model: Steps to a centimetre, and steps to one length of each picture. */
inline bool Open(const uint8_t* In, size_t Size, FModel& Out)
{
	FReader Code(In, Size);
	const float Steps = Real(Code, 0.f), Lengths[2] = { Real(Code, 0.f), Real(Code, 0.f) };
	const bool bLeaves = Code.Plain(0, 1) != 0;
	FMesh M;
	int NumKinds = 0;
	Whole(Code, M, NumKinds, {}, {}, nullptr);
	if (Code.Bad || !(Steps > 0) || !(Lengths[0] > 0) || !(Lengths[1] > 0)) return false;
	Own(M);
	const size_t Num = M.Looks.size();
	Out.Places.resize(Num * 3); Out.Colours.resize(Num * 4); Out.Normals.swap(M.Normals);
	for (int S = 0; S < M.Sheets; S++) Out.UVs[S].resize(Num * 2);
	for (size_t I = 0; I < Num; I++)
	{
		for (int K = 0; K < 3; K++) Out.Places[I * 3 + K] = float(M.Spots[M.SpotOf[I]].X[K] / double(Steps));
		for (int S = 0; S < M.Sheets; S++) for (int K = 0; K < 2; K++) Out.UVs[S][I * 2 + K] = float(M.Looks[I].UV[S][K] / double(Lengths[S]));
		std::memcpy(&Out.Colours[I * 4], M.Looks[I].Colour, 4);
	}
	Out.Index.reserve(M.Uses.size() * 3);
	for (const FThree& U : M.Uses) for (const int32_t V : U.V) Out.Index.push_back(uint32_t(V));
	Out.Kinds.swap(M.Kinds);
	if (bLeaves)
	{
		FLeaves L;
		Foliage(Code, L);
		if (Code.Bad || Out.UVs[1].size()) return false;
		Grow(L, Out);
	}
	return !Code.Bad;
}
}
