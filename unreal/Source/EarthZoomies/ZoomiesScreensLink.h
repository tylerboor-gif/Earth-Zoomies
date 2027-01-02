#pragma once

#include "CoreMinimal.h"
#include "ZoomiesScreensHost.h"
#include "ZoomiesTitleGlobe.h"

class AZoomiesPlayer;
class UZoomiesInput;
class UZoomiesSettings;
class UZoomiesStage;

/** What a key is called on a key cap. */
FText ZoomiesKeyName(const FKey& Key);

/** Answers what the screens ask of the game. */
class FZoomiesScreensLink : public IZoomiesScreensHost
{
public:
	explicit FZoomiesScreensLink(AZoomiesPlayer& InPlayer);

	virtual TArray<FZoomiesScreenSpot> GetSpots() override;
	virtual TOptional<FZoomiesScreenSpot> GetFeatured() override;
	virtual void Find(const FString& Words, TFunction<void(TOptional<FZoomiesScreenSpot>, const FText&)> Done) override;
	virtual void Go(const FZoomiesScreenSpot& Spot) override;
	virtual FZoomiesTripState GetTrip() const override;
	virtual FText GetTrouble() const override;
	virtual FText GetWhere() const override;

	virtual TArray<FZoomiesSettingRow> GetSettings() override;
	virtual void ResetSettings() override;
	virtual TArray<FZoomiesControlRow> GetControls() override;
	virtual void ResetControls() override;
	virtual TArray<FZoomiesCredit> GetCredits() override;

	virtual TOptional<FZoomiesScreenQuest> GetQuest() const override;
	virtual void DoQuest() override;
	virtual void DoOtherQuest() override;
	virtual void StartQuestOver() override;
	virtual void SetGiftOn(bool bOn) override;

	virtual bool HasGoogleKey() const override { return bHasKey; }
	virtual FText SaveGoogleKey(const FString& Key) override;
	virtual void RemoveGoogleKey() override;

	virtual bool IsMusicOn() const override;
	virtual void SetMusicOn(bool bOn) override;
	virtual void OpenLink(const FString& Link) override;
	virtual void Resume() override;
	virtual void Quit() override;

	virtual const FSlateBrush* GetGlobe() const override { return Globe.GetBrush(); }
	virtual void ShowGlobe(const FZoomiesPlanetView& View, float Aspect) override { Globe.Show(View, Aspect); }

private:
	UZoomiesSettings* Settings() const;
	UZoomiesInput* Input() const;
	UZoomiesStage* Stage() const;

	TWeakObjectPtr<AZoomiesPlayer> Player;
	FZoomiesTitleGlobe Globe;
	bool bHasKey = false;
};
