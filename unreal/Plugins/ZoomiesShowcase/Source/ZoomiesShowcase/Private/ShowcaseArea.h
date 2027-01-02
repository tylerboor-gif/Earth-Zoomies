#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "RenderCommandFence.h"
#include "ZoomiesBreakable.h"

#include "ShowcaseArea.generated.h"

class UInstancedStaticMeshComponent;
class UStaticMeshComponent;
struct FShowcaseLawn;
struct FShowcaseLayout;
struct FShowcaseShapes;
struct FStreamableHandle;

/** The prepared square kilometre: finished models, put where they belong, and grass around the player. */
UCLASS(NotPlaceable, Transient)
class AShowcaseArea : public AActor, public IZoomiesBreakable
{
	GENERATED_BODY()

public:
	AShowcaseArea();

	/** Begins to load. The models come a few at a time, so that nothing freezes. */
	void Begin(TSharedRef<const FShowcaseLayout> InHead, const FString& InFiles, const FString& InPiece);
	/** Is gone for everyone at once, and takes its models down a few at a time. */
	void Leave();
	void Place();
	/** Close to him everything is solid and grass grows. The rest is only there to be seen, which takes half the memory. */
	void SetClose(bool bNear, const FVector& Around);
	bool IsReady() const { return bReady; }
	bool HasFiles() const { return bReady || FilesAfter > 0.0; }
	float GetProgress() const;

	virtual void Tick(float Seconds) override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

	virtual bool FindTarget(const FHitResult& Hit, FZoomiesTarget& Out) override;
	virtual bool FindTarget(uint64 Key, FZoomiesTarget& Out) override;
	virtual FZoomiesBuildingPtr GetBuilding(uint64 Key) override;
	virtual void SetTargetHidden(uint64 Key, bool bHide) override;

private:
	struct FPatch
	{
		FIntPoint At = FIntPoint(MAX_int32, MAX_int32);
		TWeakObjectPtr<UInstancedStaticMeshComponent> Blades[3]; // lawn, long grass, lawn along an edge
	};
	void LoadModels(TSharedPtr<const FShowcaseLayout> Whole);
	void Forget();
	FString PathOf(const FString& Model, bool bOwn) const;
	FString PathOf(int32 Index) const;
	bool IsBusy(int32 Index) const;
	void Stand(int32 Index);
	void Sink(int32 Group, int32 Copy, bool bDown);
	void ReadLawn();
	void Turn(double Until);
	void Grow();
	void Sow(FPatch& Patch, FIntPoint At);
	void Flatten(const FVector& Where, float Radius);
	void TellGrass(const FVector& Where, bool& bGrass);
	// 0x5a, two bytes for the piece, two for the group, three for the copy. Houses have keys of their own with 0xffff for the group: tools/showcase/assemble.py.
	uint64 KeyOf(int32 Group, int32 Copy) const { return (uint64(0x5a) << 56) | (uint64(Number) << 40) | (uint64(Group + 1) << 24) | uint64(Copy + 1); }
	bool FromKey(uint64 Key, int32& Group, int32& Copy) const;

	TSharedPtr<const FShowcaseLayout> Layout;
	TSharedPtr<const FShowcaseLawn> Lawn; // only while he is close
	TSharedPtr<FShowcaseShapes, ESPMode::ThreadSafe> Shapes;
	TArray<TWeakObjectPtr<UStaticMeshComponent>> Solids, Turning; // all but ground and water; those that still have to become solid, or stop being it
	FString Files, Piece;
	uint16 Number = 0;
	TSharedPtr<FStreamableHandle> Loading;
	TArray<TWeakObjectPtr<UInstancedStaticMeshComponent>> Copies; // one per group; null for a group of single models
	TMap<TObjectKey<UPrimitiveComponent>, int32> HouseOf;
	TMap<uint64, int32> HouseByKey;
	TArray<TWeakObjectPtr<UStaticMeshComponent>> HouseParts;
	TMap<FString, int32> HouseByModel;
	TMap<uint64, FZoomiesBuildingPtr> Known;
	TSet<uint64> Asked;
	TArray<FPatch> Patches;
	TMap<FIntPoint, int32> Sown;
	// Where a landing broke the lawn. Half a minute later, when the ground has closed, the grass comes back from the edge.
	struct FCrater { FVector2D At; float Radius; double Since; int32 Step = 0; };
	TArray<FCrater> Craters;
	TArray<FIntPoint> Again; // patches to sow once more, one in each frame
	float GrassLeft(const FVector2D& Spot, uint32 Luck) const;
	void SowAgain(const FCrater& Crater, bool bNow);
	FIntPoint Centre = FIntPoint(MAX_int32, MAX_int32);
	TArray<int32> Waiting; // groups not put up yet
	float Told = 10.0f;
	double FilesAfter = 0.0; // seconds until Unreal had all files
	double Began = 0.0, TurnedFrom = 0.0, Turned = 0.0, TurnedMany = 0.0, TurnedLongest = 0.0; // when it began to load, when it began to turn solid or back, the work that took, and its longest step
	bool bReady = false, bLeaving = false, bClose = false;
	FRenderCommandFence Drawn;
	int32 Slimmed = 0; // so many of Kept have let go of their second copy
	int64 KeptCorners = 0, KeptTriangles = 0; // bytes that stay after that
	UPROPERTY()
	TArray<TObjectPtr<UObject>> Kept;
};
