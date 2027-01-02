#pragma once

#include "CoreMinimal.h"
#include "Styling/SlateBrush.h"
#include "Widgets/SCompoundWidget.h"

class SBox;

/** What the quest puts on the screen. */
struct FQuestShown
{
	bool bShown = false;
	FText Title, Task, Note;
	/** How to do it, for someone who can't right now. Mostly empty. */
	FText Help;
	/** The key that puts all of this away. Empty if the player has given it to something else. */
	FText Key;
	/** Dots under the task, and how many of them are lit. */
	int32 Steps = 0;
	int32 Done = 0;
	FText Words;
	float WordsShown = 0;
	FText GiftTitle, Gift;
	float GiftShown = 0;
	bool bMarker = false;
	/** From 0 to 1 across and down the view. */
	FVector2D MarkerAt = FVector2D(0.5, 0.5);
	/** The place is out of view: the marker is at the edge, and this is the way to turn. */
	bool bAside = false;
	FVector2D Aside = FVector2D::ZeroVector;
	FText Distance;
};

/** The quest's words, its task and the marker. Draws over the whole view and takes no clicks. */
class SZoomiesQuestView : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SZoomiesQuestView) {}
	SLATE_END_ARGS()

	void Construct(const FArguments& Args);
	virtual void Tick(const FGeometry& Geometry, const double Time, const float Step) override;
	virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect& Clip, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool bEnabled) const override;

	FQuestShown Now;

private:
	int32 PaintMarker(const FGeometry& Geometry, FSlateWindowElementList& Out, int32 Layer) const;

	TSharedPtr<SWidget> Words;
	TSharedPtr<SWidget> Gift;
	TSharedPtr<SBox> Cap;
	FText CapShown;
	FSlateBrush Dot;
	FSlateBrush Diamond;
};
