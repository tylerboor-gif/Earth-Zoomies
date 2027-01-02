#pragma once

#include "Animation/AnimInstance.h"
#include "CoreMinimal.h"

#include "ZoomiesCharacterAnim.generated.h"

class UAnimSequence;

/** Mixes the recorded moves in the shares it is given. There is no animation blueprint. */
UCLASS(Transient, NotBlueprintable)
class UZoomiesCharacterAnim : public UAnimInstance
{
	GENERATED_BODY()

public:
	struct FShare
	{
		const UAnimSequence* Sequence = nullptr;
		double Time = 0.0;
		float Weight = 0.0f;
	};

	/** Keeps the moves loaded. Shares may only name these. */
	UPROPERTY(Transient) TArray<TObjectPtr<UAnimSequence>> Sequences;
	/** What to show next. The weights add up to one. */
	TArray<FShare> Shares;

	/** Where he looks: his head leads and his shoulders follow a little. All in the mesh's own space. */
	struct FLook
	{
		FVector Front = FVector::ForwardVector; // the way his body faces
		FVector Target = FVector::ForwardVector;
		double FromHead = 0.0; // how much of the way from where the move points his head, 0 to 1
		double FromBody = 0.0; // the same, added to what the move does
	};
	FLook Look;

protected:
	virtual FAnimInstanceProxy* CreateAnimInstanceProxy() override;
};
