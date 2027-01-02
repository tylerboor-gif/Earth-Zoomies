#include "SZoomiesScreens.h"

#include "Brushes/SlateDynamicImageBrush.h"
#include "Brushes/SlateNoResource.h"
#include "Brushes/SlateRoundedBoxBrush.h"
#include "Framework/Application/SlateApplication.h"
#include "InputCoreTypes.h"
#include "Misc/Paths.h"
#include "Styling/CoreStyle.h"
#include "Widgets/Images/SImage.h"
#include "Widgets/Input/SCheckBox.h"
#include "Widgets/Input/SEditableTextBox.h"
#include "Widgets/Input/SSlider.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/Layout/SScaleBox.h"
#include "Widgets/Layout/SScrollBox.h"
#include "Widgets/Layout/SWrapBox.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SLeafWidget.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"
#include "ZoomiesLook.h"

#define LOCTEXT_NAMESPACE "ZoomiesScreens"

using namespace ZoomiesParts;

namespace
{
	/** Where every page begins, from the left. */
	constexpr float LeftEdge = 112.0f;
	constexpr float WelcomeWidth = 704.0f;

	const FZoomiesLook& L() { return FZoomiesLook::Get(); }

	/** The place somebody points at, on the globe behind the words. */
	class SZoomiesGlobeMark : public SLeafWidget
	{
	public:
		SLATE_BEGIN_ARGS(SZoomiesGlobeMark) {}
			SLATE_ARGUMENT(TFunction<bool(FText&, FVector2f&)>, Where)
		SLATE_END_ARGS()

		void Construct(const FArguments& Args)
		{
			Where = Args._Where;
			SetCanTick(false);
			SetVisibility(EVisibility::HitTestInvisible);
		}
		virtual FVector2D ComputeDesiredSize(float) const override { return FVector2D::ZeroVector; }
		virtual bool ComputeVolatility() const override { return true; }
		virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect&, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool) const override
		{
			FText Name;
			FVector2f At;
			if (!Where(Name, At)) return Layer;
			const FVector2f Size = Geometry.GetLocalSize();
			const FVector2f Middle(Size.X * 0.5f + At.X * Size.Y * 0.5f, Size.Y * 0.5f - At.Y * Size.Y * 0.5f);
			const float Alpha = Style.GetColorAndOpacityTint().A;
			const FVector2f Ring(18, 18);
			FSlateDrawElement::MakeBox(Out, Layer + 1, Geometry.ToPaintGeometry(Ring, FSlateLayoutTransform(Middle - Ring * 0.5f)), &L().Marker, ESlateDrawEffect::None, L().Marker.GetTint(Style).CopyWithNewOpacity(0.35f * Alpha));
			const FVector2f Beside = Middle + FVector2f(20, -15);
			FLinearColor Shade = L().Night, Ink = L().Paper;
			Shade.A = 0.8f * Alpha;
			Ink.A = Alpha;
			FSlateDrawElement::MakeText(Out, Layer + 2, Geometry.ToPaintGeometry(Size, FSlateLayoutTransform(Beside + FVector2f(1, 2))), Name, L().Bold(22), ESlateDrawEffect::None, Shade);
			FSlateDrawElement::MakeText(Out, Layer + 3, Geometry.ToPaintGeometry(Size, FSlateLayoutTransform(Beside)), Name, L().Bold(22), ESlateDrawEffect::None, Ink);
			return Layer + 3;
		}

	private:
		TFunction<bool(FText&, FVector2f&)> Where;
	};

	/** Slate's own is too faint to read on a picture. */
	TSharedRef<SWidget> FieldHint(const TAttribute<FText>& Words, const TSharedPtr<SEditableTextBox>& Box)
	{
		const TWeakPtr<SEditableTextBox> Weak = Box;
		return SNew(STextBlock).Text(Words).Font(L().Medium(22)).ColorAndOpacity(L().Muted.CopyWithNewOpacity(0.75f))
			.Visibility_Lambda([Weak] { return Weak.IsValid() && Weak.Pin()->GetText().IsEmpty() ? EVisibility::HitTestInvisible : EVisibility::Hidden; });
	}

	/** Dark on the left, clear on the right, so that words can be read. */
	class SZoomiesShade : public SLeafWidget
	{
	public:
		SLATE_BEGIN_ARGS(SZoomiesShade) {}
			/** How much of the width it takes. */
			SLATE_ARGUMENT(TFunction<float()>, Share)
			SLATE_ARGUMENT(TArray<float>, Alphas)
			SLATE_ARGUMENT(TFunction<float()>, Strength)
		SLATE_END_ARGS()

		void Construct(const FArguments& Args)
		{
			Share = Args._Share;
			Alphas = Args._Alphas;
			Strength = Args._Strength;
			SetCanTick(false);
			SetVisibility(EVisibility::HitTestInvisible);
		}
		virtual FVector2D ComputeDesiredSize(float) const override { return FVector2D::ZeroVector; }
		virtual bool ComputeVolatility() const override { return true; }
		virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect&, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool) const override
		{
			const float All = Strength() * Style.GetColorAndOpacityTint().A;
			if (All <= 0.0f) return Layer;
			const FVector2f Size(Geometry.GetLocalSize().X * Share(), Geometry.GetLocalSize().Y);
			TArray<FSlateGradientStop> Stops;
			for (int32 Index = 0; Index < Alphas.Num(); ++Index)
			{
				FLinearColor Colour = L().Night;
				Colour.A = Alphas[Index] * All;
				Stops.Emplace(FVector2f(Size.X * Index / (Alphas.Num() - 1), 0), Colour);
			}
			FSlateDrawElement::MakeGradient(Out, Layer, Geometry.ToPaintGeometry(Size, FSlateLayoutTransform()), Stops, Orient_Vertical);
			return Layer;
		}

	private:
		TFunction<float()> Share;
		TArray<float> Alphas;
		TFunction<float()> Strength;
	};
}

