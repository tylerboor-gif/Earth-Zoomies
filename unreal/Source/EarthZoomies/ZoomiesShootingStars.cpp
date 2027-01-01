#include "ZoomiesShootingStars.h"

#include "Algo/Find.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInterface.h"

namespace
{
	// Everything in cm and seconds.
	constexpr double Far = 30000.0;    // where they come from
	constexpr double Behind = -6000.0; // where they are gone
	constexpr double Reach = 450.0;    // how near he has to come. Generous, for he has a whole body to catch with
	constexpr double Every = 0.28;
	constexpr double Burst = 0.6;
	constexpr double Long = 5000.0, Wide = 260.0; // the glow is much wider than the star
	constexpr double Least = 0.05;    // never narrower than this from where he looks, or the far ones were not to be seen
}

AZoomiesShootingStars::AZoomiesShootingStars()
{
	PrimaryActorTick.bCanEverTick = false;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
}

int32 AZoomiesShootingStars::Fly(float Seconds, const FTransform& Frame, const FVector& Him, const FVector& Eye, bool bMore)
{
	if (Looks.IsEmpty())
	{
		UStaticMesh* Sheet = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
		UMaterialInterface* Glow = LoadObject<UMaterialInterface>(nullptr, TEXT("/ZoomiesTerrain/Materials/M_ShootingStar.M_ShootingStar"), nullptr, LOAD_Quiet | LOAD_NoWarn);
		if (!Sheet || !Glow) return 0;
		for (int32 Index = 0; Index < Most; ++Index)
		{
			UStaticMeshComponent* Look = NewObject<UStaticMeshComponent>(this);
			Look->SetupAttachment(RootComponent);
			Look->SetStaticMesh(Sheet);
			Look->SetMaterial(0, Glow);
			Look->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Look->SetCastShadow(false);
			Look->SetVisibility(false);
			Look->RegisterComponent();
			Looks.Add(Look);
		}
	}
	SetActorTransform(Frame);
	Seconds = FMath::Min(Seconds, 0.1f); // after a freeze they go on from where they were, and do not all leap past him

	Next -= Seconds;
	if (bMore && Next <= 0.0)
	{
		Next = Every * FMath::FRandRange(0.6, 1.4);
		if (FStar* Free = Algo::FindByPredicate(Stars, [](const FStar& One) { return One.Age < 0.0; }))
		{
			*Free = FStar();
			Free->Age = 0.0;
			// Every fourth one comes close to where he is, so that there is always one within reach.
			const bool bNear = Sent++ % 4 == 0;
			const double Side = bNear ? Him.Y + FMath::FRandRange(-900.0, 900.0) : FMath::FRandRange(-3200.0, 3200.0);
			const double High = bNear ? Him.Z + FMath::FRandRange(-600.0, 600.0) : FMath::FRandRange(-1500.0, 1500.0);
			const double Pace = FMath::FRandRange(8000.0, 12000.0);
			// From a little above and aside, as if they fell past him to the Earth.
			const FVector From(Far, Side + FMath::FRandRange(-9000.0, 9000.0), High + FMath::FRandRange(1000.0, 11000.0));
			Free->Speed = (FVector(0.0, Side, High) - From).GetSafeNormal() * Pace;
			Free->At = From;
		}
	}

	int32 Caught = 0;
	for (int32 Index = 0; Index < Most; ++Index)
	{
		FStar& One = Stars[Index];
		UStaticMeshComponent* Look = Looks[Index];
		if (One.Age >= 0.0)
		{
			One.Age += Seconds;
			if (One.Caught >= 0.0)
			{
				One.Caught += Seconds;
				One.At = Him; // it bursts around him
				if (One.Caught > Burst) One.Age = -1.0;
			}
			else
			{
				const FVector Was = One.At;
				One.At += One.Speed * Seconds;
				// The whole way of this frame counts, or a slow computer would let them slip through.
				if (FMath::PointDistToSegment(Him, Was, One.At) < Reach)
				{
					One.Caught = 0.0;
					++Caught;
				}
				else if (One.At.X < Behind) One.Age = -1.0;
			}
		}
		Look->SetVisibility(One.Age >= 0.0);
		if (One.Age < 0.0) continue;
		// A flat picture that always faces him, drawn out along the way the star goes. X is that way, Z looks at him.
		const bool bBurst = One.Caught >= 0.0;
		const double Gone = FMath::Max(0.0, One.Caught) / Burst;
		const double Off = FVector::Dist(Eye, One.At);
		const FVector Facing = (Eye - One.At).GetSafeNormal(UE_SMALL_NUMBER, FVector::BackwardVector);
		const FVector Way = FVector::VectorPlaneProject(One.Speed.GetSafeNormal(), Facing);
		const double Width = bBurst ? 500.0 : FMath::Max(Wide, Off * Least);
		const double Length = bBurst ? Width : Width + Long * Way.Size();
		const FVector Ahead = Way.GetSafeNormal(UE_SMALL_NUMBER, FVector::UpVector);
		Look->SetRelativeTransform(FTransform(FRotationMatrix::MakeFromZX(Facing, Ahead).ToQuat(), One.At - Ahead * ((Length - Width) * 0.5), FVector(Length, Width, 100.0) * 0.01));
		// The ones that pass close by the camera fade, or they would fill the picture.
		const double Shown = bBurst ? 1.0 - Gone : FMath::Min(1.0, One.Age * 2.0) * FMath::Clamp(Off / 1200.0 - 0.3, 0.0, 1.0);
		Look->SetCustomPrimitiveDataFloat(0, Shown);
		Look->SetCustomPrimitiveDataFloat(1, bBurst ? FMath::Max(0.01, Gone) : 0.0);
		Look->SetCustomPrimitiveDataFloat(2, Length / Width);
	}
	return Caught;
}

void AZoomiesShootingStars::Clear()
{
	for (FStar& One : Stars) One = FStar();
	for (UStaticMeshComponent* Look : Looks) Look->SetVisibility(false);
	Next = 0.0;
	Sent = 0;
}
