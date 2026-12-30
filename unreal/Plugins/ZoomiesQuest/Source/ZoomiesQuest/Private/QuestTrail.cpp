#include "QuestTrail.h"

#include "GameFramework/Actor.h"
#include "ProceduralMeshComponent.h"

namespace
{
	constexpr int32 Points = 28;
	constexpr double Lasts = 0.55;       // seconds
	constexpr double Behind = 80;        // cm from his middle to his boots
	constexpr double Wide = 55;          // cm, each way
	constexpr double HoopSeconds = 0.6;

	/** Two strips along the way he came, crossing each other. Points far from each other or from him are never joined: see Rebase. */
	zquest::Mesh Strips()
	{
		zquest::Mesh Mesh;
		for (int32 Strip = 0; Strip < 2; ++Strip)
		{
			for (int32 Index = 0; Index < Points; ++Index)
			{
				const zquest::Vec Side = Strip ? zquest::Vec{ 0, 0, 1 } : zquest::Vec{ 0, 1, 0 }, Up = Strip ? zquest::Vec{ 0, 1, 0 } : zquest::Vec{ 0, 0, 1 };
				const zquest::Vec Along = { -Index * 1.0, 0, 0 };
				const int First = Mesh.point(Along - Side, Up, 0, double(Index) / (Points - 1));
				Mesh.point(Along + Side, Up, 1, double(Index) / (Points - 1));
				if (Index > 0) Mesh.quad(First - 2, First - 1, First + 1, First);
			}
		}
		return Mesh;
	}
}

UZoomiesQuestTrail::UZoomiesQuestTrail()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PostPhysics; // he has moved by then
}

void UZoomiesQuestTrail::BeginPlay()
{
	Super::BeginPlay();
	Tail = QuestLook::Add(GetOwner(), Strips(), TEXT("Tail"), FLinearColor(1.0f, 0.42f, 0.08f), 3.0f);
	Hoop = QuestLook::Add(GetOwner(), zquest::ringShape(1, 0.05, 48, 6), TEXT("Light"), FLinearColor(1.0f, 0.75f, 0.35f), 0.0f);
	for (UProceduralMeshComponent* Mesh : { Tail.Mesh, Hoop.Mesh })
	{
		Mesh->SetUsingAbsoluteLocation(true);
		Mesh->SetUsingAbsoluteRotation(true);
		Mesh->SetUsingAbsoluteScale(true);
		Mesh->SetVisibility(false);
	}
}

void UZoomiesQuestTrail::Follow(const FVector& InAt, const FVector& InVelocity, double InBurning)
{
	At = InAt;
	Velocity = InVelocity;
	Burning = InBurning;
}

void UZoomiesQuestTrail::Burst(const FVector& Way)
{
	HoopAge = 0;
	HoopAt = At;
	if (Hoop.Mesh) Hoop.Mesh->SetWorldLocationAndRotation(At, FRotationMatrix::MakeFromX(Way).ToQuat());
}

void UZoomiesQuestTrail::Rebase(const FTransform& OldToNew)
{
	for (FStep& Step : Steps) Step.At = OldToNew.TransformPositionNoScale(Step.At);
	At = OldToNew.TransformPositionNoScale(At);
	HoopAge = 1e9;
}

void UZoomiesQuestTrail::TickComponent(float Seconds, ELevelTick Kind, FActorComponentTickFunction* Function)
{
	Super::TickComponent(Seconds, Kind, Function);
	if (!Tail.Mesh || !Hoop.Mesh) return;

	HoopAge += Seconds;
	const bool bHoop = HoopAge < HoopSeconds;
	if (Hoop.Mesh->GetVisibleFlag() != bHoop) Hoop.Mesh->SetVisibility(bHoop);
	if (bHoop)
	{
		const double Share = HoopAge / HoopSeconds;
		Hoop.Mesh->SetWorldScale3D(FVector(1 + 13 * FMath::Sqrt(Share)));
		Hoop.Shine(static_cast<float>(9 * FMath::Square(1 - Share)));
	}

	for (FStep& Step : Steps) Step.Age += Seconds;
	Steps.RemoveAll([](const FStep& Step) { return Step.Age > Lasts; });
	const FVector Boots = At - Velocity.GetSafeNormal() * Behind;
	// He was put somewhere else: no fire across the world.
	if (!Steps.IsEmpty() && FVector::Dist(Steps[0].At, Boots) > Velocity.Size() * Seconds * 3 + 2000) Steps.Reset();
	Steps.Insert({ Boots, 0, Burning }, 0);

	bool bAny = false;
	for (const FStep& Step : Steps) bAny |= Step.Burning > 0.02;
	bAny &= Steps.Num() > 2;
	if (bAny != bDrawn)
	{
		bDrawn = bAny;
		Tail.Mesh->SetVisibility(bAny);
	}
	if (!bAny) return;

	const FVector Along = Velocity.GetSafeNormal(UE_SMALL_NUMBER, FVector::ForwardVector);
	const FVector Right = (FVector::UpVector ^ Along).GetSafeNormal(UE_SMALL_NUMBER, FVector::RightVector), Up = Along ^ Right;
	TArray<FVector> Places, Normals;
	TArray<FVector2D> UVs;
	TArray<FLinearColor> Colors;
	int32 From = 0;
	TArray<FVector, TInlineAllocator<Points>> Way;
	TArray<double, TInlineAllocator<Points>> Fire;
	const double Oldest = Steps.Last().Age;
	for (int32 Index = 0; Index < Points; ++Index)
	{
		const double Age = Oldest * Index / (Points - 1);
		while (From + 2 < Steps.Num() && Steps[From + 1].Age < Age) ++From;
		const FStep& A = Steps[From];
		const FStep& B = Steps[From + 1];
		const double Share = FMath::Clamp((Age - A.Age) / FMath::Max(1e-6, B.Age - A.Age), 0.0, 1.0);
		Way.Add(FMath::Lerp(A.At, B.At, Share) - Boots);
		Fire.Add(FMath::Lerp(A.Burning, B.Burning, Share) * FMath::Square(1 - Age / Lasts));
	}
	for (int32 Strip = 0; Strip < 2; ++Strip)
	{
		const FVector Side = Strip ? Up : Right, Facing = Strip ? Right : Up;
		for (int32 Index = 0; Index < Points; ++Index)
		{
			const double Share = double(Index) / (Points - 1), Size = Wide * (0.55 + 1.3 * Share);
			for (const double Hand : { -1.0, 1.0 })
			{
				Places.Add(Way[Index] + Side * (Hand * Size));
				Normals.Add(Facing);
				UVs.Emplace(Hand > 0 ? 1 : 0, Share);
				const float Bright = static_cast<float>(Fire[Index]);
				Colors.Emplace(Bright, Bright, Bright);
			}
		}
	}
	Tail.Mesh->SetWorldLocationAndRotation(Boots, FQuat::Identity);
	Tail.Mesh->UpdateMeshSection_LinearColor(0, Places, Normals, UVs, Colors, TArray<FProcMeshTangent>(), /*bSRGBConversion=*/false);
}