void SZoomiesScreens::Construct(const FArguments& Args, TSharedRef<IZoomiesScreensHost> InHost)
{
	Host = InHost;
	Pages = { Args._Start };
	CloseKey = Args._CloseKey;
	Opening = FCurveSequence(0.0f, 0.18f, ECurveEaseFunction::QuadOut);

	const TSharedRef<SOverlay> All = SNew(SOverlay);
	if (Args._Start == EZoomiesPage::Welcome)
	{
		All->AddSlot()[ SNew(SImage).Image(FCoreStyle::Get().GetBrush("WhiteBrush")).ColorAndOpacity(L().Night).Visibility_Lambda([this] { return Host->GetGlobe() ? EVisibility::HitTestInvisible : EVisibility::Hidden; }) ];
		All->AddSlot()[ SNew(SImage).Visibility(EVisibility::HitTestInvisible).Image_Lambda([this] { return Host->GetGlobe(); }) ];
		All->AddSlot()
		[
			SNew(SZoomiesShade).Share([this] { return ShadeShare; }).Alphas({ 0.92f, 0.80f, 0.52f, 0.20f, 0.0f }).Strength([this] { return ShadeStrength; })
		];
		All->AddSlot()
		[
			SNew(SZoomiesGlobeMark).Where([this](FText& Name, FVector2f& At)
			{
				if (!Marked || !Host->GetGlobe()) return false;
				double X, Y;
				if (!Planet.Get().Project(Marked->Lat, Marked->Lon, X, Y)) return false;
				Name = Marked->Name;
				At = FVector2f(X, Y);
				return true;
			})
		];
	}
	else if (Args._Start != EZoomiesPage::Places)
	{
		// The game stays in sight on the right, so that a change in the settings shows at once.
		All->AddSlot()
		[
			SNew(SZoomiesShade).Share([this] { return ShadeShare; }).Alphas({ 0.96f, 0.92f, 0.80f, 0.45f, 0.0f }).Strength([this] { return ShadeStrength; })
		];
	}
	All->AddSlot()[ SAssignNew(Holder, SBox) ];
	ChildSlot[ All ];
	Fill();
}

void SZoomiesScreens::Show(EZoomiesPage Page, bool bOnTop)
{
	if (PlaceBox) Remembered = PlaceBox->GetText().ToString();
	if (!bOnTop) Pages.Reset();
	Pages.Add(Page);
	Fill();
}

void SZoomiesScreens::Back()
{
	if (Pages.Num() > 1)
	{
		Pages.Pop();
		Fill();
	}
	else if (!IsWelcome()) Host->Resume();
}

void SZoomiesScreens::Fill()
{
	Note = FText::GetEmpty();
	Listening = INDEX_NONE;
	bKeySaved = false;
	PlaceBox.Reset();
	KeyBox.Reset();
	FirstFocus.Reset();
	Marked.Reset();
	Planet.PointAway();
	const auto Make = [this]
	{
		switch (GetPage())
		{
		case EZoomiesPage::Pause: return MakePause();
		case EZoomiesPage::Places: return MakePlaces();
		case EZoomiesPage::Settings: return MakeSettings();
		case EZoomiesPage::Controls: return MakeControls();
		case EZoomiesPage::Google: return MakeGoogle();
		case EZoomiesPage::Credits: return MakeCredits();
		case EZoomiesPage::Quest: return MakeQuest();
		default: return MakeWelcome();
		}
	};
	const TSharedRef<SWidget> Page = Make();
	Page->SetRenderOpacity(0.0f);
	Holder->SetContent(Page);
	Opening.Play(AsShared());
	// After a click the old button is gone. Without a new home for the focus, Escape would reach nobody.
	if (FSlateApplication::IsInitialized())
	{
		const TWeakPtr<SWidget> Weak = AsShared();
		RegisterActiveTimer(0.0f, FWidgetActiveTimerDelegate::CreateLambda([this, Weak](double, float)
		{
			if (Weak.IsValid() && !HasFocusedDescendants()) FSlateApplication::Get().SetAllUserFocus(FirstFocus ? FirstFocus : AsShared().ToSharedPtr());
			return EActiveTimerReturnType::Stop;
		}));
	}
}

void SZoomiesScreens::Tick(const FGeometry& Geometry, double Time, float Seconds)
{
	SCompoundWidget::Tick(Geometry, Time, Seconds);
	if (Holder->GetChildren()->Num() > 0)
	{
		const TSharedRef<SWidget> Page = Holder->GetChildren()->GetChildAt(0);
		const float Open = Opening.GetLerp();
		Page->SetRenderOpacity(Open);
		Page->SetRenderTransform(FSlateRenderTransform(FVector2f((1.0f - Open) * -14.0f, 0.0f)));
	}
	// Pages with long lines need a calmer ground than the welcome page.
	const bool bHero = GetPage() == EZoomiesPage::Welcome;
	ShadeStrength = FMath::FInterpTo(ShadeStrength, bDived ? 0.6f : 1.0f, Seconds, 6.0f);
	const float Share = bHero ? 0.62f : GetPage() == EZoomiesPage::Pause ? 0.8f : GetPage() == EZoomiesPage::Controls ? 1.4f : 1.1f;
	const FVector2f Size = Geometry.GetLocalSize();
	// The words take the same width in a narrow window, and so more of it.
	ShadeShare = FMath::FInterpTo(ShadeShare, Share * FMath::Clamp(1.6f * Size.Y / FMath::Max(Size.X, 1.0f), 0.7f, 2.0f), Seconds, 9.0f);
	if (IsWelcome() && Size.Y > 1.0f)
	{
		Aspect = Size.X / Size.Y;
		Planet.Tick(Seconds, Aspect);
		Host->ShowGlobe(Planet.Get(), Aspect);
	}
}

void SZoomiesScreens::Dive(double Lat, double Lon)
{
	if (bDived) return;
	bDived = true;
	Planet.Dive(Lat, Lon);
	Holder->SetContent(
		SNew(SBox).HAlign(HAlign_Left).VAlign(VAlign_Bottom).Padding(LeftEdge, 0, 0, 84)
		[
			SNew(SBox).WidthOverride(WelcomeWidth)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()[ Text(TAttribute<FText>::CreateLambda([this] { return Host->GetTrip().Place.ToUpper(); }), L().Big(84, -10), L().Paper, true) ]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 14, 0, 14)[ Progress(TAttribute<float>::CreateLambda([this] { return Host->GetTrip().Progress; })) ]
				+ SVerticalBox::Slot().AutoHeight()[ Text(TAttribute<FText>::CreateLambda([this] { return Host->GetTrip().Line; }), L().Medium(20), L().Paper, true) ]
			]
		]);
}

