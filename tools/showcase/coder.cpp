// Packs models for the game: the writing side of unreal/Plugins/ZoomiesShowcase/Source/ZoomiesShowcase/Private/ShowcaseCoder.h, for Python (zsm.py builds and calls it).
#include "ShowcaseCoder.h"
#include <algorithm>
#include <cstring>
#include <unordered_map>

using namespace Tight;

namespace
{
struct FPlace
{
	int32_t X[3];
	bool operator==(const FPlace& O) const { return X[0] == O.X[0] && X[1] == O.X[1] && X[2] == O.X[2]; }
};
struct FHash { size_t operator()(const FPlace& P) const { uint64_t H = 0; for (int32_t V : P.X) H = (H ^ uint32_t(V)) * 0x9E3779B97F4A7C15ull, H ^= H >> 29; return H; } };

/** The 2 x 3 numbers that come nearest to W = R D over all pairs, by normal equations. */
bool Fit(const double S[3][3], const double Q[2][3], int Wide, double Out[6])
{
	for (int Row = 0; Row < 2; Row++)
	{
		double M[3][4] = {};
		for (int I = 0; I < Wide; I++) { for (int J = 0; J < Wide; J++) M[I][J] = S[I][J] + (I == J ? 1e-6 * (S[0][0] + S[1][1] + S[2][2]) + 1e-9 : 0); M[I][3] = Q[Row][I]; }
		for (int I = 0; I < Wide; I++)
		{
			int P = I;
			for (int J = I + 1; J < Wide; J++) if (std::fabs(M[J][I]) > std::fabs(M[P][I])) P = J;
			std::swap(M[I], M[P]);
			if (std::fabs(M[I][I]) < 1e-12) return false;
			for (int J = 0; J < Wide; J++) if (J != I) { const double F = M[J][I] / M[I][I]; for (int K = I; K < 4; K++) M[J][K] -= F * M[I][K]; }
		}
		for (int I = 0; I < 3; I++) Out[Row * 3 + I] = I < Wide ? M[I][3] / M[I][I] : 0;
	}
	return true;
}
}

static int64_t Give(const FWriter& Code, uint8_t* Out, int64_t Room)
{
	if (int64_t(Code.Bytes.size()) > Room) return -int64_t(Code.Bytes.size());
	std::copy(Code.Bytes.begin(), Code.Bytes.end(), Out);
	return int64_t(Code.Bytes.size());
}

