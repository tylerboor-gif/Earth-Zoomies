#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "Templates/PimplPtr.h"

#include "ZoomiesQuest.generated.h"

class AZoomiesQuestLock;
class AZoomiesQuestRings;
class SZoomiesQuestView;
class USoundBase;
class UZoomiesEarth;
class UZoomiesFlightComponent;
class UZoomiesLaserComponent;
class UZoomiesPortals;
class UZoomiesQuestSave;
class UZoomiesQuestTrail;
enum class EZoomiesEvent : uint8;

/** The last ring throws the player across the Earth. */
struct FZoomiesThrow
{
	/** Where he comes out, with the altitude in metres above the sea. */
	double Lon = 0;
	double Lat = 0;
	double Altitude = 0;
	/** How he flies there, in centimetres a second: X east, Y south, Z up. */
	FVector Velocity = FVector::ZeroVector;
};
DECLARE_MULTICAST_DELEGATE_OneParam(FZoomiesThrown, const FZoomiesThrow&);

/**
 * The quests for the wonders. Works by itself once the game runs: some seconds after the player has begun to fly,
 * Hermes calls. The quests themselves are data, in Core/QuestList.h, and their rules are plain C++, in Core/QuestPlay.
 * This class tells the rules what the player does, and shows and sounds what they answer.
 *
 * The game has to do one thing: listen to OnThrown, move the origin there and launch the flyer.
 */
UCLASS()
class ZOOMIESQUEST_API UZoomiesQuest : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	static UZoomiesQuest* Get(const UObject* WorldContext);

	FZoomiesThrown OnThrown;

	/** For a button in the menu: how the quest stands. */
	FText GetButton() const;
	/** That button was pressed. Returns something to tell the player, mostly nothing. */
	FText PressButton();

	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void OnWorldBeginPlay(UWorld& World) override;
	virtual void Deinitialize() override;
	virtual void Tick(float Seconds) override;
	virtual TStatId GetStatId() const override;

private:
	struct FMind;

	void FollowOrigin(const FTransform& OldToNew);
	/** Finds the flyer, also a new one, and gives him what he has won. */
	bool FindFlyer();
	void GiveGifts();
	void ChooseQuest();
	void Drop();
	bool IsInstalled(const char* Wonder) const;
	void Hear(const FTransform& Here);
	void ShowThings(const FTransform& Stage);
	void ShowWords();
	void MakeSound(const TCHAR* Name, float Volume = 1, float Pitch = 1);
	void Keep();
	UFUNCTION() void HearFlight(EZoomiesEvent Event, FVector Location, FVector Direction, double Speed, double Strength);

	UPROPERTY() TObjectPtr<UZoomiesEarth> Earth;
	UPROPERTY() TObjectPtr<UZoomiesPortals> Portals;
	UPROPERTY() TObjectPtr<UZoomiesQuestSave> Saved;
	UPROPERTY() TObjectPtr<AZoomiesQuestRings> Rings;
	UPROPERTY() TObjectPtr<AZoomiesQuestLock> Lock;
	UPROPERTY() TMap<FName, TObjectPtr<USoundBase>> Sounds;

	TWeakObjectPtr<UZoomiesFlightComponent> Flight;
	TWeakObjectPtr<UZoomiesLaserComponent> Laser;
	TWeakObjectPtr<UZoomiesQuestTrail> Trail;
	TPimplPtr<FMind> Mind;
	TSharedPtr<SZoomiesQuestView> View;
};