FSimpleDelegate SZoomiesScreens::Open(EZoomiesPage Page)
{
	return FSimpleDelegate::CreateSPLambda(this, [this, Page] { Show(Page); });
}

TSharedRef<SWidget> SZoomiesScreens::Words(const FText& Text, float Pixels, const FLinearColor& Colour)
{
	return ZoomiesParts::Text(Text, L().Body(Pixels), Colour, true);
}

// ---- Places

TSharedRef<SWidget> SZoomiesScreens::PlaceBar(float Height)
{
	const TSharedRef<SWidget> Bar = SNew(SBox).HeightOverride(Height)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(0, 0, 8, 0)
			[
				SNew(SOverlay)
				+ SOverlay::Slot()
				[
					SAssignNew(PlaceBox, SEditableTextBox)
					.Style(&L().FieldStyle).Font(L().Medium(22)).Padding(FMargin(20, Height * 0.5f - 16.0f))
					.Text(FText::FromString(Remembered))
					.SelectAllTextWhenFocused(true)
					.OnTextCommitted_Lambda([this](const FText&, ETextCommit::Type How) { if (How == ETextCommit::OnEnter) Search(); })
				]
				+ SOverlay::Slot().VAlign(VAlign_Center).Padding(22, 0, 0, 0)[ FieldHint(LOCTEXT("PlaceHint", "Your address, or any place on Earth"), PlaceBox) ]
			]
			+ SHorizontalBox::Slot().AutoWidth()
			[ StrongButton(LOCTEXT("Drop", "Drop in"), FSimpleDelegate::CreateSP(this, &SZoomiesScreens::Search), true) ]
		];
	FirstFocus = PlaceBox;
	return Bar;
}

TSharedRef<SWidget> SZoomiesScreens::SpotButton(const FZoomiesScreenSpot& Spot)
{
	const TSharedRef<SZoomiesButton> Button = SNew(SZoomiesButton).ContentPadding(0).ButtonStyle(&L().Bare)
		.OnClicked_Lambda([this, Spot] { Pick(Spot); return FReply::Handled(); })
		.OnHovered_Lambda([this, Spot] { PointAt(Spot); })
		.OnUnhovered_Lambda([this] { Marked.Reset(); Planet.PointAway(); });
	const TWeakPtr<SZoomiesButton> Weak = Button;
	const auto IsLit = [Weak] { return Weak.IsValid() && Weak.Pin()->IsLit(); };
	Button->SetContent(SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight()
		[ SNew(STextBlock).Text(Spot.Name).Font(L().Medium(19)).ColorAndOpacity_Lambda([IsLit] { return FSlateColor(IsLit() ? L().Lime : L().Paper); }) ]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 2, 0, 0)
		[ SNew(SBox).HeightOverride(2.0f)[ SNew(SImage).Image_Lambda([IsLit] { return IsLit() ? &L().LimeBar : &L().LineBar; }) ] ]);
	return Button;
}

TSharedRef<SWidget> SZoomiesScreens::SpotRow()
{
	const TSharedRef<SWrapBox> Row = SNew(SWrapBox).UseAllottedSize(true).InnerSlotPadding(FVector2D(20, 6));
	for (const FZoomiesScreenSpot& Spot : Host->GetSpots()) Row->AddSlot()[ SpotButton(Spot) ];
	return Row;
}

TSharedRef<SWidget> SZoomiesScreens::FeaturedCard(const FZoomiesScreenSpot& Spot)
{
	const TSharedRef<SHorizontalBox> Inside = SNew(SHorizontalBox);
	if (!Spot.Picture.IsEmpty() && FPaths::FileExists(Spot.Picture))
	{
		const TSharedRef<FSlateBrush> Picture = MakeShared<FSlateDynamicImageBrush>(FName(*Spot.Picture), FVector2D(320, 180));
		Pictures.Add(Picture);
		Inside->AddSlot().AutoWidth().Padding(-22, -14, 22, -14)
		[ SNew(SBox).WidthOverride(196.0f).HeightOverride(110.0f)[ SNew(SImage).Image(&Picture.Get()) ] ];
	}
	Inside->AddSlot().FillWidth(1.0f).VAlign(VAlign_Center)
	[
		SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight()[ Text(Spot.Name, L().Bold(21), L().Paper) ]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 3, 0, 0)[ Words(Spot.Line, 17, L().Muted) ]
	];
	Inside->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(16, 0, 4, 0)[ Text(INVTEXT("\u2197"), L().Bold(26), L().Lime) ];
	return SNew(SZoomiesButton).ContentPadding(0).ButtonStyle(&L().Card).HAlign(HAlign_Fill).VAlign(VAlign_Center)
		.OnClicked_Lambda([this, Spot] { Pick(Spot); return FReply::Handled(); })
		.OnHovered_Lambda([this, Spot] { PointAt(Spot); })
		.OnUnhovered_Lambda([this] { Marked.Reset(); Planet.PointAway(); })
		[ Inside ];
}

void SZoomiesScreens::PointAt(const FZoomiesScreenSpot& Spot)
{
	Marked = Spot;
	Planet.PointAt(Spot.Lat, Spot.Lon);
}

void SZoomiesScreens::Pick(const FZoomiesScreenSpot& Spot)
{
	if (bDived) return;
	if (IsWelcome()) Marked = Spot;
	// May close this screen.
	Host->Go(Spot);
}

void SZoomiesScreens::Search()
{
	if (bSearching || !PlaceBox) return;
	const FString Asked = PlaceBox->GetText().ToString().TrimStartAndEnd();
	if (Asked.IsEmpty())
	{
		Note = LOCTEXT("Nothing", "Type an address or the name of a place first.");
		FSlateApplication::Get().SetAllUserFocus(PlaceBox);
		return;
	}
	bSearching = true;
	Note = FText::GetEmpty();
	const TWeakPtr<SZoomiesScreens> Weak = SharedThis(this);
	Host->Find(Asked, [Weak](TOptional<FZoomiesScreenSpot> Spot, const FText& Why)
	{
		const TSharedPtr<SZoomiesScreens> Self = Weak.Pin();
		if (!Self) return;
		Self->bSearching = false;
		Self->Note = Why;
		if (Spot) Self->Pick(*Spot);
	});
}

