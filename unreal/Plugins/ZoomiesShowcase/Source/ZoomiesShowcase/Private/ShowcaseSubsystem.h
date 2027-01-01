#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"

#include "ShowcaseSubsystem.generated.h"

class AShowcaseArea;
struct FShowcaseLayout;
struct FZoomiesSpot;

/** One prepared square kilometre. Only where it lies is known from the start; the rest is read when it is wanted. */
USTRUCT()
struct FShowcasePiece
{
	GENERATED_BODY()

	FName Id;       // of its claim
	FString Name;   // of its folder: p_<steps east>_<steps north>
	FIntPoint Step = FIntPoint::ZeroValue;
	TSharedPtr<const FShowcaseLayout> Head;
	UPROPERTY()
	TObjectPtr<AShowcaseArea> Area;
	double Away = 0.0; // metres from its edge to the player, as he would be in a few seconds
};

/** Tells the game which pieces of the Earth are prepared, puts up those around the player, and takes down what he left behind. */
UCLASS()
class UShowcaseSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool DoesSupportWorldType(const EWorldType::Type Type) const override { return Type == EWorldType::Game || Type == EWorldType::PIE; }
	virtual void OnWorldBeginPlay(UWorld& World) override;
	virtual void Deinitialize() override;
	virtual void Tick(float Seconds) override;
	virtual TStatId GetStatId() const override;

private:
	/** Its square, and the heights of our ground wherever nobody lies beside it. */
	void Claim(const FShowcasePiece& Piece) const;
	void SetOff(const FZoomiesSpot& To);
	void Show(FShowcasePiece& Piece, bool bShow);
	/** Where he is and where he will be in a few seconds, or where his trip leads. False while there is neither. */
	bool FindPlayer(FVector& Now, FVector& Soon) const;
	/** So many pieces may stand with the memory this computer has left. */
	int32 CountRoom(int32 Standing);
	static double AwayFrom(const FShowcasePiece& Piece, const FTransform& Place, const FVector& Now, const FVector& Soon);

	UPROPERTY()
	TArray<FShowcasePiece> Pieces;
	FName Landing; // the piece that a trip waits for
	FDelegateHandle Trip, Moved;
	double Look = 0.0;
	int32 Fits = 1;
	double Counted = 0.0; // when it may be counted again
};
