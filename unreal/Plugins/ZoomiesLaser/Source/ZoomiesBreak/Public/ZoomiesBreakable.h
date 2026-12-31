#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "Engine/HitResult.h"
#include "Subsystems/WorldSubsystem.h"
#include "UObject/Interface.h"

#include "ZoomiesBreakable.generated.h"

class UMaterialInterface;
class UStaticMesh;

/** What a thing is, which decides how it breaks. */
UENUM()
enum class EZoomiesKind : uint8
{
	Ground,
	Building,
	Car,
	Tree,
	Prop,
	Water
};

/** What a part of a building's skin is made for. */
UENUM()
enum class EZoomiesSkin : uint8
{
	Wall,       // carries load, comes loose as slabs
	Roof,       // comes loose as slabs
	Foundation, // carries load, comes loose as slabs
	Detail,     // trim, gutters, window reveals, doors: goes with what it sits on
	Glass       // shatters
};

struct FZoomiesSkinSlot
{
	EZoomiesSkin Skin = EZoomiesSkin::Wall;
	TWeakObjectPtr<UMaterialInterface> Material; // kept alive by whoever hands it over
	float Thickness = 20.f;                      // centimetres
	float Density = 700.f;                       // kilograms per cubic metre, hollow parts included
};

/**
 * One building, never changed after it is made, so any thread may read it.
 * Centimetres in the building's own space (FZoomiesTarget::Transform), Unreal's winding,
 * normals pointing out. Heights are Z in that space.
 */
struct FZoomiesBuilding
{
	TArray<FVector3f> Positions;
	TArray<FVector3f> Normals;
	TArray<FVector2f> UVs;    // metres along and up the wall, or what the material wants
	TArray<FVector2f> UV1;    // a second set, may be empty; numbers that are the same on all corners survive a cut exactly
	TArray<FColor> Colors;    // may be empty
	TArray<uint32> Indices;   // three to a triangle
	TArray<uint16> TriangleSlots; // one to a triangle, into Slots
	TArray<FZoomiesSkinSlot> Slots;

	TArray<TArray<FVector2f>> Footprint; // the outline, then its courtyards; may be empty
	float BaseHeight = 0.f;
	float EaveHeight = 0.f;
	float StoreyHeight = 300.f;
};
using FZoomiesBuildingPtr = TSharedPtr<const FZoomiesBuilding, ESPMode::ThreadSafe>;

/** One thing that can break. */
struct FZoomiesTarget
{
	uint64 Key = 0; // the same after unloading and loading again; never 0
	EZoomiesKind Kind = EZoomiesKind::Ground;
	FTransform Transform; // to the world, now

	// Cars, trees and props only: what to draw in its place once it is hidden.
	TWeakObjectPtr<UStaticMesh> Mesh;
	TArray<TWeakObjectPtr<UMaterialInterface>> Materials;
};

UINTERFACE(MinimalAPI, meta = (CannotImplementInterfaceInBlueprint))
class UZoomiesBreakable : public UInterface
{
	GENERATED_BODY()
};

/** On the actor that draws the things. Always called on the game thread. */
class IZoomiesBreakable
{
	GENERATED_BODY()

public:
	/** Which thing did this trace hit? False if it is nothing that can break. */
	virtual bool FindTarget(const FHitResult& Hit, FZoomiesTarget& Out) = 0;

	/** The same for a key. False if it isn't loaded here. */
	virtual bool FindTarget(uint64 Key, FZoomiesTarget& Out) = 0;

	/**
	 * The triangles of a building. Null means "not yet": start fetching it, and bringing it
	 * near if it is drawn as part of a far block. It is asked for again each frame.
	 */
	virtual FZoomiesBuildingPtr GetBuilding(uint64 Key) = 0;

	/** Stop drawing it and take away its collision, or the reverse. */
	virtual void SetTargetHidden(uint64 Key, bool bHidden) = 0;
};

DECLARE_MULTICAST_DELEGATE_TwoParams(FZoomiesTargetsLoaded, UObject* /*Breakable*/, TConstArrayView<uint64> /*Keys*/);
DECLARE_MULTICAST_DELEGATE_OneParam(FZoomiesTargetsUnloaded, TConstArrayView<uint64> /*Keys*/);
DECLARE_DELEGATE_RetVal_OneParam(bool, FZoomiesIsDamaged, uint64 /*Key*/);

/** Something struck a breakable thing, not with the laser. */
struct FZoomiesImpact
{
	TWeakObjectPtr<AActor> Actor;
	TWeakObjectPtr<AActor> Causer;
	FHitResult Hit;           // place, normal and component; a radial one has only the place
	FVector Direction = FVector::ZeroVector;
	float Kilojoules = 0.f;
	bool bRadial = false;
};
DECLARE_MULTICAST_DELEGATE_OneParam(FZoomiesStruck, const FZoomiesImpact&);
DECLARE_MULTICAST_DELEGATE_TwoParams(FZoomiesCrater, const FVector& /*Where*/, float /*Radius, cm*/);

DECLARE_MULTICAST_DELEGATE_TwoParams(FZoomiesAskGrass, const FVector& /*Where*/, bool& /*bGrass*/);

/** Where those who draw the world and those who break it meet. */
UCLASS()
class ZOOMIESBREAK_API UZoomiesBreakEvents : public UWorldSubsystem
{
	GENERATED_BODY()

public:
	static UZoomiesBreakEvents* Get(const UObject* WorldContext);

	// For whoever draws the world: say what came and went. A call for a whole tile is best.
	void TargetsLoaded(UObject* Breakable, TConstArrayView<uint64> Keys) { OnLoaded.Broadcast(Breakable, Keys); }
	void TargetsUnloaded(TConstArrayView<uint64> Keys) { OnUnloaded.Broadcast(Keys); }

	/** Don't rebuild a damaged one. */
	bool IsDamaged(uint64 Key) const { return DamagedQuery.IsBound() && DamagedQuery.Execute(Key); }

	FZoomiesTargetsLoaded OnLoaded;
	FZoomiesTargetsUnloaded OnUnloaded;
	FZoomiesStruck OnStruck;
	FZoomiesCrater OnCrater; // a landing broke the ground: whoever draws grass takes it away there
	FZoomiesAskGrass OnAskGrass; // whoever draws grass sets it to true if some grows there, and leaves it alone otherwise
	FZoomiesIsDamaged DamagedQuery;
};

/** Put this on an actor whose parts can break: it passes on Unreal's own damage, in kilojoules. */
UCLASS(ClassGroup = (Zoomies), meta = (BlueprintSpawnableComponent))
class ZOOMIESBREAK_API UZoomiesBreakableComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	/** On every component that the flyer may burst through. */
	static const FName Tag;

protected:
	virtual void BeginPlay() override;

private:
	UFUNCTION()
	void HandlePoint(AActor* DamagedActor, float Damage, AController* InstigatedBy, FVector HitLocation, UPrimitiveComponent* HitComponent, FName BoneName, FVector ShotFromDirection, const UDamageType* DamageType, AActor* DamageCauser);
	UFUNCTION()
	void HandleRadial(AActor* DamagedActor, float Damage, const UDamageType* DamageType, FVector Origin, const FHitResult& HitInfo, AController* InstigatedBy, AActor* DamageCauser);
};
