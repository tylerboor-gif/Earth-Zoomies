#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "UObject/SoftObjectPath.h"

#include "ZoomiesPortals.generated.h"

class AZoomiesPortal;
class AZoomiesWonder;
class UZoomiesEarth;
class UZoomiesWonderBook;
struct FStreamableHandle;
struct FWonderFacts;

/** The flyer went through a gate. */
struct FZoomiesPassage
{
	/** Into a wonder, or back to the Earth. */
	bool bInto = false;
	/** Where he comes out, and which way he faces there. */
	FVector To = FVector::ZeroVector;
	FVector Heading = FVector::ForwardVector;
	/** Carries his place, speed and attitude across, for UZoomiesFlightComponent::RebaseWorld. */
	FTransform OldToNew = FTransform::Identity;
};
DECLARE_MULTICAST_DELEGATE_OneParam(FZoomiesPassed, const FZoomiesPassage&);

/** Where to begin a visit: in the air before a wonder's sky gate, facing it. */
struct FZoomiesVisit
{
	/** The name of the wonder in code, such as "Babylon". */
	FName Id;
	FText Title;
	double Lon = 0;
	double Lat = 0;
};

/**
 * The gates to the wonders. Works by itself once the game runs: it stands the gates of a wonder where that
 * was on the real Earth when the player comes near, builds the wonder meanwhile, and says when he goes through.
 *
 * A wonder stands far below the Earth's surface in the same world, so nothing has to stop while he goes there.
 * Up is +Z in it. While he is inside, the game must leave the origin alone and hide the Earth.
 */
UCLASS()
class ZOOMIESWONDERS_API UZoomiesPortals : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	static UZoomiesPortals* Get(const UObject* WorldContext);

	/** Told in the frame he goes through. Whoever moves the player listens to this. */
	FZoomiesPassed OnPassed;

	bool IsInside() const { return Inside != INDEX_NONE; }
	/** The gate near him can be flown through. */
	bool IsOpen() const;
	/** The Id of the wonder he is in, or None. */
	FName GetInside() const;
	/** Where a wonder's middle stands while he is inside: X east, Y south, Z up. */
	FTransform GetStage() const;
	/** The middle of the nearer of a wonder's two gates on Earth, also from far away. False if the wonder isn't on this computer. */
	bool GetGate(FName Id, const FVector& Close, FVector& Middle) const;
	/** The middle of the gate back. False while he is on the Earth. */
	bool GetWayOut(FVector& Middle) const;
	/** Metres above a wonder's sea, for a place inside it. */
	double HeightInside(const FVector& World) const;
	/** Back to the Earth without a gate, for a new drop. Tells nobody. */
	void Leave();

	/** The wonders whose files are on this computer. Empty until there are any. */
	TArray<FZoomiesVisit> GetVisits() const;
	/** Where a visit begins, once the origin has been moved near. False if there is no such wonder. */
	bool GetStart(int32 Visit, FVector& Location, FVector& Heading) const;

	/** A line for the player about a gate nearby or the wonder he has just come into. Mostly empty. */
	const FText& GetWords() const { return Words; }

	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void OnWorldBeginPlay(UWorld& World) override;
	virtual void Deinitialize() override;
	virtual void Tick(float Seconds) override;
	virtual TStatId GetStatId() const override;

private:
	void FollowOrigin(const FTransform& OldToNew);
	FTransform Stand(const FWonderFacts& Facts) const;
	void LookAround(const FVector& At);
	void Prepare(int32 Wonder);
	void Forget();
	void OnBook();
	void StandGates(int32 Wonder);
	void FindFoot(const FVector& At);
	void TryGates(const FVector& From, const FVector& To);
	void TryExit(const FVector& From, const FVector& To);
	void Enter(bool bLow, int32 Way, const FVector& At);
	void GoBack(const FVector& At);

	UPROPERTY() TObjectPtr<UZoomiesEarth> Earth;
	UPROPERTY() TObjectPtr<AZoomiesPortal> Gates;
	UPROPERTY() TObjectPtr<AZoomiesPortal> Exit;
	UPROPERTY() TObjectPtr<AZoomiesWonder> Wonder;

	TArray<int32> Here;      // wonders on this computer
	TSharedPtr<FStreamableHandle> Loading;
	int32 Near = INDEX_NONE;     // whose gates stand
	int32 Prepared = INDEX_NONE; // which one is built or being built
	int32 Inside = INDEX_NONE;
	double LowFoot = 0;      // metres above the sea on which the low gate stands
	bool bFootFound = false;
	bool bLowUsed = false;
	int32 WayIn = 1;
	bool bHasLast = false;
	FVector Last = FVector::ZeroVector;
	double NextLook = 0;
	double QuietUntil = 0;
	/** When the wonder that is being made was begun, 0 once it stands. */
	double Began = 0;
	double WordsUntil = 0;
	FText Words;
};