TSharedRef<SWidget> SZoomiesScreens::NoteLine()
{
	const auto Now = [this]
	{
		if (bSearching) return LOCTEXT("Searching", "Looking for it…");
		return Note.IsEmpty() ? Host->GetTrouble() : Note;
	};
	return SNew(STextBlock).AutoWrapText(true).Font(L().Medium(18)).ColorAndOpacity(L().Warm)
		.Text_Lambda(Now).Visibility_Lambda([Now] { return Now().IsEmpty() ? EVisibility::Collapsed : EVisibility::HitTestInvisible; });
}

// ---- Pages

TSharedRef<SWidget> SZoomiesScreens::MakeWelcome()
{
	const TSharedRef<SVerticalBox> Column = SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Left)
		[
			SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight().Padding(-5, -46, 0, -48)[ Text(LOCTEXT("Earth", "EARTH"), L().Big(240, -25), L().Paper) ]
			+ SVerticalBox::Slot().AutoHeight().Padding(-3, -48, 0, -46)[ Text(LOCTEXT("Zoomies", "ZOOMIES"), L().Big(240, -25), L().Lime) ]
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(2, 26, 0, 26)
		[ Text(LOCTEXT("Lead", "Fly anywhere on the real Earth, and crash-test every rooftop."), L().Medium(22), L().Paper) ]
		+ SVerticalBox::Slot().AutoHeight()[ PlaceBar(66) ]
		+ SVerticalBox::Slot().AutoHeight().Padding(2, 10, 0, 0)[ NoteLine() ]
		+ SVerticalBox::Slot().AutoHeight().Padding(2, 12, 0, 0)[ SpotRow() ];
	if (const TOptional<FZoomiesScreenSpot> Featured = Host->GetFeatured())
	{
		Column->AddSlot().AutoHeight().Padding(0, 20, 0, 0)[ FeaturedCard(*Featured) ];
	}

	const TSharedRef<SHorizontalBox> Foot = SNew(SHorizontalBox);
	const auto Link = [this, &Foot](const TAttribute<FText>& Name, FSimpleDelegate Do)
	{
		Foot->AddSlot().AutoWidth().Padding(0, 0, 34, 0)[ BareButton(Name, L().Medium(19), L().Paper, Do) ];
	};
	Link(LOCTEXT("Settings", "Settings"), Open(EZoomiesPage::Settings));
	Link(LOCTEXT("Controls", "Controls"), Open(EZoomiesPage::Controls));
	Link(TAttribute<FText>::CreateLambda([this] { return Host->HasGoogleKey() ? LOCTEXT("GoogleOn", "Google 3D: on") : LOCTEXT("GoogleOff", "Add a Google Maps key"); }), Open(EZoomiesPage::Google));
	Link(TAttribute<FText>::CreateLambda([this] { return Host->IsMusicOn() ? LOCTEXT("MusicOn", "Music: on") : LOCTEXT("MusicOff", "Music: off"); }),
		FSimpleDelegate::CreateLambda([this] { Host->SetMusicOn(!Host->IsMusicOn()); }));
	Link(LOCTEXT("Credits", "Credits"), Open(EZoomiesPage::Credits));
	Link(LOCTEXT("Quit", "Quit"), FSimpleDelegate::CreateLambda([this] { Host->Quit(); }));

	return SNew(SOverlay)
		+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Center).Padding(LeftEdge, 24, 0, 96)
		[
			// Shrinks as a whole in a window that is low for its width.
			SNew(SScaleBox).Stretch(EStretch::ScaleToFit).StretchDirection(EStretchDirection::DownOnly).HAlign(HAlign_Left)
			[ SNew(SBox).WidthOverride(WelcomeWidth)[ Column ] ]
		]
		+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Bottom).Padding(LeftEdge + 2, 0, 0, 40)[ Foot ];
}

TSharedRef<SWidget> SZoomiesScreens::MakePause()
{
	const TSharedRef<SVerticalBox> List = SNew(SVerticalBox);
	const auto Entry = [&List](const FText& Name, FSimpleDelegate Do)
	{
		const TSharedRef<SWidget> Button = BareButton(Name, L().Big(50), L().Paper, Do);
		// One line is lit at a time, whether by the mouse or by the arrow keys.
		const TWeakPtr<SWidget> Weak = Button;
		StaticCastSharedRef<SZoomiesButton>(Button)->SetOnHovered(FSimpleDelegate::CreateLambda([Weak] { FSlateApplication::Get().SetAllUserFocus(Weak.Pin(), EFocusCause::SetDirectly); }));
		List->AddSlot().AutoHeight().HAlign(HAlign_Left)[ Button ];
		return Button;
	};
	const FText Where = Host->GetWhere();
	const TSharedRef<SWidget> First = Entry(LOCTEXT("Resume", "Keep flying"), FSimpleDelegate::CreateLambda([this] { Host->Resume(); }));
	Entry(LOCTEXT("Elsewhere", "Go somewhere else"), Open(EZoomiesPage::Places));
	if (Host->GetQuest()) Entry(LOCTEXT("Quest", "Quest"), Open(EZoomiesPage::Quest));
	Entry(LOCTEXT("Settings", "Settings"), Open(EZoomiesPage::Settings));
	Entry(LOCTEXT("Controls", "Controls"), Open(EZoomiesPage::Controls));
	Entry(LOCTEXT("Google", "Google 3D"), Open(EZoomiesPage::Google));
	Entry(LOCTEXT("Credits", "Credits"), Open(EZoomiesPage::Credits));
	Entry(LOCTEXT("Quit", "Quit"), FSimpleDelegate::CreateLambda([this] { Host->Quit(); }));
	FirstFocus = First;

	return SNew(SBox).HAlign(HAlign_Left).VAlign(VAlign_Center).Padding(LeftEdge, 24, 24, 24)
		[
			SNew(SBox).MaxDesiredWidth(760.0f)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()[ Text(LOCTEXT("Paused", "Paused"), L().Medium(22), L().Muted) ]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 30)[ Text(Where.IsEmpty() ? LOCTEXT("Title", "EARTH ZOOMIES") : Where.ToUpper(), L().Big(Where.ToString().Len() < 20 ? 96 : Where.ToString().Len() < 40 ? 64 : 46, -10), L().Paper, true) ]
				+ SVerticalBox::Slot().AutoHeight()[ List ]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 14, 0, 0)[ NoteLine() ]
			]
		];
}

