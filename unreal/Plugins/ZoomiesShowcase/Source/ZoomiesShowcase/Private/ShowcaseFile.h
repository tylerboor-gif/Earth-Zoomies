#pragma once

#include "CoreMinimal.h"
#include "HAL/PlatformFileManager.h"
#include "Misc/Compression.h"
#include "Misc/FileHelper.h"
#include "Serialization/MemoryReader.h"

/**
 * The files that tools/showcase/zsm.py writes. Centimetres, X east, Y south, Z up, in the own space of each model.
 *
 * Models (.zsm): "ZSM2", count, then for each one its place in the file (uint64); there: its size, its packed size, and the model packed with zlib.
 * One model can be read without the rest, so the game fetches a house's triangles only when it breaks.
 *
 * Corners are rounded to half a millimetre. Every row of numbers holds steps from one to the next, their lowest bytes first, then the next
 * ones: that packs fifteen times smaller than the floats.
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

	bool Load(const TArray<uint8>& Packed)
	{
		TArray<uint8> Plain;
		uint32 Size = 0;
		if (Packed.Num() < 8) return false;
		FMemory::Memcpy(&Size, Packed.GetData(), 4);
		if (Size > 1u << 30) return false;
		Plain.SetNumUninitialized(Size);
		if (!FCompression::UncompressMemory(NAME_Zlib, Plain.GetData(), Plain.Num(), Packed.GetData() + 8, Packed.Num() - 8)) return false;

		FMemoryReader From(Plain);
		uint32 Corners = 0, Triangles = 0;
		uint8 Sheets = 0;
		From << Name << Flags << Slots << Corners << Triangles << Sheets;
		if (From.IsError() || Corners > 40'000'000u || Triangles > 40'000'000u) return false;
		TArray<uint8> Bytes;
		TArray<int32> Row;
		const auto Next = [&](int64 Num, int32 Wide) -> const TArray<int32>&
		{
			Bytes.SetNumUninitialized(Num * Wide);
			From.Serialize(Bytes.GetData(), Bytes.Num());
			Row.SetNumUninitialized(Num);
			if (From.IsError()) FMemory::Memzero(Bytes.GetData(), Bytes.Num());
			uint32 Sum = 0;
			for (int64 I = 0; I < Num; I++)
			{
				uint32 Step = 0;
				for (int32 K = 0; K < Wide; K++) Step |= uint32(Bytes[K * Num + I]) << (8 * K);
				Sum += (Step >> 1) ^ (0u - (Step & 1u));
				Row[I] = int32(Sum);
			}
			return Row;
		};

		const auto Short = [&](auto& Array, int64 Num) { const TArray<int32>& Read = Next(Num, 1); Array.SetNumUninitialized(Num); for (int64 I = 0; I < Num; I++) Array[I] = Read[I]; };
		Short(TriangleSlots, Triangles);
		Short(Parts, Triangles);
		// The first corner of a triangle counts from the triangle before, the others from the first.
		Indices.SetNumUninitialized(int64(Triangles) * 3);
		for (int32 K = 0; K < 3; K++)
		{
			Next(Triangles, 3);
			for (uint32 T = 0; T < Triangles; T++)
			{
				const uint32 Corner = uint32(Row[T]) + (K ? Indices[T * 3] : 0u);
				if (Corner >= Corners) return false;
				Indices[T * 3 + K] = Corner;
			}
		}
		for (const uint16 Slot : TriangleSlots) if (!Slots.IsValidIndex(Slot)) return false;

		Positions.SetNumUninitialized(Corners);
		for (int32 K = 0; K < 3; K++)
		{
			Next(Corners, 3);
			for (uint32 I = 0; I < Corners; I++) Positions[I][K] = float(Row[I] * 0.05);
		}
		TArray<uint32> Folded;
		Folded.SetNumZeroed(Corners);
		for (int32 K = 0; K < 2; K++)
		{
			Next(Corners, 2);
			for (uint32 I = 0; I < Corners; I++) Folded[I] |= uint32(Row[I]) << (16 * K);
		}
		Normals.SetNumUninitialized(Corners);
		for (uint32 I = 0; I < Corners; I++) Normals[I] = Unfold(Folded[I]);

		// Where a picture lies on the ground follows from the place, so only what is left beyond that is in the file, for each slot by itself.
		TArray<uint16> Wears;
		Wears.SetNumZeroed(Corners);
		for (uint32 I = 0; I < Triangles * 3; I++) Wears[Indices[I]] = TriangleSlots[I / 3];
		for (TArray<FVector2f>* const Sheet : { &UVs, &UV1 })
		{
			if (Sheet == &UV1 && Sheets < 2) break;
			TArray<float> Rule;
			Rule.SetNumZeroed(Slots.Num() * 8);
			From.Serialize(Rule.GetData(), Rule.Num() * sizeof(float));
			Sheet->SetNumUninitialized(Corners);
			const double Unit = Sheet == &UV1 ? 1.0 / 65536.0 : 1.0 / 2048.0;
			for (int32 K = 0; K < 2; K++)
			{
				Next(Corners, 4);
				for (uint32 I = 0; I < Corners; I++)
				{
					const float* const R = &Rule[Wears[I] * 8 + K * 4];
					const FVector3f& P = Positions[I];
					(*Sheet)[I][K] = float(double(P.X) * R[0] + double(P.Y) * R[1] + double(P.Z) * R[2] + R[3] + Row[I] * Unit);
				}
			}
		}
		Colors.SetNumUninitialized(Corners);
		for (int32 K = 0; K < 4; K++)
		{
			Next(Corners, 2);
			for (uint32 I = 0; I < Corners; I++) reinterpret_cast<uint8*>(&Colors[I])[K] = uint8(Row[I]);
		}
		return !From.IsError();
	}

private:
	/** Two times 12 bits on the unfolded octahedron. */
	static FVector3f Unfold(uint32 N)
	{
		FVector3f V((N & 0xffff) / 2047.0f - 1.0f, (N >> 16) / 2047.0f - 1.0f, 0.0f);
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

/** A file of models, opened for reading. */
class FShowcaseFile
{
public:
	explicit FShowcaseFile(const FString& File) : From(IFileManager::Get().CreateFileReader(*File))
	{
		uint32 Magic = 0, Num = 0;
		if (!From) return;
		*From << Magic << Num;
		if (Magic != 0x324d535au || Num > 100'000u) return;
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
