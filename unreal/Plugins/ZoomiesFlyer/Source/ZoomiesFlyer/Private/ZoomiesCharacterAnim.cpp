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
			Shares = CastChecked<UZoomiesCharacterAnim>(Instance)->Shares;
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
			return true;
		}

	private:
		TArray<UZoomiesCharacterAnim::FShare> Shares;
	};
}

FAnimInstanceProxy* UZoomiesCharacterAnim::CreateAnimInstanceProxy()
{
	return new FZoomiesCharacterProxy(this);
}
