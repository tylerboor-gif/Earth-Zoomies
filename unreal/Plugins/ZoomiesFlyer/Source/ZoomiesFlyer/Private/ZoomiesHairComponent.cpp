#include "ZoomiesHairComponent.h"

#include "../Core/FlyerHair.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkinnedAsset.h"
#include "ReferenceSkeleton.h"

namespace
{
	using FHairPoint = flyermodel::Point;  // plain Point is taken by macOS
	/** The browser game's sizes, on which these are based, are for a taller figure. */
	constexpr double FigureScale = 0.937;
	constexpr int32 ChainBones = flyermodel::Hair::Joints - 1;
	/** Of the locks that blow past his eyes, times life: at the root, and lost with each bone. */
	constexpr double LooseThickness = 0.15, LooseTaper = 0.035;

	FHairPoint ToPoint(const FVector& Cm) { return {Cm.X * 0.01, Cm.Y * 0.01, Cm.Z * 0.01}; }
	FVector ToVector(const FHairPoint& M) { return FVector(M.x, M.y, M.z) * 100.0; }

	/** What the hair slides over: from bone, to bone, and the radius in metres at each. */
	struct FHairLimb { const TCHAR* From; const TCHAR* To; double Thick0; double Thick1; };
	constexpr FHairLimb HairLimbs[] = {
		{TEXT("neck_01"), TEXT("head"), .064, .062}, {TEXT("pelvis"), TEXT("spine_03"), .150, .150}, {TEXT("spine_03"), TEXT("neck_01"), .152, .098},
		{TEXT("clavicle_l"), TEXT("upperarm_l"), .080, .092}, {TEXT("clavicle_r"), TEXT("upperarm_r"), .080, .092},
		{TEXT("upperarm_l"), TEXT("lowerarm_l"), .078, .062}, {TEXT("upperarm_r"), TEXT("lowerarm_r"), .078, .062}};
}

struct UZoomiesHairComponent::FImpl
{
	struct FChain
	{
		int32 Bones[ChainBones];
		/** At rest, seen from the head bone, in cm. */
		FTransform Rest[ChainBones];
		FVector Joints[ChainBones + 1];
	};

	flyermodel::Hair Hair;
	std::vector<flyermodel::Hair::Chain> Held;
	TArray<FChain> Chains;
	int32 Head = INDEX_NONE;
	FTransform HeadAtRest, HeadParent;
	FVector Seat = FVector::ZeroVector;
	FVector LastUp = FVector::UpVector;
	double Clock = 0.0;
	/** The chains nearest his face, on his left and right in turn: the ones that blow past his eyes. */
	int32 Front[flyermodel::LooseLocks];
};

UZoomiesHairComponent::UZoomiesHairComponent() : Impl(MakePimpl<FImpl>())
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
}

