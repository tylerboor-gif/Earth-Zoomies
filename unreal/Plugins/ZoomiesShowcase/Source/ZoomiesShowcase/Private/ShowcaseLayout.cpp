#include "ShowcaseLayout.h"

#include "Algo/Sort.h"
#include "HAL/FileManager.h"
#include "ShowcaseCoder.h"

namespace
{
	template <typename T> void Fill(FArchive& Ar, TArray<T>& Array, int64 Count)
	{
		if (Count < 0 || Count > 100'000'000 || Ar.IsError()) { Ar.SetError(); return; }
		Array.SetNumUninitialized(Count);
		Ar.Serialize(Array.GetData(), Count * sizeof(T));
	}

	/** The next packed part of a file: its size, then its bytes. */
	bool Part(FArchive& Ar, TArray<uint8>& Bytes)
	{
		uint32 Size = 0;
		Ar << Size;
		if (int64(Size) > Ar.TotalSize() - Ar.Tell()) { Ar.SetError(); return false; }
		Fill(Ar, Bytes, Size);
		return !Ar.IsError();
	}

	/** Rows as zsm.table writes them: a step for each column, then whole numbers. */
	bool Rows(FArchive& Ar, int64 Num, int32 Columns, TArray<float>& Out)
	{
		TArray<float> Steps;
		TArray<uint8> Bytes;
		Fill(Ar, Steps, Columns);
		if (Num > 20'000'000 || !Part(Ar, Bytes)) return false;
		TArray<int32> Whole;
		Whole.SetNumUninitialized(Num * Columns);
		Tight::FReader Code(Bytes.GetData(), size_t(Bytes.Num()));
		Tight::Table(Code, Whole.GetData(), size_t(Num), Columns);
		if (Code.Bad) return false;
		Out.SetNumUninitialized(Whole.Num());
		for (int64 Row = 0, I = 0; Row < Num; Row++) for (int32 K = 0; K < Columns; K++, I++) Out[I] = float(Whole[I] * double(Steps[K]));
		return true;
	}

	/** A map as zsm.chart writes it. */
	bool Chart(FArchive& Ar, int32 Side, const TArray<uint8>* Skip, int32 Slack, int32 Few, TArray<int32>& Out)
	{
		TArray<uint8> Bytes;
		if (!Part(Ar, Bytes)) return false;
		Out.SetNumUninitialized(int64(Side) * Side);
		Tight::FReader Code(Bytes.GetData(), size_t(Bytes.Num()));
		Tight::Map(Code, Out.GetData(), Side, Side, Skip ? Skip->GetData() : nullptr, Slack, Few);
		return !Code.Bad;
	}

	/** Each cell that has one that is not zero beside or in it. */
	TArray<uint8> Around(const TArray<uint8>& In, int32 Side)
	{
		TArray<uint8> Out;
		Out.SetNumZeroed(In.Num());
		for (int32 Y = 0; Y < Side; Y++)
			for (int32 X = 0; X < Side; X++)
				if (In[Y * Side + X])
					for (int32 V = FMath::Max(Y - 1, 0); V <= FMath::Min(Y + 1, Side - 1); V++)
						for (int32 U = FMath::Max(X - 1, 0); U <= FMath::Min(X + 1, Side - 1); U++) Out[V * Side + U] = 1;
		return Out;
	}

	/** Undergrowth, reeds and what sticks out of a roof by a hand. A square kilometre has up to 35,000 wild shrubs: as solid things they alone took a second. */
	bool IsSolid(const FShowcaseLayout::FGroup& Group)
	{
		if (Group.Kind == FShowcaseLayout::EKind::Kit) return false; // the wall is closed behind it
		static const TCHAR* const Soft[] = { TEXT("wild"), TEXT("Mulch"), TEXT("Reeds"), TEXT("RoofVent"), TEXT("RoofPipe") };
		for (const TCHAR* const Name : Soft) if (Group.Model.StartsWith(Name)) return false;
		return true;
	}

	/** Cuts a group at the middle of its longer side until no part has more copies than Most: each part is put up or made solid in one go, and the game would stop for a large one. */
	void Cut(FShowcaseLayout::FGroup&& Group, int32 Most, TArray<FShowcaseLayout::FGroup>& Out)
	{
		const int32 Num = Group.Copies.Num();
		if (Num <= Most) { Out.Add(MoveTemp(Group)); return; }
		FBox3f Box(ForceInit);
		for (const FTransform3f& Copy : Group.Copies) Box += Copy.GetLocation();
		const int32 Axis = Box.GetSize().X > Box.GetSize().Y ? 0 : 1;
		TArray<int32> Order;
		Order.SetNumUninitialized(Num);
		for (int32 I = 0; I < Num; I++) Order[I] = I;
		Algo::SortBy(Order, [&](int32 I) { return Group.Copies[I].GetLocation()[Axis]; });
		for (int32 Half = 0; Half < 2; Half++)
		{
			FShowcaseLayout::FGroup Part;
			Part.Model = Group.Model;
			Part.Kind = Group.Kind;
			Part.Numbers = Group.Numbers;
			Part.Reach = Group.Reach;
			Part.bSolid = Group.bSolid;
			for (int32 K = Half ? Num / 2 : 0; K < (Half ? Num : Num / 2); K++)
			{
				Part.Copies.Add(Group.Copies[Order[K]]);
				if (Group.Numbers) Part.Data.Append(&Group.Data[Order[K] * Group.Numbers], Group.Numbers);
			}
			Cut(MoveTemp(Part), Most, Out);
		}
	}
}

