#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"

#include "ShowcaseSubsystem.generated.h"

class AShowcaseArea;
struct FShowcaseLayout;
struct FZoomiesClaim;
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
	bool bOwned = false; // claimed: no ordinary house is built there
	double Wanted = 0.0; // when he was last close, or pointed his laser there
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
	/** Its claim: the square, and the heights of our ground wherever no other owned piece lies beside it. */
	FZoomiesClaim Describe(const FShowcasePiece& Piece) const;
	/** Claims exactly these, and gives the others back to the ordinary homes. */
	void Own(const TArray<FShowcasePiece*>& Wanted);
	/** All pieces, the nearest first. */
	TArray<FShowcasePiece*> Sort(const FVector& Now, const FVector& Soon);
	void SetOff(const FZoomiesSpot& To);
	void Show(FShowcasePiece& Piece, bool bShow);
	/** Where he is and where he will be in a few seconds, or where his trip leads. False while there is neither. */
	bool FindPlayer(FVector& Now, FVector& Soon) const;
	/** So many pieces are worth claiming for a trip that begins now. */
	int32 Choose() const;
	void Touch(const FVector& Now);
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
	int32 Learnt = 0;     // so many were left when memory ran short, 0 if it never did
	double Bare = 0.0;    // since when claimed land has no room for its piece
	bool bFlown = false;
};
