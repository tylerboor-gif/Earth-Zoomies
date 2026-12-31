#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "Templates/PimplPtr.h"
#include "ZoomiesBreakable.h"

#include "ZoomiesDamage.generated.h"

class AZoomiesEffects;
class AZoomiesRubble;

/** Something that a trace found, and what it is. */
struct FZoomiesFound
{
	FHitResult Hit;
	FVector Direction = FVector::ForwardVector;
	FZoomiesTarget Target;
	TWeakObjectPtr<UObject> Breakable; // null for ground, water and loose things
};

/**
 * Everything that breaks. Buildings are cut on worker threads, and what comes loose is
 * drawn from a fixed number of rubble pieces. Damage is remembered until the game is
 * closed, also when a place unloads and loads again.
 */
UCLASS()
class ZOOMIESLASER_API UZoomiesDamage : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	static UZoomiesDamage* Get(const UObject* WorldContext);

	virtual void OnWorldBeginPlay(UWorld& InWorld) override;
	virtual void Deinitialize() override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

	/** What did this trace hit? */
	FZoomiesFound Identify(const FHitResult& Hit, const FVector& Direction) const;

	/** Cuts a hole of this radius (centimetres). bHot: burnt, not struck, so its edges glow and may catch fire. */
	void Break(const FZoomiesFound& Found, float Radius, bool bHot = false);
	void Explode(const FZoomiesFound& Found);
	void Ignite(const FZoomiesFound& Found);
	void Topple(const FZoomiesFound& Found);
	void Shove(const FZoomiesFound& Found, float Speed);
	void Scorch(const FZoomiesFound& Found, float Size);
	void Crater(const FZoomiesFound& Found);
	void Steam(const FZoomiesFound& Found);
	/** Call each frame where the beam touches something hot. */
	void Sparks(const FVector& At, const FVector& Normal, float DeltaTime);

	/** Mends everything that is loaded and forgets the rest. */
	UFUNCTION(BlueprintCallable, Category = "Damage")
	void MendAll();

	bool IsDamaged(uint64 Key) const;

protected:
	virtual bool DoesSupportWorldType(const EWorldType::Type WorldType) const override;

private:
	void HandleStruck(const FZoomiesImpact& Impact);
	void HandleLoaded(UObject* Breakable, TConstArrayView<uint64> Keys);
	void HandleUnloaded(TConstArrayView<uint64> Keys);
	void HandleOrigin(const FTransform& OldToNew);
	void TickRuins();
	void Collapsed(const struct FZoomiesRuinState& Ruin, const FVector& Fell);
	void TickFallen(float DeltaTime);
	AZoomiesEffects* Effects();
	AZoomiesRubble* TakeRubble();

	UPROPERTY(Transient) TObjectPtr<AZoomiesEffects> EffectsActor;
	UPROPERTY(Transient) TArray<TObjectPtr<AZoomiesRubble>> Rubble;

	TPimplPtr<struct FZoomiesDamageState> State;
	FDelegateHandle OriginHandle, LoadedHandle, UnloadedHandle, StruckHandle;
};
