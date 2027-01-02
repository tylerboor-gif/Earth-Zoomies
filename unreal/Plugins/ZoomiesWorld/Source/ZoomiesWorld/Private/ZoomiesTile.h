#pragma once

#include "Core/PlaceFile.h"
#include "Containers/Queue.h"
#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "ZoomiesBreakable.h"
#include "ZoomiesLawn.h"

#include "ZoomiesTile.generated.h"

struct FZoomiesGroundFacts;
class UHierarchicalInstancedStaticMeshComponent;
class UInstancedStaticMeshComponent;
class UStaticMesh;
class UStaticMeshComponent;
class UMaterialInstanceDynamic;
class UTexture2D;
class UZoomiesBreakEvents;

/** What stands in many copies, by kind. Each list is empty until all of its kinds are built. */
struct FZoomiesKinds
{
	TArray<UStaticMesh*> Trees, Grass, Props, Cars;
	/** Metres up to which each kind of prop is drawn. */
	TArray<float> PropReach;
};

/** One street tile, about two kilometres wide. Eight by eight blocks, each drawn bare from afar, with flat windows closer, and in full nearby. */
UCLASS(NotBlueprintable, Transient)
class AZoomiesTile : public AActor, public IZoomiesBreakable
{
	GENERATED_BODY()

public:
	enum class ELevel : uint8 { Bare, Middle, Full };

	AZoomiesTile();

	/** Game thread. The place was read on another. */
	/** bQuietly: an older version of it still stands, and the laser hits that one. */
	void Open(TSharedRef<ZoomiesPlace::FPlace> InPlace, bool bQuietly = false);
	/** Shows as much as the older version: with its trees, its cars and a photograph as sharp. */
	bool CanReplace(const AZoomiesTile& Old, const FVector& Player) const;
	/** Shows itself in place of the older version, which is out of sight then and may be taken down. */
	void Replace(AZoomiesTile* Old);
	/** More of the same tile: blocks with windows, or buildings in full. */
	void Add(TSharedRef<ZoomiesPlace::FPlace> More);
	/** The same tile after a laser scan, with only the blocks that have truer roofs now. The old ones stay until the new are ready. */
	void Improve(TSharedRef<ZoomiesPlace::FPlace> Better);
	/** Its aerial photograph: blue, green, red, alpha. Nothing if there is none. */
	void Wear(std::shared_ptr<const std::vector<uint8_t>> Pixels, int32 Size);
	/** On which sides no tile of ours stands: west, east, north, south. */
	void SetOpen(const TStaticArray<bool, 4>& Sides);
	/** Its trees, again after a laser scan. The old ones stay until all of the new stand. */
	void Plant(TSharedRef<ZoomiesPlace::FPlace> Trees);
	/** No tree stands where he comes down. Spot: from the middle of the tile east and south, as shares of its width and height. */
	void KeepClear(const FVector2D& Spot);
	/** The zoom level of the photograph it should ask for now, or 0. */
	int32 WantsPhoto(const FVector& Player, bool bStanding = false);
	/** The one it asked for did not come. */
	void MissPhoto();
	/** Everything it opened with is drawn and solid, and it wears its photograph unless that takes too long. */
	bool Stands(const FVector& Player) const;
	/** For the log: what it waited for, in seconds since its file came. */
	FString Times() const;
	/** 0 to 1: how much of what it opened with is there. */
	float HowFar() const { return All ? 1.f - static_cast<float>(Left) / static_cast<float>(All) : 0.f; }
	/** A block that was asked for but never came may be asked for again. */
	void AskAgain();

