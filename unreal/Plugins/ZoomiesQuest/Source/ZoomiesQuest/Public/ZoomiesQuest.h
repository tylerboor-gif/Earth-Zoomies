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

/** How the quest stands. */
enum class EZoomiesQuestState : uint8
{
	/** No wonder with a quest is on this computer. */
	Missing,
	/** Hermes hasn't called yet, or the player didn't follow him. */
	Waiting,
	Playing,
	/** The player put it away. */
	Away,
	Won,
};

/**
 * The quests for the wonders. Works by itself once the game runs: when the player has flown about for a while,
 * Hermes calls. The quests themselves are data, in Core/QuestList.h, and their rules are plain C++, in Core/QuestPlay.
 * This class tells the rules what the player does, and shows and sounds what they answer.
 *
 * It runs only while UZoomiesStage is Free: never on a trip, in the first fall or behind a menu. The last ring sends him
 * to the wonder with UZoomiesStage::Go, like any other place. The game tells it about open screens, and passes on one key.
 */
UCLASS()
class ZOOMIESQUEST_API UZoomiesQuest : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	/** Null without a game, and when the game was started with -NoQuest. */
	static UZoomiesQuest* Get(const UObject* WorldContext);

	EZoomiesQuestState GetState() const;
	/** "The Flame of Zeus". */
	FText GetTitle() const;
	/** One or two sentences about how it stands and what to do now, for a page. */
	FText GetLine() const;
	/** The riddle, while it matters. Mostly empty. */
	FText GetNote() const;
	/** Where he has to go now, in the world. False if there is no such place, or if he is to find it out by himself. */
	bool GetGoal(FVector& Place) const;
	/** The one key: puts the quest away wherever it stands, or takes it up again. Starts it at once if it was waiting. Tells the player what it did. */
	void Toggle();
	void TakeUp();
	void PutAway();
	/** From the very beginning, also when it is won. What he has won stays his. */
	void StartOver();
	/** There is something to start over. */
	bool HasBegun() const;

	/** The prize, and whether he uses it. */
	bool HasGift() const;
	bool IsGiftOn() const;
	void SetGiftOn(bool bOn);
	FText GetGiftTitle() const;
	FText GetGiftLine() const;

	/** A menu or panel is open in front of the flight. */
	void SetScreenOpen(bool bOpen) { bScreenOpen = bOpen; }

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
	void Begin(int32 Quest);
	void Drop();
	bool IsInstalled(const char* Wonder) const;
	/** The quest that a page talks about: the one being played, or the next one, or the last one he won. INDEX_NONE if no wonder is there. */
	int32 Subject() const;
	FText Words(const char* Line) const;
	void Tell(const FText& Line, float Seconds = 4) const;
	void Hear(const FTransform& Here);
	void Throw();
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
	bool bScreenOpen = false;
};
