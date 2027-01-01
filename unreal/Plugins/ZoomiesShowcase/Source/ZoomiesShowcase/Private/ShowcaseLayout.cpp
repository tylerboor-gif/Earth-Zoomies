#include "ShowcaseLayout.h"

#include "HAL/FileManager.h"

bool FShowcaseLayout::Load(const FString& File, bool bHead)
{
	const TUniquePtr<FArchive> Ar(IFileManager::Get().CreateFileReader(*File));
	if (!Ar) return false;
	uint32 Magic = 0, Num = 0;
	*Ar << Magic << Lon << Lat << Altitude << Heading << SpotLon << SpotLat;
	if (Magic != 0x324c535au) return false;
	const auto Fill = [&Ar](auto& Array, int64 Count) { if (Count < 0 || Count > 100'000'000 || Ar->IsError()) { Ar->SetError(); return; } Array.SetNumUninitialized(Count); Ar->Serialize(Array.GetData(), Count * Array.GetTypeSize()); };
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
	*Ar << Side << Cell;
	if (Side > 0 && Side <= 8192)
	{
		const int64 Cells = int64(Side) * Side;
		Fill(Growth, Cells);
		Fill(Heights, Cells);
		Fill(Tints, Cells);
	}
	return !Ar->IsError();
}
