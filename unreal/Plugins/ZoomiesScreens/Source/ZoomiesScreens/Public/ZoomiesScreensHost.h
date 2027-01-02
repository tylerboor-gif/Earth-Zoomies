#pragma once

#include "CoreMinimal.h"
#include "InputCoreTypes.h"
#include "ZoomiesPlanetView.h"

struct FSlateBrush;

/** Somewhere to drop in. */
struct FZoomiesScreenSpot
{
	FText Name;
	/** What is good about it, in one short line. May be empty. */
	FText Line;
	/** A picture file for a card of its own. May be empty. */
	FString Picture;
	/** For the game, to know it again. */
	FName Id;
	double Lat = 0.0;
	double Lon = 0.0;
};

/** One line of the settings page. Switches use 0 and 1, choices the number of the choice. A button says Say(0) and calls Set(1). */
struct FZoomiesSettingRow
{
	enum class EKind : uint8 { Switch, Slider, Choice, Button };
	FText Group;
	FText Title;
	FText Help;
	/** Instead of Help, for words that change while the page is open. */
	TFunction<FText()> HelpNow;
	EKind Kind = EKind::Switch;
	float Min = 0.0f;
	float Max = 1.0f;
	float Step = 0.05f;
	TArray<FText> Choices;
	TFunction<float()> Get;
	TFunction<void(float)> Set;
	/** What a slider's value is called, like "70%". */
	TFunction<FText(float)> Say;
	/** False while it changes nothing, and the line is grey. Leave empty when it always works. */
	TFunction<bool()> Works;
};

/** One line of the controls page. */
struct FZoomiesControlRow
{
	FText Group;
	FText Title;
	/** One entry for each key cap. */
	TFunction<TArray<FText>()> Keys;
	/** Takes a new key and says why not, or nothing when it worked. Leave empty for keys that stay. */
	TFunction<FText(const FKey&)> Change;
	/** As for settings. */
	TFunction<bool()> Works;
};

struct FZoomiesCredit
{
	FText Group;
	FText Words;
	FString Link;
};

/** The quest page: how the quest stands, and what the player can do about it. */
struct FZoomiesScreenQuest
{
	FText Title;
	FText Line;
	/** A riddle or the like. May be empty. */
	FText Note;
	/** Which key does the same in flight. May be empty. */
	FText Hint;
	/** On the strong button: "Take it up". Empty, and there is none. */
	FText Do;
	/** On the quiet one: "Put it away". Empty, and there is none. */
	FText Other;
	bool bCanStartOver = false;
	/** What he has won, or empty, and whether he uses it. */
	FText Gift;
	FText GiftLine;
	bool bGiftOn = false;
};

/** A trip to a new place, from the click until the player can steer again. */
struct FZoomiesTripState
{
	bool bUnderWay = false;
	/** 0 to 1. */
	float Progress = 0.0f;
	FText Place;
	/** What is really being waited for. */
	FText Line;
};

/** What the screens need from the game. They know nothing else about it. */
class IZoomiesScreensHost
{
public:
	virtual ~IZoomiesScreensHost() = default;

	virtual TArray<FZoomiesScreenSpot> GetSpots() = 0;
	/** The one with a card of its own. */
	virtual TOptional<FZoomiesScreenSpot> GetFeatured() { return {}; }
	/** Calls back once. Without a spot, the text says why, for the player. */
	virtual void Find(const FString& Words, TFunction<void(TOptional<FZoomiesScreenSpot>, const FText&)> Done) = 0;
	virtual void Go(const FZoomiesScreenSpot& Spot) = 0;
	virtual FZoomiesTripState GetTrip() const = 0;
	/** Something the player should know, like no internet. Usually empty. */
	virtual FText GetTrouble() const { return FText::GetEmpty(); }
	/** Where the player is now, for the pause page. */
	virtual FText GetWhere() const { return FText::GetEmpty(); }

	virtual TArray<FZoomiesSettingRow> GetSettings() = 0;
	virtual void ResetSettings() {}
	virtual TArray<FZoomiesControlRow> GetControls() = 0;
	virtual void ResetControls() {}
	virtual TArray<FZoomiesCredit> GetCredits() = 0;

	virtual bool HasGoogleKey() const = 0;
	/** Says why not, or nothing when it is saved. */
	virtual FText SaveGoogleKey(const FString& Key) = 0;
	virtual void RemoveGoogleKey() = 0;

	virtual bool IsMusicOn() const = 0;
	virtual void SetMusicOn(bool bOn) = 0;
	virtual void OpenLink(const FString& Link) = 0;

	/** Nothing, and there is no page for it. */
	virtual TOptional<FZoomiesScreenQuest> GetQuest() const { return {}; }
	/** Its strong button, which goes back to the game. */
	virtual void DoQuest() {}
	/** Its quiet one. The page stays. */
	virtual void DoOtherQuest() {}
	/** From the beginning, and back to the game. */
	virtual void StartQuestOver() {}
	virtual void SetGiftOn(bool bOn) {}

	/** Back to the game. */
	virtual void Resume() = 0;
	virtual void Quit() = 0;

	/** The picture of the Earth behind the welcome screen, and how it is seen now. Null, and the screen stays dark. */
	virtual const FSlateBrush* GetGlobe() const { return nullptr; }
	virtual void ShowGlobe(const FZoomiesPlanetView& View, float Aspect) {}
};