bool FShowcaseLayout::Load(const FString& File, bool bHead)
{
	const TUniquePtr<FArchive> Ar(IFileManager::Get().CreateFileReader(*File));
	if (!Ar) return false;
	uint32 Magic = 0, Num = 0;
	*Ar << Magic << Lon << Lat << Altitude << Heading << SpotLon << SpotLat;
	if (Magic != 0x334c535au) return false;
	const auto Fill = [&Ar](auto& Array, int64 Count) { ::Fill(*Ar, Array, Count); };
	for (FVector2D& Corner : Corners) *Ar << Corner;
	for (TArray<FVector>& Edge : Edges)
	{
		*Ar << Num;
		Fill(Edge, Num);
	}
	if (bHead) return !Ar->IsError();
	*Ar << Num;
	if (Num > 10'000u) return false;
	Groups.SetNum(Num);
	for (FGroup& Group : Groups)
	{
		uint8 Kind = 0;
		uint32 Copies = 0;
		*Ar << Group.Model << Kind << Group.Numbers << Group.Reach << Copies;
		Group.Kind = EKind(Kind);
		TArray<float> All; // x, y, z, turn in degrees, lean in degrees, size across, size up, and the numbers of each copy
		const int32 Columns = 7 + Group.Numbers;
		if (Ar->IsError() || !Rows(*Ar, Copies, Columns, All)) return false;
		Group.Copies.Reserve(Copies);
		Group.Data.Reserve(int64(Copies) * Group.Numbers);
		for (uint32 I = 0; I < Copies; I++)
		{
			const float* const R = &All[int64(I) * Columns];
			Group.Copies.Emplace(FRotator3f(R[4], R[3], 0.0f), FVector3f(R[0], R[1], R[2]), FVector3f(R[5], R[5], R[6]));
			Group.Data.Append(R + 7, Group.Numbers);
		}
	}
	*Ar << Num;
	if (Num > 100'000u) return false;
	Houses.SetNum(Num);
	for (FHouse& House : Houses)
	{
		uint32 Points = 0;
		*Ar << House.Key << House.At << House.Yaw << House.Base << House.Eave << House.Storey << House.Model << Points;
		Fill(House.Outline, Points);
	}
	LawnAt = Ar->Tell();
	if (Ar->IsError()) return false;
	TArray<FGroup> Parts;
	for (FGroup& Group : Groups)
	{
		Group.bSolid = IsSolid(Group);
		Cut(MoveTemp(Group), Group.bSolid ? 100 : 2000, Parts);
	}
	Groups = MoveTemp(Parts);
	for (int32 G = 0; G < Groups.Num(); G++)
	{
		if (Groups[G].Kind != EKind::Kit) continue;
		if (Groups[G].Numbers != 9) return false;
		for (int32 I = 0; I < Groups[G].Copies.Num(); I++) if (const int32 House = FMath::RoundToInt32(Groups[G].Data[I * 9 + 8]); Houses.IsValidIndex(House)) Houses[House].Kit.Emplace(G, I);
	}
	return true;
}

bool FShowcaseLawn::Load(const FString& File, int64 At)
{
	const TUniquePtr<FArchive> Ar(IFileManager::Get().CreateFileReader(*File));
	if (!Ar) return false;
	Ar->Seek(At);
	uint32 Names = 0;
	*Ar << Side << Cell << Names;
	if (Ar->IsError() || Side <= 0 || Side > 8192 || Side % 2 || Names > 32) return false;
	TArray<uint8> Name;
	Fill(*Ar, Name, Names);
	const int64 Cells = int64(Side) * Side;
	TArray<int32> Map;
	if (!Chart(*Ar, Side, nullptr, 0, Names, Map)) return false;
	Growth.SetNumUninitialized(Cells);
	for (int64 I = 0; I < Cells; I++) Growth[I] = Name[Map[I]];
	// Heights and tints are there only where something grows, or beside that.
	const auto Not = [](TArray<uint8>& Flags) { for (uint8& Flag : Flags) Flag = !Flag; };
	TArray<uint8> Bare = Around(Growth, Side);
	const int32 Half = Side / 2;
	TArray<uint8> Wide;
	Wide.SetNumZeroed(Half * Half);
	for (int32 Y = 0; Y < Side; Y++) for (int32 X = 0; X < Side; X++) Wide[Y / 2 * Half + X / 2] |= Bare[Y * Side + X];
	Wide = Around(Wide, Half);
	Not(Bare);
	Not(Wide);
	if (!Chart(*Ar, Side, &Bare, 1, 0, Map)) return false;
	Heights.SetNumUninitialized(Cells);
	for (int64 I = 0; I < Cells; I++) Heights[I] = int16(FMath::Clamp(Map[I], -32000, 32000));
	TArray<int32> Green, Blue, Red; // the last two less the first, a metre apart
	if (!Chart(*Ar, Half, &Wide, 2, 0, Green) || !Chart(*Ar, Half, &Wide, 2, 0, Blue) || !Chart(*Ar, Half, &Wide, 2, 0, Red)) return false;
	Tints.SetNumUninitialized(Cells);
	for (int32 Y = 0; Y < Side; Y++)
		for (int32 X = 0; X < Side; X++)
		{
			const int32 U = X / 2, V = Y / 2, U2 = FMath::Clamp(U + (X % 2 ? 1 : -1), 0, Half - 1), V2 = FMath::Clamp(V + (Y % 2 ? 1 : -1), 0, Half - 1);
			const auto Mix = [&](const TArray<int32>& Of) { return (9 * Of[V * Half + U] + 3 * Of[V * Half + U2] + 3 * Of[V2 * Half + U] + Of[V2 * Half + U2] + 8) >> 4; };
			const int32 G = Mix(Green);
			Tints[Y * Side + X] = Bare[Y * Side + X] ? FColor::White : FColor(uint8(FMath::Clamp(G + Mix(Red), 0, 255)), uint8(FMath::Clamp(G, 0, 255)), uint8(FMath::Clamp(G + Mix(Blue), 0, 255)));
		}

	uint32 Runs = 0, Points = 0;
	*Ar << Runs << Points;
	TArray<float> Firsts, Steps; // where each run begins and how many points it has; then how far it is from one to the next
	if (Ar->IsError() || Runs > Points || Points > 10'000'000u || !Rows(*Ar, Runs, 3, Firsts) || !Rows(*Ar, Points - Runs, 2, Steps)) return false;
	const int32 Across = Side / EdgeCells;
	TArray<FEdge> All;
	TArray<int32> Squares;
	All.Reserve(Points);
	Squares.Reserve(Points);
	EdgeStarts.SetNumZeroed(Across * Across + 1);
	int64 Next = 0;
	for (uint32 Run = 0; Run < Runs; Run++)
	{
		const int32 Length = FMath::RoundToInt32(Firsts[Run * 3 + 2]);
		if (Length < 1 || Next + (Length - 1) * 2ll > Steps.Num()) return false;
		FIntPoint Here(FMath::RoundToInt32(Firsts[Run * 3]), FMath::RoundToInt32(Firsts[Run * 3 + 1])), Before = Here;
		for (int32 I = 0; I < Length; I++)
		{
			FIntPoint After = Here;
			if (I + 1 < Length)
			{
				After += FIntPoint(FMath::RoundToInt32(Steps[Next]), FMath::RoundToInt32(Steps[Next + 1]));
				Next += 2;
			}
			const FIntPoint Along = After - Before, Spot = Here; // as its neighbours on both sides lie
			Before = Here;
			Here = After;
			const FIntPoint Square(FMath::FloorToInt32((Spot.X / Cell + Side * 0.5f) / EdgeCells), FMath::FloorToInt32((Spot.Y / Cell + Side * 0.5f) / EdgeCells));
			if (Square.X < 0 || Square.Y < 0 || Square.X >= Across || Square.Y >= Across) continue;
			All.Add({ FVector2f(Spot.X, Spot.Y), FMath::Atan2(float(Along.Y), float(Along.X)) });
			Squares.Add(Square.Y * Across + Square.X);
			EdgeStarts[Squares.Last() + 1]++;
		}
	}
	for (int32 I = 1; I < EdgeStarts.Num(); I++) EdgeStarts[I] += EdgeStarts[I - 1];
	TArray<int32> Free(EdgeStarts);
	Edges.SetNumUninitialized(All.Num());
	for (int32 I = 0; I < All.Num(); I++) Edges[Free[Squares[I]]++] = All[I];
	return true;
}

TConstArrayView<FShowcaseLawn::FEdge> FShowcaseLawn::EdgesIn(FIntPoint Square) const
{
	const int32 Across = Side / EdgeCells, I = Square.Y * Across + Square.X;
	if (Square.X < 0 || Square.Y < 0 || Square.X >= Across || Square.Y >= Across || !EdgeStarts.IsValidIndex(I + 1)) return {};
	return MakeArrayView(Edges).Slice(EdgeStarts[I], EdgeStarts[I + 1] - EdgeStarts[I]);
}
