#include "ZoomiesHoles.h"

#include "Algo/Reverse.h"
#include "CesiumTile.h"
#include "Engine/World.h"
#include "Materials/MaterialParameterCollection.h"
#include "Materials/MaterialParameterCollectionInstance.h"
#include "ZoomiesEarth.h"

void UZoomiesHoles::Merge(TArray<FHole>& Found)
{
	constexpr double Near = 300.0; // pieces end a little before or behind their common line
	const auto Joined = [Near](const FHole& A, const FHole& B, FHole& One)
	{
		for (int32 I = 0; I < 4; ++I) for (int32 J = 0; J < 4; ++J)
		{
			// All go round the same way, so the other one has the common side the other way about.
			const FVector2D Left = A.Corner[I], Right = A.Corner[(I + 1) % 4];
			if (FVector2D::Distance(Left, B.Corner[(J + 1) % 4]) > Near || FVector2D::Distance(Right, B.Corner[J]) > Near) continue;
			One = { { A.Corner[(I + 2) % 4], A.Corner[(I + 3) % 4], B.Corner[(J + 2) % 4], B.Corner[(J + 3) % 4] } };
			return FMath::PointDistToSegment(FVector(Left, 0.0), FVector(One.Corner[1], 0.0), FVector(One.Corner[2], 0.0)) < Near
				&& FMath::PointDistToSegment(FVector(Right, 0.0), FVector(One.Corner[3], 0.0), FVector(One.Corner[0], 0.0)) < Near;
		}
		return false;
	};
	for (int32 First = 0; First < Found.Num(); ++First) for (int32 Second = First + 1; Second < Found.Num(); ++Second)
	{
		FHole One;
		if (!Joined(Found[First], Found[Second], One)) continue;
		Found[First] = One;
		Found.RemoveAt(Second);
		// The larger one may fit others that the smaller ones didn't.
		First = -1;
		break;
	}
}

void UZoomiesHoles::Add(const TArray<TArray<FVector2D>>& Shapes, const UZoomiesEarth& Earth, int32 UpTo)
{
	TArray<FHole> Found;
	for (const TArray<FVector2D>& Shape : Shapes)
	{
		TArray<FVector2D> Flat;
		double Area = 0.0;
		for (const FVector2D& Corner : Shape) Flat.Emplace(FVector2D(Earth.GeoToWorld(Corner.X, Corner.Y, Earth.GetOrigin().Height)));
		for (int32 Index = 0; Index < Flat.Num(); ++Index) Area += FVector2D::CrossProduct(Flat[Index], Flat[(Index + 1) % Flat.Num()]);
		if (Area < 0.0) Algo::Reverse(Flat);
		// A shape with more than four corners becomes several with four.
		for (int32 First = 1; First + 1 < Flat.Num(); First += 2)
		{
			Found.Add({ { Flat[0], Flat[First], Flat[First + 1], Flat[FMath::Min(First + 2, Flat.Num() - 1)] } });
		}
	}
	Merge(Found);
	// He is near the origin. Further away a hole matters less: our ground lies a little higher there and covers this one.
	Found.Sort([](const FHole& A, const FHole& B) { return (A.Corner[0] + A.Corner[2]).SizeSquared() < (B.Corner[0] + B.Corner[2]).SizeSquared(); });
	Found.SetNum(FMath::Min(Found.Num(), UpTo - Holes.Num()));
	Holes.Append(Found);
}

void UZoomiesHoles::Set(const TArray<TArray<FVector2D>>& Shapes, const TArray<TArray<FVector2D>>& KeptShapes, const UZoomiesEarth& Earth)
{
	Holes.Reset();
	Add(KeptShapes, Earth, Most - 6);
	Kept = Holes.Num();
	Add(Shapes, Earth, Most);

	UMaterialParameterCollection* Space = LoadObject<UMaterialParameterCollection>(nullptr, TEXT("/ZoomiesTerrain/Materials/MPC_Space.MPC_Space"), nullptr, LOAD_Quiet | LOAD_NoWarn);
	UMaterialParameterCollectionInstance* Numbers = Space && GetWorld() ? GetWorld()->GetParameterCollectionInstance(Space) : nullptr;
	if (!Numbers) return;
	const auto Tell = [Numbers](const FString& Name, const FVector2D& A, const FVector2D& B) { Numbers->SetVectorParameterValue(*Name, FLinearColor(float(A.X), float(A.Y), float(B.X), float(B.Y))); };
	FBox2D All(ForceInit);
	for (int32 Index = 0; Index < Holes.Num(); ++Index)
	{
		const FHole& Hole = Holes[Index];
		for (const FVector2D& Corner : Hole.Corner) All += Corner;
		Tell(FString::Printf(TEXT("HoleA%d"), Index), Hole.Corner[0], Hole.Corner[1]);
		Tell(FString::Printf(TEXT("HoleB%d"), Index), Hole.Corner[2], Hole.Corner[3]);
	}
	Tell(TEXT("HoleCount"), FVector2D(Holes.Num(), Kept), FVector2D::ZeroVector);
	Tell(TEXT("HoleAll"), All.bIsValid ? All.Min : FVector2D::ZeroVector, All.bIsValid ? All.Max : FVector2D::ZeroVector);
}

bool UZoomiesHoles::Holds(const FHole& Hole, const FVector2D& Spot, double Slack)
{
	for (int32 Side = 0; Side < 4; ++Side)
	{
		const FVector2D Way = Hole.Corner[(Side + 1) % 4] - Hole.Corner[Side];
		if (FVector2D::CrossProduct(Way, Spot - Hole.Corner[Side]) < -Slack * Way.Size()) return false;
	}
	return true;
}

bool UZoomiesHoles::ShouldExclude_Implementation(const UCesiumTile* Tile)
{
	const FBoxSphereBounds& Bounds = Tile->Bounds;
	const FVector2D Middle(Bounds.Origin), Half(Bounds.BoxExtent);
	// The other side of the Earth is under the holes too.
	if (FMath::Abs(Bounds.Origin.Z) > 2000000.0) return false;
	const FBox2D Box(Middle - Half, Middle + Half);
	for (int32 Index = 0; Index < Holes.Num(); ++Index)
	{
		const FHole& Hole = Holes[Index];
		if (Index < Kept)
		{
			if (FBox2D(Hole.Corner, 4).Intersect(Box)) return false;
			continue;
		}
		if (!Holds(Hole, Middle, 0.0)) continue;
		// Away from the origin north turns a little, and the box around a tile is larger than the tile. Its edges run
		// along the hole's.
		const FVector2D Along = (Hole.Corner[1] - Hole.Corner[0]).GetSafeNormal();
		const FVector2D Turned = FMath::Abs(Along.X) > FMath::Abs(Along.Y) ? Along : FVector2D(Along.Y, -Along.X);
		const double C = FMath::Abs(Turned.X), S = FMath::Abs(Turned.Y), Whole = C * C - S * S;
		if (Whole < 0.1) continue;
		const FVector2D East = Turned * ((Half.X * C - Half.Y * S) / Whole), South = FVector2D(-Turned.Y, Turned.X) * ((Half.Y * C - Half.X * S) / Whole);
		constexpr double Slack = 20.0;
		if (Holds(Hole, Middle + East + South, Slack) && Holds(Hole, Middle + East - South, Slack) && Holds(Hole, Middle - East + South, Slack) && Holds(Hole, Middle - East - South, Slack)) return true;
	}
	return false;
}
