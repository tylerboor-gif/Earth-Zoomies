#pragma once

#include "Core/PlaceFile.h"
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ZoomiesBreakable.h"

#include "ZoomiesTile.generated.h"

class UStaticMeshComponent;

/** One street tile, about two kilometres wide. Eight by eight blocks, each drawn bare from afar, with flat windows closer, and in full nearby. */
UCLASS(NotBlueprintable, Transient)
class AZoomiesTile : public AActor, public IZoomiesBreakable
{
	GENERATED_BODY()

public:
	enum class ELevel : uint8 { Bare, Middle, Full };

	AZoomiesTile();

	/** Game thread. The place was read on another. */
	void Open(TSharedRef<ZoomiesPlace::FPlace> InPlace);
	/** More of the same tile: blocks with windows, or buildings in full. */
	void Add(TSharedRef<ZoomiesPlace::FPlace> More);
	/** A block that was asked for but never came may be asked for again. */
	void AskAgain();

	/** Player: world position. Returns what is missing, the nearest first. */
	void Look(const FVector& Player, TArray<int32>& MiddleBlocks, TArray<FString>& FullKeys);
	/** Works off waiting meshes until the time is up. */
	void Work(double Until);
	/** Puts the tile where it belongs, after the origin moved. */
	void Place();

	// IZoomiesBreakable
	virtual bool FindTarget(const FHitResult& Hit, FZoomiesTarget& Out) override;
	virtual bool FindTarget(uint64 Key, FZoomiesTarget& Out) override;
	virtual FZoomiesBuildingPtr GetBuilding(uint64 Key) override;
	virtual void SetTargetHidden(uint64 Key, bool bHidden) override;

protected:
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

private:
	struct FNear
	{
		TSharedPtr<ZoomiesPlace::FPlace> Place;
		int32 Mesh = INDEX_NONE;
		TWeakObjectPtr<UStaticMeshComponent> Component;
		FZoomiesBuildingPtr Skin;
	};

	struct FBlock
	{
		TArray<int32> Buildings;
		FVector2D Middle = FVector2D::ZeroVector;
		TWeakObjectPtr<UStaticMeshComponent> Bare, Windows;
		ELevel Wanted = ELevel::Bare;
		bool bAskedMiddle = false, bAskedFull = false;
		// Something here was broken, so the block stays as single buildings.
		bool bPinned = false;
	};

	struct FPrepared;

	UStaticMeshComponent* Show(const TSharedRef<FPrepared>& Ready);
	void PrepareLater(TSharedRef<ZoomiesPlace::FPlace> From, const ZoomiesPlace::FMeshView& Mesh, int32 Block, int32 Building, ELevel Level, bool bSolid);
	void Choose(FBlock& Block);
	void Report();
	uint64 KeyOf(int32 Building) const { return Place_->Buildings[Building].Key; }
	FTransform BuildingToWorld(int32 Building) const;

	TSharedPtr<ZoomiesPlace::FPlace> Place_;
	TArray<FBlock> Blocks;
	TMap<uint64, int32> ByKey;
	TMap<int32, FNear> Near;
	TSet<int32> Hidden;
	TMap<TWeakObjectPtr<const UPrimitiveComponent>, int32> ByComponent;
	TQueue<TSharedPtr<FPrepared>, EQueueMode::Mpsc> Waiting;
};
