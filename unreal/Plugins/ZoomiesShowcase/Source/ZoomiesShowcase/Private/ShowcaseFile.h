#pragma once

#include "CoreMinimal.h"
#include "HAL/PlatformFileManager.h"
#include "Misc/FileHelper.h"
#include "Serialization/MemoryReader.h"
#include "ShowcaseCoder.h"

/**
 * The files that tools/showcase/zsm.py writes. Centimetres, X east, Y south, Z up, in the own space of each model.
 *
 * Models (.zsm): "ZSM3", count, then for each one its place in the file (uint64); there: its size, a sum over it, its name, flags and slots, and the rest
 * as ShowcaseCoder.h packs it. One model can be read without the others, so the game fetches a house's triangles only when it breaks.
 */
struct FShowcaseModel
{
	enum EFlag : uint32 { Nanite = 1, Solid = 2, TwoSided = 4, NoField = 8, Precise = 16, Trunk = 32 };

	FString Name;
	uint32 Flags = 0;
	TArray<FString> Slots;
	TArray<FVector3f> Positions;
	TArray<FVector3f> Normals;
	TArray<FVector2f> UVs;
	TArray<FVector2f> UV1; // empty, or one per corner
	TArray<FColor> Colors;
	TArray<uint32> Indices;
	TArray<uint16> TriangleSlots;
	TArray<uint8> Parts; // EZoomiesSkin, one to a triangle

	/** Only what it is called. */
	static bool Peek(const TArray<uint8>& Packed, FString& Name)
	{
		if (Packed.Num() < 13) return false;
		FMemoryReader From(Packed);
		From.Seek(8);
		From << Name;
		return !From.IsError() && !Name.IsEmpty();
	}

	bool Load(const TArray<uint8>& Packed)
	{
		uint32 Size = 0;
		if (Packed.Num() < 8) return false;
		FMemory::Memcpy(&Size, Packed.GetData(), 4);
		if (Size != uint32(Packed.Num() - 8)) return false;
		FMemoryReader From(Packed);
		From.Seek(8);
		uint32 NumKinds = 0;
		TArray<uint16> Kinds; // of a triangle: its slot, and its part below that
		From << Name << Flags << Slots << NumKinds;
		if (From.IsError() || NumKinds > 255) return false;
		Kinds.SetNumUninitialized(NumKinds);
		From.Serialize(Kinds.GetData(), NumKinds * sizeof(uint16));
		if (From.IsError()) return false;
		for (const uint16 Kind : Kinds) if (!Slots.IsValidIndex(Kind >> 8)) return false;

		Tight::FModel Model;
		if (!Tight::Open(Packed.GetData() + From.Tell(), size_t(Packed.Num() - From.Tell()), Model)) return false;
		const int32 Corners = int32(Model.Places.size() / 3), Triangles = int32(Model.Kinds.size());
		const auto Take = [](auto& Array, const auto& Given, int32 Num) { Array.SetNumUninitialized(Num); FMemory::Memcpy(Array.GetData(), Given.data(), Given.size() * sizeof(Given[0])); };
		static_assert(sizeof(FVector3f) == 12 && sizeof(FVector2f) == 8 && sizeof(FColor) == 4);
		Take(Positions, Model.Places, Corners);
		Take(Normals, Model.Normals, Corners);
		Take(UVs, Model.UVs[0], Corners);
		if (!Model.UVs[1].empty()) Take(UV1, Model.UVs[1], Corners);
		Take(Colors, Model.Colours, Corners);
		Take(Indices, Model.Index, Triangles * 3);
		TriangleSlots.SetNumUninitialized(Triangles);
		Parts.SetNumUninitialized(Triangles);
		for (int32 T = 0; T < Triangles; T++)
		{
			const uint8 Kind = Model.Kinds[T];
			if (Kind >= NumKinds) return false;
			TriangleSlots[T] = Kinds[Kind] >> 8;
			Parts[T] = uint8(Kinds[Kind]);
		}
		return true;
	}
};

/** A file of models, opened for reading. */
class FShowcaseFile
{
public:
	explicit FShowcaseFile(const FString& File) : From(IFileManager::Get().CreateFileReader(*File))
	{
		uint32 Magic = 0, Num = 0;
		if (!From) return;
		*From << Magic << Num;
		if (Magic != 0x334d535au || Num > 100'000u) return;
		Places.SetNumUninitialized(Num);
		From->Serialize(Places.GetData(), int64(Num) * sizeof(uint64));
		if (From->IsError()) Places.Reset();
		else Places.Add(From->TotalSize());
	}
	int32 Num() const { return FMath::Max(Places.Num() - 1, 0); }

	/** The packed bytes of one model, for FShowcaseModel::Load. */
	bool Read(int32 Index, TArray<uint8>& Packed)
	{
		if (Index < 0 || Index >= Num() || Places[Index + 1] <= Places[Index] || Places[Index + 1] > uint64(From->TotalSize())) return false;
		Packed.SetNumUninitialized(Places[Index + 1] - Places[Index]);
		From->Seek(Places[Index]);
		From->Serialize(Packed.GetData(), Packed.Num());
		return !From->IsError();
	}

private:
	TUniquePtr<FArchive> From;
	TArray<uint64> Places; // and the file's end
};