	/** Player: world position. Returns what is missing, the nearest first. */
	void Look(const FVector& Player, TArray<int32>& MiddleBlocks, TArray<FString>& FullKeys);
	/** Works off waiting meshes until the time is up. */
	void Work(double Until, const FZoomiesKinds& Kinds);
	/** Where grass grows, one bit a dot. */
	void Sow(std::shared_ptr<const std::vector<uint8_t>> Map) { Lawn.Sow(Map); }
	/** Lets grass grow around the player. Each frame. */
	void Grow(const FVector& Player, const FZoomiesKinds& Kinds);
	void Flatten(const FVector& Where, float Radius) { Lawn.Flatten(GetActorTransform().InverseTransformPosition(Where), Radius); }
	/** He has left it: what the threads still have to make for it is not made. */
	void GiveUp() { *Gone = true; }
	/** World position. Until the map of grass is here, all bare land counts: whatever has no street, walk or building on it. */
	bool IsGrass(const FVector& Where) const;
	/** Whether its own ground or a street of it lies there, and what is known about that. See UZoomiesPlaces::FindGround. */
	bool FindGround(const FVector& Where, FZoomiesGroundFacts& Out) const;
	/** Takes it down bit by bit until the time is up. True once nothing is left but the empty tile. */
	bool Leave(double Until);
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
		// A truer one can be had, or is on its way. Until it is there the old one stays.
		bool bStale = false, bComing = false;
	};

	struct FBlock
	{
		TArray<int32> Buildings;
		FVector2D Middle = FVector2D::ZeroVector;
		TWeakObjectPtr<UStaticMeshComponent> Bare, Windows;
		ELevel Wanted = ELevel::Bare;
		bool bAskedMiddle = false, bAskedFull = false, bStaleWindows = false;
		// Grows with each improvement, so that late meshes of the old form are dropped.
		int32 Version = 0;
		// Something here was broken, so the block stays as single buildings.
		bool bPinned = false;
		/** When he last came closer or went away. */
		double Changed = 0.0;
	};

	/** All trees of one kind, or all parked cars. */
	struct FGrove
	{
		TWeakObjectPtr<UHierarchicalInstancedStaticMeshComponent> Component;
		int32 Kind = 0;
		TArray<uint64> Keys;
	};

	/** The trunks of one block, of all kinds. Only near the player are they there to run into, since each is a body of its own for the physics. */
	struct FThicket
	{
		TWeakObjectPtr<UInstancedStaticMeshComponent> Trunks;
		TArray<uint64> Keys;
		bool bWanted = false;
	};

	struct FPrepared;

	/** Makes a texture of a photograph and hands it out. */
	void Print(std::shared_ptr<const std::vector<uint8_t>> Pixels, int32 Size);

	UStaticMeshComponent* Show(const TSharedRef<FPrepared>& Ready);
	void PrepareLater(TSharedRef<ZoomiesPlace::FPlace> From, const ZoomiesPlace::FMeshView& Mesh, int32 Block, int32 Building, ELevel Level, bool bSolid);
	void Choose(FBlock& Block);
	void Forget(FBlock& Block);
	void Report();
	/** Whom to tell of homes and trees that come and go. Nobody while it is quiet. */
	UZoomiesBreakEvents* Listeners() const;
	/** Hands the photograph to everything of this tile that shows it. */
	void Dress();
	void TuneTo(std::shared_ptr<const std::vector<uint8_t>> Pixels, int32 Size);
	/** Gives a mesh this tile's own copies of the materials that show the photograph: its ground, and roofs, which take their colour from it. */
	void Paint(UStaticMeshComponent* Component);
	/** Plants one kind. */
	void PlantNext(const TArray<UStaticMesh*>& TreeKinds);
	/** Puts up one kind of prop, or of parked car once all props stand. */
	void ParkNext(const FZoomiesKinds& Kinds);
	/** All of them are there: they take the place of the old ones. */
	void Swap();
	/** Starts over with what stands in the street. */
	void Refurnish(TSharedRef<ZoomiesPlace::FPlace> From);
	UHierarchicalInstancedStaticMeshComponent* Copies(UStaticMesh* Mesh, const TArray<FTransform>& Places, const TArray<FVector3f>& Numbers, const TCHAR* Tag);
	/** Makes the nearest trunks solid that should be, or lets go of some that needn't be any more. One block at a time. */
	void Harden(UStaticMesh* AnyTree);
	/** Tells the laser that nothing here can be hit any more. */
	void Unreport();
	FTransform Shown(uint64 Key, bool bAway) const;
	void Move(UInstancedStaticMeshComponent* Component, int32 Index, uint64 Key, bool bAway) const;
	FTransform StandingToTile(uint64 Key) const { const FTransform* const Tree = Trees.Find(Key); return Tree ? *Tree : Parked.FindRef(Key); }
	void Drop(TWeakObjectPtr<UStaticMeshComponent>& Component);
	uint64 KeyOf(int32 Building) const { return Place_->Buildings[Building].Key; }
	FTransform BuildingToWorld(int32 Building) const;

	TSharedPtr<ZoomiesPlace::FPlace> Place_;
	TArray<FBlock> Blocks;
	TWeakObjectPtr<UStaticMeshComponent> Land;
	/** How far the land is the paved ground of a centre, 0 to 255, in cells from the north-west. */
	static constexpr int32 PavedCells = 32;
	TArray<uint8> Paved;
	/** A small copy of the photograph in the colours that the ground wears, from the north-west. */
	static constexpr int32 ColourCells = 256;
	TArray<FColor> Colours;
	/** The photograph, until the ground is there to wear it. */
	UPROPERTY(Transient)
	TObjectPtr<UTexture2D> Photo;
	/** What brings the photograph to the tones of the land around, for when it is seen from afar. */
	UPROPERTY(Transient)
	TObjectPtr<UTexture2D> Tones;
	UPROPERTY(Transient)
	TMap<FName, TObjectPtr<UMaterialInstanceDynamic>> Painted;
	TSharedRef<TAtomic<bool>, ESPMode::ThreadSafe> Gone = MakeShared<TAtomic<bool>, ESPMode::ThreadSafe>(false);
	TStaticArray<bool, 4> Open_{ InPlace, false };
	int32 Printed = 0, PhotoSize = 0, AskedPhoto = 0, Missed = 0, Left = 0, All = 0;
	double Opened = 0.0, PhotoAgain = 0.0;
	/** The same moment by the clock of the game. */
	double Came = 0.0;
	/** For the log: when its meshes were all there, its first photograph came, and was drawn. */
	double Built = 0.0, PhotoCame = 0.0, PhotoDrawn = 0.0;
	TMap<uint64, int32> ByKey;
	TMap<int32, FNear> Near;
	TSet<int32> Hidden;
	TSharedPtr<ZoomiesPlace::FPlace> Seeds;
	TArray<FGrove> Groves, Growing;
	int32 NextKind = 0;
	TArray<FThicket> Thickets;
	FZoomiesLawn Lawn;
	/** Blocks whose trunks should change, the nearest first. */
	TArray<int32> Hardening;
	bool bReported = true, bThin = false, bWalked = false;
	/** Where each tree stands in the tile. A tree keeps its key when a laser scan corrects its height. */
	TMap<uint64, FTransform> Trees;
	TMap<uint64, FTransform> Saplings;
	/** Spots that stay without trees, in metres east and north of the middle. */
	TArray<FVector2D> Clearings;
	bool IsClearing(const FVector2D& Spot, bool bLow) const;
	/** Trees and cars that are gone. */
	TSet<uint64> Felled;
	/** The file with what stands in the street, until all of it does. */
	TSharedPtr<ZoomiesPlace::FPlace> Street;
	int32 NextThing = 0;
	TArray<FGrove> Fleet;
	TMap<uint64, FTransform> Parked;
	/** Mailboxes, poles and the like, one for each kind. What arrives stays out of sight until all of it is there, and then takes the place of the old. */
	TArray<TWeakObjectPtr<UHierarchicalInstancedStaticMeshComponent>> Furniture, NewFurniture;
	TArray<FGrove> NewFleet;
	TMap<uint64, FTransform> NewParked;
	/** Drives, which move to where the photograph shows them. */
	TWeakObjectPtr<UStaticMeshComponent> Drives;
	/** The place whose drives were asked for last. Older ones may be ready after them. */
	const void* DrivesFrom = nullptr;
	TMap<TWeakObjectPtr<const UPrimitiveComponent>, int32> ByComponent;
	TQueue<TSharedPtr<FPrepared>, EQueueMode::Mpsc> Waiting;
};