TSharedRef<SWidget> SZoomiesScreens::MakePlaces()
{
	const TSharedRef<SVerticalBox> Column = SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 16)
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)[ Text(LOCTEXT("WhereTo", "Where to?"), L().Big(44), L().Paper) ]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
			[ BareButton(Pages.Num() > 1 ? LOCTEXT("Back", "Back") : LOCTEXT("Close", "Close"), L().Medium(18), L().Muted, FSimpleDelegate::CreateSP(this, &SZoomiesScreens::Back)) ]
		]
		+ SVerticalBox::Slot().AutoHeight()[ PlaceBar(60) ]
		+ SVerticalBox::Slot().AutoHeight().Padding(2, 10, 0, 0)[ NoteLine() ]
		+ SVerticalBox::Slot().AutoHeight().Padding(2, 12, 0, 0)[ SpotRow() ];
	if (const TOptional<FZoomiesScreenSpot> Featured = Host->GetFeatured())
	{
		Column->AddSlot().AutoHeight().Padding(0, 20, 0, 0)[ FeaturedCard(*Featured) ];
	}
	// In flight it hangs over the running game, small, out of the way of the flyer in the middle.
	const bool bInFlight = Pages[0] == EZoomiesPage::Places;
	return SNew(SBox).HAlign(bInFlight ? HAlign_Center : HAlign_Left).VAlign(bInFlight ? VAlign_Top : VAlign_Center)
		.Padding(bInFlight ? FMargin(24, 40, 24, 24) : FMargin(LeftEdge, 24, 24, 24))
		[
			SNew(SBox).WidthOverride(bInFlight ? 780.0f : 720.0f)
			[
				SNew(SBorder).BorderImage(bInFlight ? &L().PanelBrush : FStyleDefaults::GetNoBrush()).Padding(bInFlight ? FMargin(30, 20, 30, 28) : FMargin(0))
				[ Column ]
			]
		];
}

TSharedRef<SWidget> SZoomiesScreens::Sheet(const FText& Title, float Width, TSharedRef<SWidget> Body, TSharedPtr<SWidget> Foot)
{
	const TSharedRef<SWidget> BackButton = BareButton(LOCTEXT("BackArrow", "\u2190  Back"), L().Medium(20), L().Muted, FSimpleDelegate::CreateSP(this, &SZoomiesScreens::Back));
	FirstFocus = BackButton;
	return SNew(SBox).HAlign(HAlign_Left).Padding(LeftEdge, 56, 24, 0)
		[
			SNew(SBox).WidthOverride(Width)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Left)[ BackButton ]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 18)
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().FillWidth(1.0f)[ Text(Title.ToUpper(), L().Big(92, -10), L().Paper) ]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Bottom).Padding(0, 0, 18, 14)[ Foot ? Foot.ToSharedRef() : SNullWidget::NullWidget ]
				]
				// Room on the left for the light behind a line, which would be cut off.
				+ SVerticalBox::Slot().FillHeight(1.0f).Padding(-12, 0, 0, 0)
				[
					SNew(SScrollBox).ScrollBarStyle(&L().ScrollBar).ScrollBarThickness(FVector2D(6, 6)).ScrollBarPadding(FMargin(12, 0, 0, 0))
					+ SScrollBox::Slot().Padding(12, 0, 0, 56)[ Body ]
				]
			]
		];
}

