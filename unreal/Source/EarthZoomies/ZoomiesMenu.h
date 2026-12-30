#pragma once

#include "CoreMinimal.h"
#include "Framework/SlateDelegates.h"
#include "Styling/SlateTypes.h"
#include "Widgets/SCompoundWidget.h"

class SEditableTextBox;
class UZoomiesMusic;
class UZoomiesQuest;
struct FPlace;

DECLARE_DELEGATE_OneParam(FOnZoomiesPlace, const FPlace&);
DECLARE_DELEGATE_OneParam(FOnZoomiesWonder, int32);

/** The title screen, and the same panel again when the player pauses. */
class SZoomiesMenu : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SZoomiesMenu) : _bCanResume(false) {}
		SLATE_ARGUMENT(bool, bCanResume)
		SLATE_ARGUMENT(TWeakObjectPtr<UZoomiesMusic>, Music)
		SLATE_ARGUMENT(TWeakObjectPtr<UZoomiesQuest>, Quest)
		/** One button each. None, and the row is left out. */
		SLATE_ARGUMENT(TArray<FText>, Wonders)
		SLATE_ATTRIBUTE(FText, Trouble)
		SLATE_EVENT(FOnZoomiesPlace, OnPlace)
		SLATE_EVENT(FOnZoomiesWonder, OnWonder)
		SLATE_EVENT(FSimpleDelegate, OnResume)
		SLATE_EVENT(FSimpleDelegate, OnKeyChanged)
		SLATE_EVENT(FSimpleDelegate, OnQuit)
	SLATE_END_ARGS()

	void Construct(const FArguments& Args);
	virtual bool SupportsKeyboardFocus() const override { return true; }
	virtual FReply OnKeyDown(const FGeometry& Geometry, const FKeyEvent& Event) override;

private:
	void Pick(const FPlace& Place);
	void Search();
	FReply SaveKey();
	FReply RemoveKey();
	TSharedRef<SWidget> Button(const TAttribute<FText>& Label, FOnClicked OnClicked, bool bStrong = false);
	FText Message() const;

	FButtonStyle Strong;
	FButtonStyle Quiet;
	FSlateBrush Panel;

	TSharedPtr<SEditableTextBox> PlaceBox;
	TSharedPtr<SEditableTextBox> KeyBox;
	TAttribute<FText> Trouble;
	FOnZoomiesPlace OnPlace;
	FSimpleDelegate OnResume;
	FSimpleDelegate OnKeyChanged;
	FText Note;
	bool bCanResume = false;
	bool bSearching = false;
	bool bHasKey = false;
};