bool UZoomiesHairComponent::Follow(USkeletalMeshComponent* InFigure)
{
	const USkinnedAsset* Mesh = GetSkinnedAsset();
	if (!Mesh || !InFigure) return false;
	const FReferenceSkeleton& Skeleton = Mesh->GetRefSkeleton();
	const TArray<FTransform>& Local = Skeleton.GetRefBonePose();
	TArray<FTransform> Whole;
	for (int32 Bone = 0; Bone < Local.Num(); Bone++)
	{
		const int32 Parent = Skeleton.GetParentIndex(Bone);
		Whole.Add(Parent == INDEX_NONE ? Local[Bone] : Local[Bone] * Whole[Parent]);
	}
	Impl->Head = Skeleton.FindBoneIndex(TEXT("head"));
	if (Impl->Head <= 0) return false;
	Impl->HeadAtRest = Whole[Impl->Head];
	Impl->HeadParent = Whole[Skeleton.GetParentIndex(Impl->Head)];
	Impl->Chains.Reset();
	for (int32 Number = 0;; Number++)
	{
		FImpl::FChain Chain;
		int32 Found = 0;
		for (; Found < ChainBones; Found++)
		{
			const int32 Bone = Skeleton.FindBoneIndex(FName(*FString::Printf(TEXT("hair_%02d_%d"), Number, Found)));
			if (Bone == INDEX_NONE) break;
			Chain.Bones[Found] = Bone;
			Chain.Rest[Found] = Whole[Bone].GetRelativeTransform(Impl->HeadAtRest);
			Chain.Joints[Found] = Chain.Rest[Found].GetLocation();
		}
		if (Found < ChainBones) break;
		Chain.Joints[ChainBones] = 2.0 * Chain.Joints[ChainBones - 1] - Chain.Joints[ChainBones - 2];
		Impl->Chains.Add(Chain);
	}
	if (Impl->Chains.IsEmpty()) return false;
	for (int32& Front : Impl->Front) Front = INDEX_NONE;
	for (int32 Number = 0; Number < flyermodel::LooseLocks; Number++)
	{
		const bool bRight = Number % 2 != 0;
		double Best = -1e9;
		for (int32 Index = 0; Index < Impl->Chains.Num(); Index++)
		{
			const FVector Seat = Whole[Impl->Chains[Index].Bones[0]].GetLocation();  // X to the side, Y ahead
			if ((bRight ? -Seat.X : Seat.X) < 1.0 || Seat.Y < Best || MakeArrayView(Impl->Front, Number).Contains(Index)) continue;
			Best = Seat.Y;
			Impl->Front[Number] = Index;
		}
	}
	Impl->Held.assign(Impl->Chains.Num(), {});
	Impl->Hair.forget();
	Figure = InFigure;
	AddTickPrerequisiteComponent(Figure);
	return true;
}

void UZoomiesHairComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!Figure || BoneSpaceTransforms.Num() <= Impl->Head) return;
	if (!IsVisible())
	{
		Impl->Hair.forget();
		return;
	}

	if (bLoose)
	{
		Impl->Hair.forget();
		BlowLocks(DeltaTime);
		return;
	}

	// The hair is worked out around him, not in the world, so that his speed only comes in as wind.
	const FVector Seat = GetComponentLocation();
	const double Expected = Velocity.Size() * DeltaTime;
	if (FVector::Dist(Seat, Impl->Seat) > 2.0 * Expected + 500.0 || FVector::DotProduct(Up, Impl->LastUp) < 0.99) Impl->Hair.forget();
	Impl->Seat = Seat;
	Impl->LastUp = Up;

	const auto At = [&Seat](const FTransform& Transform) { return ToPoint(Transform.GetLocation() - Seat); };
	const FTransform Head = Figure->GetSocketTransform(TEXT("head"), RTS_World);
	for (int32 Index = 0; Index < Impl->Chains.Num(); Index++)
		for (int32 Joint = 0; Joint <= ChainBones; Joint++)
			Impl->Held[Index][Joint] = ToPoint(Head.TransformPosition(Impl->Chains[Index].Joints[Joint]) - Seat);

	// The skull, measured in the mesh's own axes at rest: X to the side, Y ahead, Z up.
	flyermodel::Skull Skull;
	const FQuat Turn = Head.GetRotation() * Impl->HeadAtRest.GetRotation().Inverse();
	Skull.center = ToPoint(Head.GetLocation() + Turn.RotateVector(FVector(0.0, 0.56, 6.56)) - Seat);
	const FVector Axes[3] = {Turn.GetAxisX(), Turn.GetAxisY(), Turn.GetAxisZ()};
	constexpr double Radius[3] = {.072, .098, .083};
	for (int32 Axis = 0; Axis < 3; Axis++)
	{
		Skull.axis[Axis] = {Axes[Axis].X, Axes[Axis].Y, Axes[Axis].Z};
		Skull.radius[Axis] = Radius[Axis];
	}
	std::vector<flyermodel::Limb> Limbs;
	for (const FHairLimb& Limb : HairLimbs)
		Limbs.push_back({At(Figure->GetSocketTransform(Limb.From, RTS_World)), At(Figure->GetSocketTransform(Limb.To, RTS_World)), Limb.Thick0 * FigureScale, Limb.Thick1 * FigureScale});

	Impl->Hair.update(DeltaTime, Impl->Held, ToPoint(-Velocity), {Up.X, Up.Y, Up.Z}, bAfoot, Skull, MoveTemp(Limbs), Wet);

	// Bones between the hips and the head carry no hair, so they stay at rest and the head alone makes up for it.
	const FTransform& Whole = GetComponentTransform();
	BoneSpaceTransforms[Impl->Head] = Head.GetRelativeTransform(Whole).GetRelativeTransform(Impl->HeadParent);
	for (int32 Index = 0; Index < Impl->Chains.Num(); Index++)
	{
		const FImpl::FChain& Chain = Impl->Chains[Index];
		const flyermodel::Hair::Chain& Now = Impl->Hair.chains()[Index];
		const flyermodel::Hair::Chain& Stiff = Impl->Held[Index];
		FTransform Parent = Head;
		for (int32 Bone = 0; Bone < ChainBones; Bone++)
		{
			// The shortest turn from where the stiff bone would point to where the hair goes.
			const FQuat Bend = FQuat::FindBetweenVectors(ToVector(Stiff[Bone + 1] - Stiff[Bone]), ToVector(Now[Bone + 1] - Now[Bone]));
			FTransform Placed = Chain.Rest[Bone] * Head;
			Placed.SetRotation((Bend * Placed.GetRotation()).GetNormalized());
			Placed.SetLocation(ToVector(Now[Bone]) + Seat);
			BoneSpaceTransforms[Chain.Bones[Bone]] = Placed.GetRelativeTransform(Parent);
			Parent = Placed;
		}
	}
	RefreshBoneTransforms(nullptr);
}