TSharedRef<SWidget> SZoomiesScreens::SettingRow(int32 Index)
{
	const FZoomiesSettingRow& Row = Settings[Index];
	const auto Get = Row.Get;
	const auto Set = Row.Set;
	TSharedPtr<SWidget> Control;
	if (Row.Kind == FZoomiesSettingRow::EKind::Switch)
	{
		static FCheckBoxStyle Plain = FCheckBoxStyle().SetCheckBoxType(ESlateCheckBoxType::ToggleButton)
			.SetUncheckedImage(FSlateNoResource()).SetUncheckedHoveredImage(FSlateNoResource()).SetUncheckedPressedImage(FSlateNoResource())
			.SetCheckedImage(FSlateNoResource()).SetCheckedHoveredImage(FSlateNoResource()).SetCheckedPressedImage(FSlateNoResource());
		class SZoomiesSwitch : public SCheckBox
		{
		public:
			virtual const FSlateBrush* GetFocusBrush() const override { return &L().Focus; }
		};
		const auto IsOn = [Get] { return Get() > 0.5f; };
		Control = SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 14, 0)
			[ Text(TAttribute<FText>::CreateLambda([IsOn] { return IsOn() ? LOCTEXT("On", "On") : LOCTEXT("Off", "Off"); }), L().Medium(18), L().Muted) ]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
			[
				SNew(SZoomiesSwitch).Style(&Plain)
				.IsChecked_Lambda([IsOn] { return IsOn() ? ECheckBoxState::Checked : ECheckBoxState::Unchecked; })
				.OnCheckStateChanged_Lambda([Set](ECheckBoxState State) { Set(State == ECheckBoxState::Checked ? 1.0f : 0.0f); })
				[
					SNew(SOverlay)
					+ SOverlay::Slot()[ SNew(SImage).Image_Lambda([IsOn] { return IsOn() ? &L().SwitchOn : &L().SwitchOff; }) ]
					+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Center).Padding(4, 0)
					[
						SNew(SImage).Image_Lambda([IsOn] { return IsOn() ? &L().Knob : &L().KnobOff; })
						.RenderTransform_Lambda([IsOn]() -> TOptional<FSlateRenderTransform> { return FSlateRenderTransform(FVector2f(IsOn() ? 22.0f : 0.0f, 0.0f)); })
					]
				]
			];
	}
	else if (Row.Kind == FZoomiesSettingRow::EKind::Slider)
	{
		const float Min = Row.Min, Max = Row.Max, Step = Row.Step;
		const auto Say = Row.Say;
		Control = SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 16, 0)
			[ Text(TAttribute<FText>::CreateLambda([Get, Say] { return Say(Get()); }), L().Medium(18), L().Muted) ]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
			[
				SNew(SBox).WidthOverride(230.0f).HeightOverride(28.0f)
				[
					SNew(SSlider).Style(&L().Slider).MinValue(Min).MaxValue(Max).StepSize(Step).MouseUsesStep(true).RequiresControllerLock(false)
					.Value_Lambda([Get] { return Get(); })
					.OnValueChanged_Lambda([Set, Min, Step](float Value) { Set(Min + FMath::RoundToFloat((Value - Min) / Step) * Step); })
				]
			];
	}
	else if (Row.Kind == FZoomiesSettingRow::EKind::Button)
	{
		const auto Say = Row.Say;
		Control = QuietButton(TAttribute<FText>::CreateLambda([Say] { return Say(0.0f); }), FSimpleDelegate::CreateLambda([Set] { Set(1.0f); }));
	}
	else
	{
		// All choices in sight, instead of a list that opens.
		const TSharedRef<SHorizontalBox> Choices = SNew(SHorizontalBox);
		for (int32 Choice = 0; Choice < Row.Choices.Num(); ++Choice)
		{
			const auto IsIt = [Get, Choice] { return FMath::RoundToInt(Get()) == Choice; };
			Choices->AddSlot().AutoWidth().Padding(Choice > 0 ? 22 : 0, 0, 0, 0)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()[ BareButton(Row.Choices[Choice], L().Medium(18), L().Muted, FSimpleDelegate::CreateLambda([Set, Choice] { Set(Choice); })) ]
				+ SVerticalBox::Slot().AutoHeight()
				[ SNew(SBox).HeightOverride(3.0f)[ SNew(SImage).Image(&L().LimeBar).Visibility_Lambda([IsIt] { return IsIt() ? EVisibility::HitTestInvisible : EVisibility::Hidden; }) ] ]
			];
		}
		Control = Choices;
	}

	const auto Works = Row.Works;
	const TSharedRef<SVerticalBox> Title = SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight()[ Text(Row.Title, L().Medium(21), L().Paper) ];
	if (Row.HelpNow) Title->AddSlot().AutoHeight().Padding(0, 2, 0, 0)[ Text(TAttribute<FText>::CreateLambda(Row.HelpNow), L().Body(17), L().Muted, true) ];
	else if (!Row.Help.IsEmpty()) Title->AddSlot().AutoHeight().Padding(0, 2, 0, 0)[ Words(Row.Help, 17, L().Muted) ];
	return SNew(SBox).Padding(FMargin(0, 11))
		.IsEnabled_Lambda([Works] { return !Works || Works(); })
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center).Padding(0, 0, 32, 0)[ Title ]
			+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ Control.ToSharedRef() ]
		];
}

TSharedRef<SWidget> SZoomiesScreens::MakeSettings()
{
	Settings = Host->GetSettings();
	const TSharedRef<SVerticalBox> List = SNew(SVerticalBox);
	FText Group;
	for (int32 Index = 0; Index < Settings.Num(); ++Index)
	{
		if (!Settings[Index].Group.EqualTo(Group))
		{
			Group = Settings[Index].Group;
			List->AddSlot().AutoHeight().Padding(0, Index > 0 ? 30 : 6, 0, 4)[ Text(Group, L().Big(38), L().Lime) ];
		}
		else List->AddSlot().AutoHeight()[ SNew(SBox).HeightOverride(1.5f)[ SNew(SImage).Image(&L().LineBar) ] ];
		List->AddSlot().AutoHeight()[ SettingRow(Index) ];
	}
	return Sheet(LOCTEXT("Settings", "Settings"), 800, List,
		BareButton(LOCTEXT("ResetSettings", "Reset all"), L().Medium(18), L().Muted, FSimpleDelegate::CreateLambda([this] { Host->ResetSettings(); })));
}

void SZoomiesScreens::Listen(int32 Control)
{
	const int32 Before = Listening;
	Listening = Control;
	for (const int32 Index : { Before, Control })
	{
		if (!CapHolders.IsValidIndex(Index)) continue;
		CapHolders[Index]->SetContent(Index == Listening ? KeyCap(LOCTEXT("Press", "Press a key"), 17, true) : KeyCaps(Controls[Index].Keys()));
	}
}

void SZoomiesScreens::Hear(const FKey& Key)
{
	const int32 Control = Listening;
	if (Key != EKeys::Escape && Controls.IsValidIndex(Control)) Note = Controls[Control].Change(Key);
	Listen(INDEX_NONE);
	// The key may have been taken from another line.
	for (int32 Index = 0; Index < Controls.Num(); ++Index) CapHolders[Index]->SetContent(KeyCaps(Controls[Index].Keys()));
}

TSharedRef<SWidget> SZoomiesScreens::ControlRow(int32 Index)
{
	const FZoomiesControlRow& Row = Controls[Index];
	const auto Works = Row.Works;
	const TSharedRef<SBox> Caps = SNew(SBox)[ KeyCaps(Row.Keys()) ];
	CapHolders.Add(Caps);
	const TSharedRef<SHorizontalBox> Line = SNew(SHorizontalBox)
		+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center).Padding(0, 0, 16, 0)[ Text(Row.Title, L().Medium(19), L().Paper, true) ]
		+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ Caps ];
	const TSharedRef<SBox> Whole = SNew(SBox).IsEnabled_Lambda([Works] { return !Works || Works(); }).Padding(FMargin(0, 2));
	if (Row.Change)
	{
		static const FButtonStyle Lit = []
		{
			FButtonStyle Style = L().Bare;
			FLinearColor Over = L().Paper;
			Over.A = 0.08f;
			Style.SetHovered(FSlateRoundedBoxBrush(Over, 3.0f)).SetPressed(FSlateRoundedBoxBrush(Over, 3.0f));
			Style.SetNormalPadding(FMargin(10, 5)).SetPressedPadding(FMargin(10, 5));
			return Style;
		}();
		Whole->SetContent(SNew(SZoomiesButton).ContentPadding(0).ButtonStyle(&Lit).HAlign(HAlign_Fill)
			.OnClicked_Lambda([this, Index] { Note = FText::GetEmpty(); Listen(Index); return FReply::Handled(); })[ Line ]);
	}
	else Whole->SetContent(SNew(SBox).Padding(FMargin(10, 5))[ Line ]);
	return Whole;
}

