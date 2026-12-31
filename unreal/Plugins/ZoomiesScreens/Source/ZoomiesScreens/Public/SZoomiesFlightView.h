#pragma once

#include "CoreMinimal.h"
#include "Widgets/SCompoundWidget.h"

class SBox;

/** What is written on the picture in flight. Filled in by the game each frame. */
struct FZoomiesFlightWords
{
	/** Everything off, for example while a menu is open. */
	bool bShow = false;
	/** The small box for places is open, where the compass is. */
	bool bBoxOpen = false;
	/** Standing, he fills the lower middle of the picture. */
	bool bOnFoot = false;
	/** Speed and height. */
	bool bReadings = true;
	double Speed = 0.0;    // metres a second
	double Altitude = 0.0; // metres above the ground or the sea
	double Heading = 0.0;  // degrees from north
	double SpeedOfSound = 340.0;
	bool bMetric = false;
	/** What he does: "Laser eyes on". Usually empty. */
	FText Mode;

	/** On the way to a place. */
	bool bTrip = false;
	FText TripPlace;
	FText TripLine;
	float TripProgress = 0.0f;

	/** Which key does what, now. Keys empty: only the words. */
	TArray<FText> HintKeys;
	FText Hint;

	/** The credit the maps ask for, one short line. */
	FText Credit;
	/** Cesium writes Google's own credits in the bottom left corner. Nothing may cover them. */
	bool bLeaveCorner = false;
};

/** The flight display: speed and height, the way to a place, one key at a time, and one line of credits. */
class ZOOMIESSCREENS_API SZoomiesFlightView : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SZoomiesFlightView) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& Args);
	void Set(const FZoomiesFlightWords& New);
	/** A line for the player, for a while. */
	void Say(const FText& Words, float Seconds);

	virtual void Tick(const FGeometry& Geometry, double Time, float Seconds) override;

private:
	FText SpeedText() const;
	FText HeightText() const;
	FText HeightUnit() const;
	void FillCallout();

	FZoomiesFlightWords Now;
	TSharedPtr<SBox> Callout;
	FText Shown;
	FString ShownKeys;
	FText Said;
	float SaidLeft = 0.0f;
	float CalloutStrength = 0.0f;
	float TripStrength = 0.0f;
	float ReadingStrength = 0.0f;
	float CompassStrength = 0.0f;
	float FootStrength = 0.0f;
	/** The credit is bright for a moment after it changed, then quiet. */
	float CreditAge = 0.0f;
};
