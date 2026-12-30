#include "ZoomiesChuteComponent.h"

#include "../Core/FlyerChute.h"
#include "Camera/PlayerCameraManager.h"
#include "CollisionQueryParams.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "ProceduralMeshComponent.h"
#include "ZoomiesFlightComponent.h"

namespace
{
	constexpr int32 ChuteCount = 3;

	/** The parachute's own axes, set when it opens, turned with him while it hangs: x right, y up, z back. */
	struct FChuteFrame
	{
		FVector Right = FVector::RightVector;
		FVector Up = FVector::UpVector;
		FVector Back = FVector::BackwardVector;

		FVector Out(const flyermodel::Point& P) const { return Right * P.x + Up * P.y + Back * P.z; }
		flyermodel::Point In(const FVector& V) const
		{
			return {FVector::DotProduct(V, Right), FVector::DotProduct(V, Up), FVector::DotProduct(V, Back)};
		}
	};
}

struct UZoomiesChuteComponent::FImpl
{
	struct FOne
	{
		flyermodel::Canopy Canopy;
		FChuteFrame Frame;
		FVector Root = FVector::ZeroVector;
		double NextLook = 0.0;
		bool bMade = false;
	};
	FOne All[ChuteCount];
	int32 Live = INDEX_NONE;
	double LastOpened = 0.0;
	FVector Seat = FVector::ZeroVector;
};

UZoomiesChuteComponent::UZoomiesChuteComponent() : Impl(MakePimpl<FImpl>())
{
	PrimaryComponentTick.bCanEverTick = true;
}

void UZoomiesChuteComponent::Follow(USkeletalMeshComponent* InFigure, UZoomiesFlightComponent* InFlight)
{
	Figure = InFigure;
	Flight = InFlight;
	AddTickPrerequisiteComponent(Figure);
	UMaterialInterface* Cloth = LoadObject<UMaterialInterface>(
		nullptr, TEXT("/ZoomiesFlyer/Flyer/Materials/M_Flyer_Chute.M_Flyer_Chute"), nullptr, LOAD_NoWarn | LOAD_Quiet);
	for (int32 Index = 0; Index < ChuteCount; Index++)
	{
		UProceduralMeshComponent* Mesh = NewObject<UProceduralMeshComponent>(GetOwner());
		Mesh->SetupAttachment(this);
		Mesh->SetUsingAbsoluteLocation(true);
		Mesh->SetUsingAbsoluteRotation(true);
		Mesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		// Not SetVisibility: the pawn sets that for everything below Body.
		Mesh->SetHiddenInGame(true);
		GetOwner()->AddInstanceComponent(Mesh);
		Mesh->RegisterComponent();
		Meshes.Add(Mesh);
		Dyes.Add(Cloth ? UMaterialInstanceDynamic::Create(Cloth, this) : nullptr);
	}
}

void UZoomiesChuteComponent::Hide()
{
	for (int32 Index = 0; Index < ChuteCount; Index++)
	{
		Impl->All[Index].Canopy.hide();
		if (Meshes.IsValidIndex(Index)) Meshes[Index]->SetHiddenInGame(true);
	}
	Impl->Live = INDEX_NONE;
}

FVector UZoomiesChuteComponent::EyeLocation() const
{
	const APlayerCameraManager* Camera = UGameplayStatics::GetPlayerCameraManager(this, 0);
	return Camera ? Camera->GetCameraLocation() : GetComponentLocation();
}

void UZoomiesChuteComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!Figure || !Flight || DeltaTime <= 0.0f) return;

	FVector Location, Velocity;
	Flight->GetTravelForecast(Location, Velocity);
	// A new drop, or the world's origin moved: whatever he left behind is somewhere else now.
	const FVector Seat = GetOwner()->GetActorLocation();
	const bool bJumped = FVector::Dist(Seat, Impl->Seat) > 2.0 * Velocity.Size() * DeltaTime + 2000.0;
	Impl->Seat = Seat;
	if (bJumped || !IsVisible()) Hide();
	if (!IsVisible()) return;

	const FZoomiesFlightState& State = Flight->GetState();
	const bool bUnder = State.Move == EZoomiesMove::Parachute;
	if (Impl->Live != INDEX_NONE && (!bUnder || State.Canopy < Impl->LastOpened - 0.1))
	{
		FImpl::FOne& One = Impl->All[Impl->Live];
		One.Canopy.letGo(One.Frame.In(Velocity * 0.01), State.Move == EZoomiesMove::Ground);
		One.NextLook = 0.0;
		Impl->Live = INDEX_NONE;
	}
	Impl->LastOpened = State.Canopy;
	if (bUnder && Impl->Live == INDEX_NONE)
	{
		// The one that was let go longest ago gives up its place.
		int32 Best = 0;
		for (int32 Index = 0; Index < ChuteCount; Index++)
		{
			const flyermodel::Canopy& One = Impl->All[Index].Canopy;
			const flyermodel::Canopy& Other = Impl->All[Best].Canopy;
			if (Other.shown() && (!One.shown() || One.age() > Other.age())) Best = Index;
		}
		Impl->All[Best].Canopy.open(FMath::FRand());
		Impl->Live = Best;
	}

	for (int32 Index = 0; Index < ChuteCount; Index++)
	{
		FImpl::FOne& One = Impl->All[Index];
		if (!One.Canopy.shown()) continue;
		if (Index == Impl->Live)
		{
			const AActor* Owner = GetOwner();
			One.Frame = {Owner->GetActorRightVector(), Owner->GetActorUpVector(), -Owner->GetActorForwardVector()};
			static const FName Ends[4] = {TEXT("upperarm_l"), TEXT("upperarm_r"), TEXT("hand_l"), TEXT("hand_r")};
			FVector Spots[4];
			for (int32 End = 0; End < 4; End++) Spots[End] = Figure->GetSocketLocation(Ends[End]);
			One.Root = (Spots[0] + Spots[1]) * 0.5;
			for (int32 End = 0; End < 4; End++) One.Canopy.ends[End] = One.Frame.In((Spots[End] - One.Root) * 0.01);
			One.Canopy.eye = One.Frame.In((EyeLocation() - One.Root) * 0.01);
			const double Braking = 1.0 - FMath::SmoothStep(3.0, 12.0, State.Clearance);
			One.Canopy.hang(DeltaTime, State.Canopy, FMath::DegreesToRadians(State.TurnRate), Braking, One.Frame.In(Velocity * 0.01));
		}
		else
		{
			One.NextLook -= DeltaTime;
			if (One.NextLook <= 0.0) FindFloor(Index);
			One.Canopy.eye = One.Frame.In((EyeLocation() - One.Root) * 0.01);
			One.Root += One.Frame.Out(One.Canopy.drift(DeltaTime)) * 100.0;
		}
		Draw(Index);
	}
}

/** What lies under one that was let go: a roof, a yard. */
void UZoomiesChuteComponent::FindFloor(int32 Index)
{
	FImpl::FOne& One = Impl->All[Index];
	One.NextLook = 0.7;
	FCollisionQueryParams Query(SCENE_QUERY_STAT(ZoomiesChute), true, GetOwner());
	FHitResult Hit;
	const FVector Up = One.Frame.Up;
	if (GetWorld()->LineTraceSingleByChannel(Hit, One.Root + Up * 100.0, One.Root - Up * 30000.0, ECC_Pawn, Query))
		One.Canopy.floor = FVector::DotProduct(Hit.ImpactPoint - One.Root, Up) * 0.01;
}

void UZoomiesChuteComponent::Draw(int32 Index)
{
	FImpl::FOne& One = Impl->All[Index];
	UProceduralMeshComponent* Mesh = Meshes[Index];
	if (!One.Canopy.shown())
	{
		Mesh->SetHiddenInGame(true);
		return;
	}
	const int32 Count = static_cast<int32>(One.Canopy.points.size());
	// The component turns with the canopy, so that Unreal knows how it moved since the last frame.
	const auto Local = [](const flyermodel::Point& P) { return FVector(-P.z, P.x, P.y); };
	TArray<FVector> Points, Normals;
	Points.Reserve(Count);
	Normals.Reserve(Count);
	for (int32 Spot = 0; Spot < Count; Spot++)
	{
		Points.Add(Local(One.Canopy.points[Spot]) * 100.0);
		Normals.Add(Local(One.Canopy.normals[Spot]));
	}
	Mesh->SetWorldLocationAndRotation(One.Root, FRotationMatrix::MakeFromXZ(-One.Frame.Back, One.Frame.Up).ToQuat());
	if (!One.bMade)
	{
		TArray<FVector2D> Marks;
		for (const auto& Mark : One.Canopy.marks) Marks.Add(FVector2D(Mark[0], Mark[1]));
		TArray<int32> Triangles;
		for (const int Corner : One.Canopy.triangles) Triangles.Add(Corner);
		Mesh->CreateMeshSection_LinearColor(0, Points, Triangles, Normals, Marks, TArray<FLinearColor>(), TArray<FProcMeshTangent>(), false, false);
		if (Dyes[Index]) Mesh->SetMaterial(0, Dyes[Index]);
		One.bMade = true;
	}
	else
	{
		Mesh->UpdateMeshSection_LinearColor(0, Points, Normals, TArray<FVector2D>(), TArray<FLinearColor>(), TArray<FProcMeshTangent>(), false);
	}
	if (Dyes[Index]) Dyes[Index]->SetScalarParameterValue(TEXT("Fray"), static_cast<float>(One.Canopy.fray()));
	Mesh->SetHiddenInGame(false);
}