TSharedRef<SWidget> SZoomiesScreens::MakeControls()
{
	Controls = Host->GetControls();
	CapHolders.Reset();
	const TSharedRef<SVerticalBox> Left = SNew(SVerticalBox);
	const TSharedRef<SVerticalBox> Right = SNew(SVerticalBox);
	FText Group;
	bool bFirst = true;
	for (int32 Index = 0; Index < Controls.Num(); ++Index)
	{
		const bool bNew = !Controls[Index].Group.EqualTo(Group);
		// The first group is the longest and fills the left.
		if (bNew && Index > 0) bFirst = false;
		const TSharedRef<SVerticalBox>& Side = bFirst ? Left : Right;
		if (bNew)
		{
			Group = Controls[Index].Group;
			Side->AddSlot().AutoHeight().Padding(10, Side->NumSlots() > 0 ? 26 : 0, 0, 6)[ Text(Group, L().Big(38), L().Lime) ];
		}
		Side->AddSlot().AutoHeight()[ ControlRow(Index) ];
	}
	const TSharedRef<SWidget> Body = SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight().Padding(10, 0, 0, 18)
		[
			SNew(STextBlock).Font(L().Body(19)).AutoWrapText(true)
			.ColorAndOpacity_Lambda([this] { return FSlateColor(Note.IsEmpty() ? L().Muted : L().Warm); })
			.Text_Lambda([this]
			{
				if (Listening != INDEX_NONE) return LOCTEXT("Waiting", "Press the new key, or Esc to keep the old one.");
				return Note.IsEmpty() ? LOCTEXT("HowTo", "Click a line to change its key.") : Note;
			})
		]
		+ SVerticalBox::Slot().AutoHeight()
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(0, 0, 28, 0)[ Left ]
			+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(28, 0, 0, 0)[ Right ]
		];
	return Sheet(LOCTEXT("Controls", "Controls"), 1120, SNew(SBox).Padding(FMargin(-10, 0, 0, 0))[ Body ],
		BareButton(LOCTEXT("ResetKeys", "Reset keys"), L().Medium(18), L().Muted, FSimpleDelegate::CreateSPLambda(this, [this] { Host->ResetControls(); Fill(); })));
}

void SZoomiesScreens::SaveKey()
{
	Note = Host->SaveGoogleKey(KeyBox->GetText().ToString().TrimStartAndEnd());
	bKeySaved = Note.IsEmpty();
	if (bKeySaved) KeyBox->SetText(FText::GetEmpty());
}

TSharedRef<SWidget> SZoomiesScreens::MakeGoogle()
{
	const auto Has = [this] { return Host->HasGoogleKey(); };
	const TSharedRef<SVerticalBox> Body = SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 16)
		[ Words(LOCTEXT("GoogleWith", "With your own Google Maps key you fly over Google's 3D photos of real buildings, trees and streets, so a street you know looks like that street from the air."), 22, L().Paper) ]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 16)
		[ Words(LOCTEXT("GoogleNear", "Close to the ground those photos turn soft, and lasers only leave scorch marks on them."), 20, L().Muted) ]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 30)
		[ Words(LOCTEXT("GoogleWithout", "Without a key you still get real hills, real aerial photos, and homes and trees built by the game, which break."), 20, L().Muted) ]
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 10)
		[
			SNew(STextBlock).Font(L().Bold(21)).ColorAndOpacity_Lambda([Has] { return FSlateColor(Has() ? L().Lime : L().Paper); })
			.Text_Lambda([Has] { return Has() ? LOCTEXT("KeyThere", "Google 3D is on.") : LOCTEXT("KeyMissing", "Google 3D is off."); })
		]
		+ SVerticalBox::Slot().AutoHeight()
		[
			SNew(SBox).HeightOverride(60.0f)
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().FillWidth(1.0f).Padding(0, 0, 8, 0)
				[
					SNew(SOverlay)
					+ SOverlay::Slot()
					[
						SAssignNew(KeyBox, SEditableTextBox).IsPassword(true).Style(&L().FieldStyle).Font(L().Medium(22)).Padding(FMargin(20, 14))
						.OnTextCommitted_Lambda([this](const FText&, ETextCommit::Type How) { if (How == ETextCommit::OnEnter) SaveKey(); })
					]
					+ SOverlay::Slot().VAlign(VAlign_Center).Padding(22, 0, 0, 0)
					[
						FieldHint(TAttribute<FText>::CreateLambda([Has] { return Has() ? LOCTEXT("KeyOther", "Paste another key") : LOCTEXT("KeyHint", "Paste your Google Maps key"); }), KeyBox)
					]
				]
				+ SHorizontalBox::Slot().AutoWidth()[ StrongButton(LOCTEXT("SaveKey", "Save key"), FSimpleDelegate::CreateSP(this, &SZoomiesScreens::SaveKey)) ]
			]
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(2, 12, 0, 0)
		[
			SNew(STextBlock).AutoWrapText(true).Font(L().Medium(18)).ColorAndOpacity(L().Warm).Text_Lambda([this] { return Note; })
			.Visibility_Lambda([this] { return Note.IsEmpty() ? EVisibility::Collapsed : EVisibility::HitTestInvisible; })
		]
		+ SVerticalBox::Slot().AutoHeight().Padding(2, 12, 0, 26)
		[ Words(LOCTEXT("KeyStays", "The key stays on this Mac and goes only to Google. Google gives some use free each month and charges your account for more."), 17, L().Muted) ]
		+ SVerticalBox::Slot().AutoHeight()
		[
			SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().AutoWidth()
			[ QuietButton(LOCTEXT("GetKey", "How to get a key"), FSimpleDelegate::CreateLambda([this] { Host->OpenLink(TEXT("https://developers.google.com/maps/documentation/tile/get-api-key")); })) ]
			+ SHorizontalBox::Slot().AutoWidth().Padding(8, 0, 0, 0)
			[
				SNew(SBox).Visibility_Lambda([Has] { return Has() ? EVisibility::Visible : EVisibility::Collapsed; })
				[ QuietButton(LOCTEXT("RemoveKey", "Remove key"), FSimpleDelegate::CreateLambda([this] { Host->RemoveGoogleKey(); Note = FText::GetEmpty(); })) ]
			]
		];
	const TSharedRef<SWidget> Page = Sheet(LOCTEXT("Google", "Google 3D"), 760, Body);
	FirstFocus = KeyBox;
	return Page;
}