void UZoomiesHairComponent::BlowLocks(double DeltaTime)
{
	Impl->Clock += DeltaTime;
	// Everything but a few locks shrinks to a point behind the camera. In the mesh's own space, in cm.
	const FVector Eyes(0.0, 10.0, 162.0);
	const FTransform Away(FQuat::Identity, Eyes - FVector(0.0, 25.0, 0.0), FVector(0.001));
	BoneSpaceTransforms[Impl->Head] = Away.GetRelativeTransform(Impl->HeadParent);
	for (int32 Index = 0; Index < Impl->Chains.Num(); Index++)
	{
		const FImpl::FChain& Chain = Impl->Chains[Index];
		const int32 Number = MakeArrayView(Impl->Front).Find(Index);
		if (Number == INDEX_NONE)
		{
			BoneSpaceTransforms[Chain.Bones[0]] = FTransform::Identity;
			continue;
		}
		const auto Lock = flyermodel::looseLock(Impl->Clock, Number);
		FTransform Parent = Away;
		for (int32 Bone = 0; Bone < ChainBones; Bone++)
		{
			const FTransform AtRest = Chain.Rest[Bone] * Impl->HeadAtRest;
			const FVector Was = Impl->HeadAtRest.TransformPosition(Chain.Joints[Bone + 1]) - Impl->HeadAtRest.TransformPosition(Chain.Joints[Bone]);
			const FQuat Bend = FQuat::FindBetweenVectors(Was, ToVector(Lock[Bone + 1] - Lock[Bone]));
			// Strands, not whole locks: so near to the eye a lock is as wide as an arm.
			const FTransform Placed((Bend * AtRest.GetRotation()).GetNormalized(), Eyes + ToVector(Lock[Bone]), FVector(LooseThickness - LooseTaper * Bone));
			BoneSpaceTransforms[Chain.Bones[Bone]] = Placed.GetRelativeTransform(Parent);
			Parent = Placed;
		}
	}
	RefreshBoneTransforms(nullptr);
}
