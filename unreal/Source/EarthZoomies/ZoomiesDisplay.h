#pragma once

#include "CoreMinimal.h"
#include "ZoomiesHintCoach.h"

class AZoomiesFlyer;
class AZoomiesPlayer;
class SZoomiesFlightView;
class UZoomiesInput;
class UZoomiesSettings;
struct FZoomiesFlightWords;

/** Fills the flight display, and teaches the keys at the moment they are useful. */
class FZoomiesDisplay
{
public:
	explicit FZoomiesDisplay(AZoomiesPlayer& InPlayer);

	TSharedRef<SZoomiesFlightView> GetWidget() const { return View.ToSharedRef(); }
	/** Every frame. bScreenOpen: a menu is in front of the picture. */
	void Tick(float Seconds, bool bScreenOpen, bool bBoxOpen);
	void ForgetHints();

private:
	/** What the game has to say goes first, then one key at a time. */
	void FillHint(float Seconds, const AZoomiesFlyer& Flyer, bool bInControl, FZoomiesFlightWords& Words);
	bool Teach(EZoomiesHint Hint, FZoomiesFlightWords& Words) const;
	/** Marks what the player does by himself as known. */
	void Watch(const FZoomiesHintMoment& Now);
	void Learn(EZoomiesHint Hint);
	bool Pressed(FName Control) const;
	bool Held(FName Control) const;
	FText Cap(FName Control) const;

	AZoomiesPlayer& Player;
	TSharedPtr<SZoomiesFlightView> View;
	FZoomiesHintCoach Coach;
	bool bWasOnFoot = false;
};
