#include "ZoomiesPantsComponent.h"

#include "../Core/FlyerPants.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkinnedAsset.h"
#include "GameFramework/Actor.h"
#include "ReferenceSkeleton.h"

namespace
{
	// The cloth is worked out in the browser game's axes: up is Y, and Unreal's Y is Z.
	flyermodel::Point ToCloth(const FVector& V) { return {V.X, V.Z, V.Y}; }
	FVector FromCloth(const flyermodel::Point& P) { return FVector(P.x, P.z, P.y); }
	FQuat Facing(const flyermodel::Swatch& Swatch) { return FRotationMatrix::MakeFromZX(FromCloth(Swatch.out), FromCloth(Swatch.down)).ToQuat(); }

	TArray<FTransform> WholePose(const FReferenceSkeleton& Skeleton)
	{
		const TArray<FTransform>& Local = Skeleton.GetRefBonePose();
		TArray<FTransform> Whole;
		for (int32 Bone = 0; Bone < Local.Num(); Bone++)
		{
			const int32 Parent = Skeleton.GetParentIndex(Bone);
			Whole.Add(Parent == INDEX_NONE ? Local[Bone] : Local[Bone] * Whole[Parent]);
		}
		return Whole;
	}
}

struct UZoomiesPantsComponent::FImpl
{
	struct FKnot
	{
		int32 Bone, Leg, Row, Column;
		/** At rest, in the mesh's own space. */
		FTransform Rest;
		/** From how the cloth faces at rest to how the bone is turned. */
		FQuat Turn;
	};

	flyermodel::Pants Cloth;
	TArray<FKnot> Knots;
	FTransform Root;
	/** Undoes the rest pose of each of the body's bones. */
	FQuat Unturn[flyermodel::CageBones];
	FName Carriers[flyermodel::CageBones];
	FVector Seat = FVector::ZeroVector;
	FVector LastUp = FVector::UpVector;
};

UZoomiesPantsComponent::UZoomiesPantsComponent() : Impl(MakePimpl<FImpl>())
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
}

bool UZoomiesPantsComponent::Follow(USkeletalMeshComponent* InFigure)
{
	const USkinnedAsset* Mesh = GetSkinnedAsset();
	const USkinnedAsset* Wearer = InFigure ? InFigure->GetSkinnedAsset() : nullptr;
	if (!Mesh || !Wearer) return false;

	const FReferenceSkeleton& Skeleton = Wearer->GetRefSkeleton();
	const TArray<FTransform> Standing = WholePose(Skeleton);
	for (int32 Index = 0; Index < flyermodel::CageBones; Index++)
	{
		Impl->Carriers[Index] = FName(ANSI_TO_TCHAR(flyermodel::CageBoneNames[Index]));
		const int32 Bone = Skeleton.FindBoneIndex(Impl->Carriers[Index]);
		if (Bone == INDEX_NONE) return false;
		Impl->Unturn[Index] = Standing[Bone].GetRotation().Inverse();
	}

	const FReferenceSkeleton& Net = Mesh->GetRefSkeleton();
	const TArray<FTransform> Laid = WholePose(Net);
	if (Laid.IsEmpty()) return false;
	Impl->Root = Laid[0];
	Impl->Knots.Reset();
	for (int32 Leg = 0; Leg < 2; Leg++)
		for (const int32 Row : flyermodel::CageBoneRows)
			for (int32 Column = 0; Column <= flyermodel::CageColumns; Column += flyermodel::CageBoneEvery)
			{
				const int32 Bone = Net.FindBoneIndex(FName(*FString::Printf(TEXT("cloth_%d_%02d_%02d"), Leg, Row, Column)));
				if (Bone == INDEX_NONE) continue;  // the seams have one bone for both sides
				const FQuat Rest = Facing(flyermodel::Pants::resting(Leg, Row, Column));
				Impl->Knots.Add({Bone, Leg, Row, Column, Laid[Bone], Rest.Inverse() * Laid[Bone].GetRotation()});
			}
	// The root is the only bone that is no point of the cloth.
	if (Impl->Knots.Num() != Laid.Num() - 1) return false;
	Impl->Cloth.forget();
	Figure = InFigure;
	AddTickPrerequisiteComponent(Figure);
	return true;
}

void UZoomiesPantsComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!Figure || BoneSpaceTransforms.Num() <= Impl->Knots.Num()) return;
	if (!IsVisible())
	{
		Impl->Cloth.forget();
		return;
	}

	// Worked out around him, not in the world, so that his speed only comes in as wind.
	const FVector Seat = GetComponentLocation();
	if (FVector::Dist(Seat, Impl->Seat) > 2.0 * Velocity.Size() * DeltaTime + 500.0 || FVector::DotProduct(Up, Impl->LastUp) < 0.99) Impl->Cloth.forget();
	Impl->Seat = Seat;
	Impl->LastUp = Up;

	flyermodel::Pants::Body Body;
	for (int32 Index = 0; Index < flyermodel::CageBones; Index++)
	{
		const FTransform Bone = Figure->GetSocketTransform(Impl->Carriers[Index], RTS_World);
		const FQuat Turn = Bone.GetRotation() * Impl->Unturn[Index];
		Body[Index].at = ToCloth((Bone.GetLocation() - Seat) * 0.01);
		Body[Index].axis[0] = ToCloth(Turn.GetAxisX());
		Body[Index].axis[1] = ToCloth(Turn.GetAxisZ());
		Body[Index].axis[2] = ToCloth(Turn.GetAxisY());
	}
	// Clearance counts from the soles of the upright pawn. This component tips over with him, so the ground is not
	// simply that far below it.
	const double Soles = FVector::DotProduct(GetOwner()->GetActorLocation() - Up * 92.0 - Seat, Up) * 0.01;
	Impl->Cloth.update(DeltaTime, Body, ToCloth(Velocity * -0.01), ToCloth(Up), Soles - Clearance, Wet);

	const FTransform Whole = GetComponentTransform();
	const FTransform Root = Impl->Root * Whole;
	for (const FImpl::FKnot& Knot : Impl->Knots)
	{
		const flyermodel::Swatch Swatch = Impl->Cloth.swatch(Knot.Leg, Knot.Row, Knot.Column);
		FTransform Placed = Knot.Rest * Whole;
		Placed.SetLocation(FromCloth(Swatch.at) * 100.0 + Seat);
		Placed.SetRotation((Facing(Swatch) * Knot.Turn).GetNormalized());
		BoneSpaceTransforms[Knot.Bone] = Placed.GetRelativeTransform(Root);
	}
	RefreshBoneTransforms(nullptr);
}
