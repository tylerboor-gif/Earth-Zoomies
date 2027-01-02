#include "ShowcaseLayout.h"

#include "Algo/Sort.h"
#include "HAL/FileManager.h"

namespace
{
	template <typename T> void Fill(FArchive& Ar, TArray<T>& Array, int64 Count)
	{
		if (Count < 0 || Count > 100'000'000 || Ar.IsError()) { Ar.SetError(); return; }
		Array.SetNumUninitialized(Count);
		Ar.Serialize(Array.GetData(), Count * sizeof(T));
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
	if (Magic != 0x324c535au) return false;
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
		TArray<float> Rows; // x, y, z, turn in degrees, lean in degrees, size across, size up
		Fill(Rows, int64(Copies) * 7);
		if (Ar->IsError()) return false;
		Group.Copies.Reserve(Copies);
		for (uint32 I = 0; I < Copies; I++)
		{
			const float* const R = &Rows[I * 7];
			Group.Copies.Emplace(FRotator3f(R[4], R[3], 0.0f), FVector3f(R[0], R[1], R[2]), FVector3f(R[5], R[5], R[6]));
		}
		Fill(Group.Data, int64(Copies) * Group.Numbers);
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
	*Ar << Side << Cell;
	if (Ar->IsError() || Side <= 0 || Side > 8192) return false;
	const int64 Cells = int64(Side) * Side;
	Fill(*Ar, Growth, Cells);
	Fill(*Ar, Heights, Cells);
	Fill(*Ar, Tints, Cells);
	return !Ar->IsError();
}
