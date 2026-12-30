#include "ZoomiesMenu.h"

#include "Brushes/SlateRoundedBoxBrush.h"
#include "GoogleKey.h"
#include "InputCoreTypes.h"
#include "PlaceSearch.h"
#include "Styling/CoreStyle.h"
#include "Widgets/Input/SButton.h"
#include "Widgets/Input/SEditableTextBox.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SWrapBox.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/Text/STextBlock.h"
#include "ZoomiesMusic.h"
#include "ZoomiesQuest.h"

#define LOCTEXT_NAMESPACE "ZoomiesMenu"

namespace
{
	FButtonStyle Rounded(const FLinearColor& Rest, const FLinearColor& Over)
	{
		FButtonStyle Style;
		Style.SetNormal(FSlateRoundedBoxBrush(Rest, 8.0f));
		Style.SetHovered(FSlateRoundedBoxBrush(Over, 8.0f));
		Style.SetPressed(FSlateRoundedBoxBrush(Rest * 0.8f, 8.0f));
		Style.SetNormalPadding(FMargin(16, 9));
		Style.SetPressedPadding(FMargin(16, 10, 16, 8));
		return Style;
	}

	TSharedRef<STextBlock> Words(const FText& Text, int32 Size, float Brightness = 1.0f, const char* Weight = "Regular")
	{
		return SNew(STextBlock).Text(Text).AutoWrapText(true)
			.Font(FCoreStyle::GetDefaultFontStyle(Weight, Size))
			.ColorAndOpacity(FLinearColor(1, 1, 1, Brightness));
	}
}

