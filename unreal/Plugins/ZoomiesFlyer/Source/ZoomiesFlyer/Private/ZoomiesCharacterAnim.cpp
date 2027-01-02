#include "ZoomiesCharacterAnim.h"

#include "Animation/AnimInstanceProxy.h"
#include "Animation/AnimNodeBase.h"
#include "Animation/AnimSequence.h"

namespace
{
	/** Runs on a worker thread, so it works from its own copy of the shares. */
	struct FZoomiesCharacterProxy : public FAnimInstanceProxy
	{
		explicit FZoomiesCharacterProxy(UAnimInstance* Instance) : FAnimInstanceProxy(Instance) {}

		virtual void PreUpdate(UAnimInstance* Instance, float DeltaSeconds) override
		{
			FAnimInstanceProxy::PreUpdate(Instance, DeltaSeconds);
			const UZoomiesCharacterAnim* Mine = CastChecked<UZoomiesCharacterAnim>(Instance);
			Shares = Mine->Shares;
			Look = Mine->Look;
		}

		virtual bool Evaluate(FPoseContext& Output) override
		{
			Output.ResetToRefPose();
			float Sum = 0.0f;
			for (const UZoomiesCharacterAnim::FShare& Share : Shares)
			{
				if (!Share.Sequence || Share.Weight <= 0.0f) continue;
				FPoseContext One(Output, false);
				One.ResetToRefPose();
				FAnimationPoseData Data(One);
				Share.Sequence->GetAnimationPose(Data, FAnimExtractContext(Share.Time, false, FDeltaTimeRecord(), false));
				Sum += Share.Weight;
				const float Alpha = Share.Weight / Sum;
				for (const FCompactPoseBoneIndex Bone : Output.Pose.ForEachBoneIndex())
				{
					FTransform Mixed;
					Mixed.Blend(Output.Pose[Bone], One.Pose[Bone], Alpha);
					Output.Pose[Bone] = Mixed;
				}
			}
			// He is moved by the flight, never by his own moves.
			const FCompactPoseBoneIndex Root(0);
			Output.Pose[Root] = Output.Pose.GetRefPose(Root);
			TurnHead(Output.Pose);
			return true;
		}

	private:
		TArray<UZoomiesCharacterAnim::FShare> Shares;
		UZoomiesCharacterAnim::FLook Look;

		static FQuat TurnIn(const FCompactPose& Pose, FCompactPoseBoneIndex Bone, bool bAtRest)
		{
			FQuat Turn = FQuat::Identity;
			for (; Bone != INDEX_NONE; Bone = Pose.GetParentBoneIndex(Bone)) Turn = (bAtRest ? Pose.GetRefPose(Bone) : Pose[Bone]).GetRotation() * Turn;
			return Turn.GetNormalized();
		}

		void TurnHead(FCompactPose& Pose) const
		{
			if (Look.FromHead + Look.FromBody < 0.01) return;
			const FBoneContainer& Bones = Pose.GetBoneContainer();
			const auto Find = [&Bones](const TCHAR* Name)
			{
				const int32 Index = Bones.GetReferenceSkeleton().FindBoneIndex(Name);
				return Index == INDEX_NONE ? FCompactPoseBoneIndex(INDEX_NONE) : Bones.MakeCompactPoseIndex(FMeshPoseBoneIndex(Index));
			};
			constexpr int32 Count = 3;
			const FCompactPoseBoneIndex Chain[Count] = {Find(TEXT("spine_03")), Find(TEXT("neck_01")), Find(TEXT("head"))};
			constexpr double Share[Count] = {0.16, 0.38, 0.46};
			for (const FCompactPoseBoneIndex Bone : Chain) if (Bone == INDEX_NONE) return;

			const FVector Face = TurnIn(Pose, Chain[2], false).RotateVector(TurnIn(Pose, Chain[2], true).UnrotateVector(Look.Front));
			// As far as a neck goes, and nothing for what is behind him.
			const auto Way = [this](const FVector& From, double Most)
			{
				const FVector Turn = FQuat::FindBetweenNormals(From, Look.Target).ToRotationVector();
				const double Far = Turn.Size();
				return Turn * (FMath::Min(1.0, Most / FMath::Max(Far, 1e-6)) * (1.0 - FMath::SmoothStep(1.7, 2.6, Far)));
			};
			const FVector Turn = Way(Face, 0.6) * Look.FromHead + Way(Look.Front, 0.8) * Look.FromBody;
			FQuat Above[Count];
			for (int32 Index = 0; Index < Count; Index++) Above[Index] = TurnIn(Pose, Pose.GetParentBoneIndex(Chain[Index]), false);
			for (int32 Index = 0; Index < Count; Index++)
			{
				FTransform& Bone = Pose[Chain[Index]];
				const FQuat Own = FQuat::MakeFromRotationVector(Above[Index].UnrotateVector(Turn * Share[Index]));
				Bone.SetRotation((Own * Bone.GetRotation()).GetNormalized());
			}
		}
	};
}

FAnimInstanceProxy* UZoomiesCharacterAnim::CreateAnimInstanceProxy()
{
	return new FZoomiesCharacterProxy(this);
}