extern "C"
{
/** Returns the size, or minus the room that is needed. Kinds: one to a triangle, below 255. Own: 1 for kinds whose pictures begin in the corner of each
 * face, and are left to the reader. Leaves, Leaf: see FLeaves, nothing if it has none. Where: if given, room for six numbers about the result. */
int64_t zoomies_pack(int32_t Corners, const int32_t* Place, const float* Normal, const int32_t* UV, const int32_t* UV1, const uint8_t* Colour,
	int32_t Triangles, const int32_t* Index, const uint8_t* Kind, int32_t NumKinds, const uint8_t* Own, float Steps, const float* Lengths, int32_t NormalBits, int32_t Grid, double Still,
	const float* Leaves, int32_t NumLeaves, const int32_t* Leaf, uint8_t* Out, int64_t Room, int64_t* Where)
{
	FMesh M;
	M.Sheets = UV1 ? 2 : 1;
	M.NormalBits = NormalBits;
	M.Grid = Grid;
	M.Still = Still;
	const double OwnScale = double(Lengths[0]) / 100 / Steps;
	std::unordered_map<FPlace, int32_t, FHash> Known;
	Known.reserve(Corners);
	std::vector<int32_t> Spot(Corners);
	for (int32_t I = 0; I < Corners; I++)
	{
		FPlace P{ { Place[I * 3], Place[I * 3 + 1], Place[I * 3 + 2] } };
		const auto Got = Known.emplace(P, int32_t(M.Spots.size()));
		if (Got.second) M.Spots.push_back({ { P.X[0], P.X[1], P.X[2] } });
		Spot[I] = Got.first->second;
	}
	// Corners alike in everything are one.
	std::vector<FLook> Looks(Corners);
	std::vector<int32_t> One(Corners), Chain(Corners, -1), Head(M.Spots.size(), -1);
	for (int32_t I = 0; I < Corners; I++)
	{
		FLook& L = Looks[I];
		for (int K = 0; K < 2; K++) { L.UV[0][K] = UV[I * 2 + K]; L.UV[1][K] = UV1 ? UV1[I * 2 + K] : 0; }
		std::memcpy(L.Colour, Colour + size_t(I) * 4, 4);
		One[I] = I;
		for (int32_t Q = Head[Spot[I]]; Q >= 0; Q = Chain[Q])
			if (!std::memcmp(&Looks[Q], &L, sizeof L) && Normal[I * 3] * Normal[Q * 3] + Normal[I * 3 + 1] * Normal[Q * 3 + 1] + Normal[I * 3 + 2] * Normal[Q * 3 + 2] > 0.99999f) { One[I] = Q; break; }
		if (One[I] == I) { Chain[I] = Head[Spot[I]]; Head[Spot[I]] = I; }
	}
	std::vector<FThree> Uses;
	double Agree = 0;
	for (int32_t T = 0; T < Triangles; T++)
	{
		const int32_t* V = Index + size_t(T) * 3;
		const FThree F{ { Spot[V[0]], Spot[V[1]], Spot[V[2]] } };
		if (F.V[0] == F.V[1] || F.V[1] == F.V[2] || F.V[0] == F.V[2]) continue; // nothing of it is left in these steps
		M.Faces.push_back(F);
		M.Kinds.push_back(Kind[T]);
		Uses.push_back({ { One[V[0]], One[V[1]], One[V[2]] } });
		FInt N[3];
		Facing(M, M.Faces.size() - 1, N);
		const double L = std::sqrt(double(N[0] * N[0] + N[1] * N[1] + N[2] * N[2]));
		if (L > 0) for (int K = 0; K < 3; K++) Agree += N[K] / L * Normal[size_t(V[0]) * 3 + K];
	}
	M.Inward = Agree < 0 ? -1 : 1;

	// What each kind's pictures follow.
	M.Rules.assign(size_t(NumKinds) * 2 * RuleSize, 0.0);
	for (int Sheet = 0; Sheet < M.Sheets; Sheet++)
	{
		struct FSum { double S[2][3][3] = {}, Q[2][2][3] = {}; };
		std::vector<FSum> Sums(NumKinds);
		const auto Each = [&](auto&& Do)
		{
			for (size_t T = 0; T < M.Faces.size(); T++)
			{
				FInt N[3];
				Facing(M, T, N);
				if (!N[0] && !N[1] && !N[2]) continue;
				for (int K = 0; K < 2; K++)
				{
					const int32_t *A = M.Spots[M.Faces[T].V[K]].X, *B = M.Spots[M.Faces[T].V[K + 1]].X;
					const FLook &Q = Looks[Uses[T].V[K]], &R = Looks[Uses[T].V[K + 1]];
					const double W[2] = { double(R.UV[Sheet][0]) - Q.UV[Sheet][0], double(R.UV[Sheet][1]) - Q.UV[Sheet][1] };
					double Level[3], Up[3], D[2][3] = { { 0, 0, 0 }, { double(B[0]) - A[0], double(B[1]) - A[1], double(B[2]) - A[2] } };
					Frame(N, Level, Up);
					for (int J = 0; J < 3; J++) { D[0][0] += D[1][J] * Level[J]; D[0][1] += D[1][J] * Up[J]; }
					Do(M.Kinds[T], W, D, N, A, B);
				}
			}
		};
		Each([&](uint8_t Is, const double* W, const double D[2][3], const FInt*, const int32_t*, const int32_t*)
		{
			for (int Way = 0; Way < 2; Way++)
				for (int I = 0; I < 3; I++) { for (int J = 0; J < 3; J++) Sums[Is].S[Way][I][J] += D[Way][I] * D[Way][J]; for (int J = 0; J < 2; J++) Sums[Is].Q[Way][J][I] += W[J] * D[Way][I]; }
		});
		// Tried for each kind: what fits best level and upwards, straight from the place, and metres one way or the other.
		constexpr int Ways = 6;
		std::vector<double> Try(size_t(NumKinds) * Ways * RuleSize, 0.0), Cost(size_t(NumKinds) * Ways, 0.0);
		for (int I = 0; I < NumKinds; I++)
			for (int Way = 0; Way < Ways; Way++)
			{
				double* R = &Try[(size_t(I) * Ways + Way) * RuleSize];
				R[0] = Way == 1;
				if (Way < 2) Fit(Sums[I].S[Way], Sums[I].Q[Way], Way ? 3 : 2, R + 1);
				else { R[1] = Way & 1 ? OwnScale : -OwnScale; R[5] = Way & 2 ? OwnScale : -OwnScale; }
				for (int K = 0; K < RuleSize; K++) R[K] = float(R[K]);
			}
		Each([&](uint8_t Is, const double* W, const double[2][3], const FInt* N, const int32_t* A, const int32_t* B)
		{
			for (int Way = 0; Way < Ways; Way++)
			{
				double G[2];
				Move(&Try[(size_t(Is) * Ways + Way) * RuleSize], N, A, B, G);
				for (int K = 0; K < 2; K++) Cost[Is * Ways + Way] += std::log2(1 + std::fabs(W[K] - G[K]));
			}
		});
		for (int I = 0; I < NumKinds; I++)
		{
			const int Best = int(std::min_element(&Cost[I * Ways], &Cost[I * Ways] + Ways) - &Cost[I * Ways]);
			std::copy_n(&Try[(size_t(I) * Ways + Best) * RuleSize], RuleSize, &M.Rules[(size_t(I) * 2 + Sheet) * RuleSize]);
		}
		// Where a wall's picture starts, counted from the model's own middle: what most corners say.
		std::vector<std::vector<double>> Starts(size_t(NumKinds) * 2);
		for (size_t T = 0; T < M.Faces.size(); T++)
		{
			const double* Rule = &M.Rules[(size_t(M.Kinds[T]) * 2 + Sheet) * RuleSize];
			if (Rule[0] != 0) continue;
			FInt N[3];
			Facing(M, T, N);
			double G[2];
			const int32_t Zero[3] = {};
			Move(Rule, N, Zero, M.Spots[M.Faces[T].V[0]].X, G);
			for (int K = 0; K < 2; K++) Starts[size_t(M.Kinds[T]) * 2 + K].push_back(Looks[Uses[T].V[0]].UV[Sheet][K] - G[K]);
		}
		for (int I = 0; I < NumKinds; I++)
			for (int K = 0; K < 2; K++)
				if (std::vector<double>& All = Starts[size_t(I) * 2 + K]; !All.empty())
				{
					std::nth_element(All.begin(), All.begin() + All.size() / 2, All.end());
					M.Rules[(size_t(I) * 2 + Sheet) * RuleSize + 7 + K] = float(All[All.size() / 2]);
				}
	}

	// Pictures that begin in the corner of each face need no writing.
	for (int I = 0; I < NumKinds; I++)
		if (Own && Own[I])
		{
			double* R = &M.Rules[size_t(I) * 2 * RuleSize];
			const bool Plain = R[0] == 1;
			const double A = Plain || R[1] >= 0 ? OwnScale : -OwnScale, B = Plain || R[5] >= 0 ? OwnScale : -OwnScale;
			for (int K = 0; K < RuleSize; K++) R[K] = 0;
			R[0] = 2; R[1] = A; R[5] = B;
		}

	// Spots that no triangle uses any more would never be reached.
	{
		std::vector<int32_t> Left(M.Spots.size(), -1);
		std::vector<FSpot> Kept;
		for (FThree& F : M.Faces) for (int32_t& V : F.V) { if (Left[V] < 0) { Left[V] = int32_t(Kept.size()); Kept.push_back(M.Spots[V]); } V = Left[V]; }
		M.Spots.swap(Kept);
	}
	FWriter Code;
	Real(Code, Steps); Real(Code, Lengths[0]); Real(Code, Lengths[1]);
	Code.Plain(Leaves != nullptr, 1);
	Whole(Code, M, NumKinds, Uses, Looks, Normal);
	if (Leaves)
	{
		FLeaves L;
		const float* F = Leaves;
		L.Num = uint32_t(NumLeaves); L.Corners = int(*F++); L.Faces = int(*F++); L.Kind = int(*F++); L.Bits = int(*F++);
		for (int K = 0; K < L.Corners; K++) { for (float& V : L.Shape[K]) V = *F++; for (float& V : L.UV[K]) V = *F++; L.Lean[K] = *F++; L.Tip[K] = *F++; }
		for (int K = 0; K < L.Faces; K++) for (uint8_t& V : L.Face[K]) V = uint8_t(*F++);
		for (float* V : { &L.Step, &L.From[0], &L.From[1], &L.From[2], &L.Middle[0], &L.Middle[1], &L.Middle[2], &L.Share[0], &L.Share[1], &L.Share[2], &L.Rise[0], &L.Rise[1], &L.Long[0], &L.Long[1], &L.Wide[0], &L.Wide[1], &L.Hand }) *V = *F++;
		L.All.resize(size_t(NumLeaves));
		static_assert(sizeof(FLeaves::FLeaf) == 9 * sizeof(int32_t));
		std::memcpy(L.All.data(), Leaf, size_t(NumLeaves) * sizeof(FLeaves::FLeaf));
		std::sort(L.All.begin(), L.All.end(), [&](const FLeaves::FLeaf& A, const FLeaves::FLeaf& B) { return Weave(A.Place, L.Bits) < Weave(B.Place, L.Bits); });
		Foliage(Code, L);
	}
	Code.Finish();
	if (Where) { Where[0] = int64_t(Code.Bytes.size()); Where[3] = int64_t(M.Spots.size()); Where[4] = int64_t(M.Faces.size()); Where[5] = int64_t(M.Looks.size()); }
	return Give(Code, Out, Room);
}

/** A map (see Tight::Map). At is changed to what a reader will get. */
int64_t zoomies_map(int32_t* At, int32_t Wide, int32_t High, const uint8_t* Skip, int32_t Slack, int32_t Few, uint8_t* Out, int64_t Room)
{
	FWriter Code;
	Map(Code, At, Wide, High, Skip, Slack, Few);
	Code.Finish();
	return Give(Code, Out, Room);
}

int64_t zoomies_table(int32_t* At, int64_t Rows, int32_t Columns, uint8_t* Out, int64_t Room)
{
	FWriter Code;
	Table(Code, At, size_t(Rows), Columns);
	Code.Finish();
	return Give(Code, Out, Room);
}

/** And back again. Both return 0 if the bytes are damaged. */
int32_t zoomies_rows(const uint8_t* In, int64_t Size, int32_t* At, int64_t Rows, int32_t Columns)
{
	FReader Code(In, size_t(Size));
	Table(Code, At, size_t(Rows), Columns);
	return !Code.Bad;
}

int32_t zoomies_chart(const uint8_t* In, int64_t Size, int32_t* At, int32_t Wide, int32_t High, const uint8_t* Skip, int32_t Slack, int32_t Few)
{
	FReader Code(In, size_t(Size));
	Map(Code, At, Wide, High, Skip, Slack, Few);
	return !Code.Bad;
}

/** What a reader makes of it. Counts: corners, triangles, sheets. Call it once without arrays, then with them. Returns 0 if the bytes are damaged. */
int32_t zoomies_open(const uint8_t* In, int64_t Size, int64_t* Counts, float* Place, float* Normal, float* UV, float* UV1, uint8_t* Colour, uint32_t* Index, uint8_t* Kind)
{
	static thread_local FModel Kept;
	if (!Place)
	{
		Kept = FModel();
		if (!Open(In, size_t(Size), Kept)) return 0;
		Counts[0] = int64_t(Kept.Places.size() / 3); Counts[1] = int64_t(Kept.Kinds.size()); Counts[2] = Kept.UVs[1].empty() ? 1 : 2;
		return 1;
	}
	std::copy(Kept.Places.begin(), Kept.Places.end(), Place); std::copy(Kept.Normals.begin(), Kept.Normals.end(), Normal);
	std::copy(Kept.UVs[0].begin(), Kept.UVs[0].end(), UV); std::copy(Kept.UVs[1].begin(), Kept.UVs[1].end(), UV1);
	std::copy(Kept.Colours.begin(), Kept.Colours.end(), Colour); std::copy(Kept.Index.begin(), Kept.Index.end(), Index); std::copy(Kept.Kinds.begin(), Kept.Kinds.end(), Kind);
	Kept = FModel();
	return 1;
}
}