void SZoomiesMenu::Construct(const FArguments& Args)
{
	OnPlace = Args._OnPlace;
	OnResume = Args._OnResume;
	OnKeyChanged = Args._OnKeyChanged;
	Trouble = Args._Trouble;
	bCanResume = Args._bCanResume;
	bHasKey = !GoogleKey::Load().IsEmpty();

	Strong = Rounded(FLinearColor(0.95f, 0.30f, 0.05f), FLinearColor(1.0f, 0.42f, 0.12f));
	Quiet = Rounded(FLinearColor(1, 1, 1, 0.10f), FLinearColor(1, 1, 1, 0.22f));
	Panel = FSlateRoundedBoxBrush(FLinearColor(0.004f, 0.008f, 0.02f, 0.78f), 18.0f);

	const TSharedRef<SWrapBox> Favourites = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(8, 8));
	for (const FPlace& Place : PlaceSearch::Favourites())
	{
		Favourites->AddSlot()[ Button(FText::FromString(Place.Name), FOnClicked::CreateLambda([this, Place] { Pick(Place); return FReply::Handled(); })) ];
	}

	const FOnZoomiesWonder OnWonder = Args._OnWonder;
	const TSharedRef<SWrapBox> Wonders = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(8, 8));
	for (int32 Index = 0; Index < Args._Wonders.Num(); ++Index)
	{
		Wonders->AddSlot()[ Button(Args._Wonders[Index], FOnClicked::CreateLambda([OnWonder, Index] { OnWonder.ExecuteIfBound(Index); return FReply::Handled(); })) ];
	}

	const FSimpleDelegate OnQuit = Args._OnQuit;
	const TWeakObjectPtr<UZoomiesMusic> Music = Args._Music;
	const TAttribute<FText> MusicLabel = TAttribute<FText>::CreateLambda([Music]
	{
		return Music.IsValid() && Music->IsSwitchedOn() ? LOCTEXT("MusicOn", "Music: on") : LOCTEXT("MusicOff", "Music: off");
	});
	const TWeakObjectPtr<UZoomiesQuest> Quest = Args._Quest;
	const FSlateFontInfo Typing = FCoreStyle::GetDefaultFontStyle("Regular", 14);

	const TSharedRef<SVerticalBox> Column = SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight()
		[ Words(LOCTEXT("Title", "EARTH\nZOOMIES"), 58, 1.0f, "Black") ]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 26)
		[ Words(LOCTEXT("Lead", "Pick a spot on Earth. You start a mile above it."), 14, 0.75f) ]
		+ SVerticalBox::Slot().AutoHeight()
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center).Padding(0, 0, 8, 0)
			[
				SAssignNew(PlaceBox, SEditableTextBox)
				.Font(Typing).Padding(FMargin(12, 9))
				.HintText(LOCTEXT("PlaceHint", "Your address, or any place"))
				.OnTextCommitted_Lambda([this](const FText&, ETextCommit::Type How) { if (How == ETextCommit::OnEnter) Search(); })
			]
			+ SHorizontalBox::Slot().AutoWidth()
			[ Button(LOCTEXT("Drop", "Drop in"), FOnClicked::CreateLambda([this] { Search(); return FReply::Handled(); }), true) ]
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 14, 0, 0)[ Favourites ]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 18, 0, 0)
		[
			SNew(SVerticalBox).Visibility(Args._Wonders.IsEmpty() ? EVisibility::Collapsed : EVisibility::Visible)
			+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 8)
			[ Words(LOCTEXT("Wonders", "Or visit an ancient wonder, through its gate."), 12, 0.75f) ]
			+ SVerticalBox::Slot().AutoHeight()[ Wonders ]
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 12, 0, 0)
		[
			SNew(STextBlock).AutoWrapText(true).Font(FCoreStyle::GetDefaultFontStyle("Regular", 12))
			.ColorAndOpacity(FLinearColor(1.0f, 0.75f, 0.35f))
			.Text_Lambda([this] { return Message(); })
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 22, 0, 6)
		[
			SNew(STextBlock).AutoWrapText(true).Font(FCoreStyle::GetDefaultFontStyle("Regular", 12))
			.ColorAndOpacity(FLinearColor(1, 1, 1, 0.75f))
			.Text_Lambda([this]
			{
				return bHasKey
					? LOCTEXT("KeyThere", "Google's 3D world is on. Your key is saved on this Mac.")
					: LOCTEXT("KeyMissing", "Add your Google Maps key for real hills and buildings. Without it the ground is flat photos. The key stays on this Mac and goes only to Google.");
			})
		]
		+ SVerticalBox::Slot().AutoHeight()
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center).Padding(0, 0, 8, 0)
			[
				SAssignNew(KeyBox, SEditableTextBox)
				.IsPassword(true).Font(Typing).Padding(FMargin(12, 9))
				.HintText(LOCTEXT("KeyHint", "Google Maps key"))
			]
			+ SHorizontalBox::Slot().AutoWidth()
			[ Button(LOCTEXT("Save", "Save"), FOnClicked::CreateSP(this, &SZoomiesMenu::SaveKey)) ]
			+ SHorizontalBox::Slot().AutoWidth().Padding(8, 0, 0, 0)
			[
				SNew(SBox).Visibility_Lambda([this] { return bHasKey ? EVisibility::Visible : EVisibility::Collapsed; })
				[ Button(LOCTEXT("Remove", "Remove"), FOnClicked::CreateSP(this, &SZoomiesMenu::RemoveKey)) ]
			]
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 24, 0, 0)
		[ Words(LOCTEXT("Keys", "Mouse to steer, W to fly, Shift to go faster, Space and C for up and down, X to stop, G for the parachute, F for laser eyes, P for this menu"), 11, 0.6f) ]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 20, 0, 0)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().Padding(0, 0, 8, 0)
			[
				SNew(SBox).Visibility(bCanResume ? EVisibility::Visible : EVisibility::Collapsed)
				[ Button(LOCTEXT("Resume", "Keep flying"), FOnClicked::CreateLambda([this] { OnResume.ExecuteIfBound(); return FReply::Handled(); }), true) ]
			]
			+ SHorizontalBox::Slot().AutoWidth().Padding(0, 0, 8, 0)
			[
				Button(MusicLabel, FOnClicked::CreateLambda([Music]
				{
					if (Music.IsValid()) Music->SetSwitchedOn(!Music->IsSwitchedOn());
					return FReply::Handled();
				}))
			]
			+ SHorizontalBox::Slot().AutoWidth().Padding(0, 0, 8, 0)
			[
				Button(TAttribute<FText>::CreateLambda([Quest] { return Quest.IsValid() ? Quest->GetButton() : FText::GetEmpty(); }), FOnClicked::CreateLambda([this, Quest]
				{
					if (Quest.IsValid()) Note = Quest->PressButton();
					return FReply::Handled();
				}))
			]
			+ SHorizontalBox::Slot().AutoWidth()
			[ Button(LOCTEXT("Quit", "Quit"), FOnClicked::CreateLambda([OnQuit] { OnQuit.ExecuteIfBound(); return FReply::Handled(); })) ]
		];

	ChildSlot.HAlign(HAlign_Left).VAlign(VAlign_Center).Padding(56, 24)
	[
		SNew(SBox).WidthOverride(520.0f)
		[ SNew(SBorder).BorderImage(&Panel).Padding(FMargin(34, 28))[ Column ] ]
	];
}

