#pragma once

#include "CoreMinimal.h"
#include "HAL/PlatformFileManager.h"
#include "Misc/FileHelper.h"

/**
 * The files that tools/showcase writes. Little-endian, centimetres, X east, Y south, Z up, in the own space of each model.
 *
 * Models (.zsm): "ZSM1", count, then for each one its place in the file (uint64); there: name, flags, slots, corners and triangles.
 * One model can be read without the rest, so the game fetches a house's triangles only when it breaks.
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

	bool Load(FArchive& From)
	{
		uint32 Corners = 0, Triangles = 0;
		uint8 HasUV1 = 0;
		From << Name << Flags << Slots << Corners << Triangles << HasUV1;
		if (From.IsError() || Corners > 40'000'000u || Triangles > 40'000'000u) return false;
		const auto Fill = [&From](auto& Array, int64 Num) { Array.SetNumUninitialized(Num); From.Serialize(Array.GetData(), Num * Array.GetTypeSize()); };
		Fill(Positions, Corners);
		TArray<uint32> Packed;
		Fill(Packed, Corners);
		Normals.SetNumUninitialized(Corners);
		for (uint32 I = 0; I < Corners; I++) Normals[I] = Unpack(Packed[I]);
		Fill(UVs, Corners);
		if (HasUV1) Fill(UV1, Corners);
		Fill(Colors, Corners);
		Fill(Indices, int64(Triangles) * 3);
		Fill(TriangleSlots, Triangles);
		Fill(Parts, Triangles);
		return !From.IsError();
	}

	/** Two times 16 bits on the unfolded octahedron. */
	static FVector3f Unpack(uint32 N)
	{
		FVector3f V((N & 0xffff) / 32767.5f - 1.0f, (N >> 16) / 32767.5f - 1.0f, 0.0f);
		V.Z = 1.0f - FMath::Abs(V.X) - FMath::Abs(V.Y);
		if (V.Z < 0.0f)
		{
			const float X = V.X;
			V.X = (1.0f - FMath::Abs(V.Y)) * (X >= 0.0f ? 1.0f : -1.0f);
			V.Y = (1.0f - FMath::Abs(X)) * (V.Y >= 0.0f ? 1.0f : -1.0f);
		}
		return V.GetSafeNormal();
	}
};

/** Opens a file of models. Null, with nothing said, if there is none. */
inline TUniquePtr<FArchive> OpenShowcase(const FString& File, TArray<uint64>& Places)
{
	TUniquePtr<FArchive> Ar(IFileManager::Get().CreateFileReader(*File));
	uint32 Magic = 0, Num = 0;
	if (!Ar) return nullptr;
	*Ar << Magic << Num;
	if (Magic != 0x314d535au || Num > 100'000u) return nullptr;
	Places.SetNumUninitialized(Num);
	Ar->Serialize(Places.GetData(), int64(Num) * sizeof(uint64));
	return Ar->IsError() ? nullptr : MoveTemp(Ar);
}