TSharedRef<SWidget> SZoomiesScreens::MakeCredits()
{
	const TSharedRef<SVerticalBox> List = SNew(SVerticalBox);
	FText Group;
	for (const FZoomiesCredit& Credit : Host->GetCredits())
	{
		if (!Credit.Group.EqualTo(Group))
		{
			List->AddSlot().AutoHeight().Padding(0, Group.IsEmpty() ? 0 : 24, 0, 6)[ Text(Credit.Group, L().Big(34), L().Lime) ];
			Group = Credit.Group;
		}
		const TSharedRef<SHorizontalBox> Line = SNew(SHorizontalBox)
			+ SHorizontalBox::Slot().FillWidth(1.0f).VAlign(VAlign_Center)[ Words(Credit.Words, 18, L().Paper) ];
		if (!Credit.Link.IsEmpty())
		{
			const FString Link = Credit.Link;
			Line->AddSlot().AutoWidth().VAlign(VAlign_Top).Padding(24, -2, 0, 0)
			[ BareButton(LOCTEXT("OpenLink", "Open \u2197"), L().Medium(17), L().Muted, FSimpleDelegate::CreateLambda([this, Link] { Host->OpenLink(Link); })) ];
		}
		List->AddSlot().AutoHeight().Padding(0, 5)[ Line ];
	}
	return Sheet(LOCTEXT("Credits", "Credits"), 860, List);
}

TSharedRef<SWidget> SZoomiesScreens::MakeQuest()
{
	const FZoomiesScreenQuest Quest = Host->GetQuest().Get(FZoomiesScreenQuest());
	const TSharedRef<SVerticalBox> Body = SNew(SVerticalBox)
		+ SVerticalBox::Slot().AutoHeight().Padding(0, 0, 0, 16)[ Words(Quest.Line, 24, L().Paper) ];
	if (!Quest.Note.IsEmpty()) Body->AddSlot().AutoHeight().Padding(0, 0, 0, 16)[ Words(Quest.Note, 21, L().Warm) ];

	const TSharedRef<SHorizontalBox> Buttons = SNew(SHorizontalBox);
	if (!Quest.Do.IsEmpty()) Buttons->AddSlot().AutoWidth().Padding(0, 0, 8, 0)[ StrongButton(Quest.Do, FSimpleDelegate::CreateLambda([this] { Host->DoQuest(); }), true) ];
	if (!Quest.Other.IsEmpty()) Buttons->AddSlot().AutoWidth().Padding(0, 0, 8, 0)[ QuietButton(Quest.Other, FSimpleDelegate::CreateSPLambda(this, [this] { Host->DoOtherQuest(); Fill(); })) ];
	if (Quest.bCanStartOver) Buttons->AddSlot().AutoWidth()[ QuietButton(LOCTEXT("StartOver", "Start over"), FSimpleDelegate::CreateLambda([this] { Host->StartQuestOver(); })) ];
	Body->AddSlot().AutoHeight().Padding(0, 10, 0, 0)[ SNew(SBox).HeightOverride(Buttons->NumSlots() > 0 ? 60.0f : 0.0f)[ Buttons ] ];
	if (!Quest.Hint.IsEmpty()) Body->AddSlot().AutoHeight().Padding(0, 18, 0, 0)[ Words(Quest.Hint, 18, L().Muted) ];

	if (!Quest.Gift.IsEmpty())
	{
		Settings.Reset();
		FZoomiesSettingRow& Row = Settings.AddDefaulted_GetRef();
		Row.Title = Quest.Gift;
		Row.Help = Quest.GiftLine;
		Row.Get = [this] { const TOptional<FZoomiesScreenQuest> Now = Host->GetQuest(); return Now && Now->bGiftOn ? 1.0f : 0.0f; };
		Row.Set = [this](float Value) { Host->SetGiftOn(Value > 0.5f); };
		Body->AddSlot().AutoHeight().Padding(0, 34, 0, 4)[ Text(LOCTEXT("Won", "What you won"), L().Big(38), L().Lime) ];
		Body->AddSlot().AutoHeight()[ SettingRow(0) ];
	}
	return Sheet(Quest.Title, 760, Body);
}

// ---- Keys

FReply SZoomiesScreens::OnPreviewKeyDown(const FGeometry& Geometry, const FKeyEvent& Event)
{
	if (Listening != INDEX_NONE)
	{
		if (!Event.IsRepeat()) Hear(Event.GetKey());
		return FReply::Handled();
	}
	if (Event.GetKey() == EKeys::Escape && !Event.IsRepeat())
	{
		// Before a text box sees it, which would only give up the focus.
		Back();
		return FReply::Handled();
	}
	return SCompoundWidget::OnPreviewKeyDown(Geometry, Event);
}

FReply SZoomiesScreens::OnKeyDown(const FGeometry& Geometry, const FKeyEvent& Event)
{
	if (Event.GetKey() == CloseKey && Pages.Num() == 1 && !IsWelcome() && !Event.IsRepeat())
	{
		Host->Resume();
		return FReply::Handled();
	}
	return SCompoundWidget::OnKeyDown(Geometry, Event);
}

FReply SZoomiesScreens::OnPreviewMouseButtonDown(const FGeometry& Geometry, const FPointerEvent& Event)
{
	if (Listening != INDEX_NONE)
	{
		Hear(Event.GetEffectingButton());
		return FReply::Handled();
	}
	return SCompoundWidget::OnPreviewMouseButtonDown(Geometry, Event);
}

FReply SZoomiesScreens::OnFocusReceived(const FGeometry& Geometry, const FFocusEvent& Event)
{
	return FirstFocus ? FReply::Handled().SetUserFocus(FirstFocus.ToSharedRef(), EFocusCause::SetDirectly) : FReply::Handled();
}

#undef LOCTEXT_NAMESPACE
