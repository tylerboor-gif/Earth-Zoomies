#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "Templates/PimplPtr.h"

#include "ZoomiesMusic.generated.h"

class UAudioComponent;
class USoundBase;

/**
 * The soundtrack. Starts by itself and belongs to the running game, not to a level, so it plays on
 * behind menus, through a pause and into the next level. Nothing has to be placed.
 *
 *   if (UZoomiesMusic* Music = UZoomiesMusic::Get(this)) Music->Duck(Strength);
 */
UCLASS(Config = GameUserSettings)
class ZOOMIESMUSIC_API UZoomiesMusic : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	/** Null where no game is running. */
	static UZoomiesMusic* Get(const UObject* WorldContext);

	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;

	/** Steps back for a boom, a crash or a hard landing, then swells in again. From 0 to 1. */
	UFUNCTION(BlueprintCallable, Category = "Music")
	void Duck(float Strength = 1.0f);
	/** Dulls the music while the player's ears are under water. May be called every frame. */
	UFUNCTION(BlueprintCallable, Category = "Music")
	void SetSubmerged(bool bUnder);

	// Both are remembered between sessions.
	UFUNCTION(BlueprintCallable, Category = "Music")
	void SetSwitchedOn(bool bOn);
	UFUNCTION(BlueprintPure, Category = "Music")
	bool IsSwitchedOn() const { return bSwitchedOn; }
	/** From 0 to 1. */
	UFUNCTION(BlueprintCallable, Category = "Music")
	void SetVolume(float NewVolume);
	UFUNCTION(BlueprintPure, Category = "Music")
	float GetVolume() const { return Volume; }

	/** The credit that the license asks for, naming the track that plays now. Empty when none does. */
	UFUNCTION(BlueprintPure, Category = "Music")
	FText GetCredit() const;

private:
	bool Tick(float);
	void Start(const UWorld& World);
	void Remember();

	UPROPERTY(Config) bool bSwitchedOn = true;
	UPROPERTY(Config) float Volume = 0.5f;

	UPROPERTY(Transient) TObjectPtr<UAudioComponent> Decks[2];
	UPROPERTY(Transient) TObjectPtr<USoundBase> Next;

	TPimplPtr<struct FZoomiesMusicMind> Mind;
	FTSTicker::FDelegateHandle Ticker;
	double LastTime = 0.0;
};