TSharedRef<SWidget> SZoomiesMenu::Button(const TAttribute<FText>& Label, FOnClicked OnClicked, bool bStrong)
{
	return SNew(SButton).ButtonStyle(bStrong ? &Strong : &Quiet).OnClicked(OnClicked)
		[ SNew(STextBlock).Text(Label).Font(FCoreStyle::GetDefaultFontStyle("Bold", 13)).ColorAndOpacity(FLinearColor::White) ];
}

FReply SZoomiesMenu::OnKeyDown(const FGeometry& Geometry, const FKeyEvent& Event)
{
	if (bCanResume && !Event.IsRepeat() && (Event.GetKey() == EKeys::Escape || Event.GetKey() == EKeys::P))
	{
		OnResume.ExecuteIfBound();
		return FReply::Handled();
	}
	return SCompoundWidget::OnKeyDown(Geometry, Event);
}

void SZoomiesMenu::Pick(const FPlace& Place)
{
	Note = LOCTEXT("Finding", "Finding the ground there…");
	// May close this menu.
	OnPlace.ExecuteIfBound(Place);
}

void SZoomiesMenu::Search()
{
	if (bSearching) return;
	bSearching = true;
	Note = FText::GetEmpty();
	const TWeakPtr<SZoomiesMenu> Weak = SharedThis(this);
	PlaceSearch::Find(PlaceBox->GetText().ToString(), [Weak](TOptional<FPlace> Place, const FString& Why)
	{
		const TSharedPtr<SZoomiesMenu> Menu = Weak.Pin();
		if (!Menu) return;
		Menu->bSearching = false;
		Menu->Note = FText::FromString(Why);
		if (Place) Menu->Pick(*Place);
	});
}

FReply SZoomiesMenu::SaveKey()
{
	const FString Key = KeyBox->GetText().ToString().TrimStartAndEnd();
	if (!GoogleKey::LooksRight(Key))
	{
		Note = LOCTEXT("OddKey", "That doesn't look like a Google Maps key. It is one long word of letters, numbers, - and _.");
		return FReply::Handled();
	}
	if (!GoogleKey::Save(Key))
	{
		Note = LOCTEXT("NotSaved", "The key could not be saved on this Mac.");
		return FReply::Handled();
	}
	bHasKey = true;
	Note = FText::GetEmpty();
	KeyBox->SetText(FText::GetEmpty());
	OnKeyChanged.ExecuteIfBound();
	return FReply::Handled();
}

FReply SZoomiesMenu::RemoveKey()
{
	bHasKey = !GoogleKey::Remove();
	OnKeyChanged.ExecuteIfBound();
	return FReply::Handled();
}

FText SZoomiesMenu::Message() const
{
	if (bSearching) return LOCTEXT("Searching", "Searching…");
	return Note.IsEmpty() ? Trouble.Get() : Note;
}

#undef LOCTEXT_NAMESPACE
