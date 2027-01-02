#include "QuestView.h"

#include "Brushes/SlateRoundedBoxBrush.h"
#include "Fonts/FontMeasure.h"
#include "Framework/Application/SlateApplication.h"
#include "Rendering/DrawElements.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"
#include "ZoomiesLook.h"

#define LOCTEXT_NAMESPACE "ZoomiesQuest"

namespace
{
	const FLinearColor GoldInk(1.0f, 0.62f, 0.13f);
	constexpr float CardWidth = 372; // pixels of 1080 high, like everything here

	const FZoomiesLook& L() { return FZoomiesLook::Get(); }

	TSharedRef<STextBlock> Line(TAttribute<FText> Text, const FSlateFontInfo& Font, const FLinearColor& Color, float Wrap = 0)
	{
		return SNew(STextBlock).Text(Text).Font(Font).ColorAndOpacity(Color).WrapTextAt(Wrap)
			.ShadowOffset(FVector2D(1, 1)).ShadowColorAndOpacity(FLinearColor(0, 0, 0, 0.6f));
	}
}

void SZoomiesQuestView::Construct(const FArguments&)
{
	SetVisibility(EVisibility::HitTestInvisible);
	Dot = FSlateRoundedBoxBrush(FLinearColor::White, 6.0f);
	Diamond = FSlateRoundedBoxBrush(FLinearColor(0, 0, 0, 0.25f), 3.0f, FLinearColor::White, 3.0f);

	const auto If = [](bool bShow) { return bShow ? EVisibility::HitTestInvisible : EVisibility::Collapsed; };
	const TSharedRef<SHorizontalBox> Dots = SNew(SHorizontalBox);
	for (int32 Index = 0; Index < 6; ++Index)
	{
		Dots->AddSlot().AutoWidth().Padding(0, 0, 8, 0)
		[
			SNew(SBox).WidthOverride(13).HeightOverride(13).Visibility_Lambda([this, If, Index] { return If(Index < Now.Steps); })
			[
				SNew(SBorder).BorderImage(&Dot)
				.BorderBackgroundColor_Lambda([this, Index] { return FSlateColor(Index < Now.Done ? GoldInk : FLinearColor(1, 1, 1, 0.22f)); })
			]
		];
	}

	ChildSlot
	[
		SNew(SOverlay).Visibility_Lambda([this, If] { return If(Now.bShown); })

		// What to do, at the upper left, and how to be rid of it.
		+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Top).Padding(40, 36)
		[
			SNew(SBorder).BorderImage(&L().HudBrush).Padding(FMargin(22, 14, 24, 16))
			.Visibility_Lambda([this, If] { return If(!Now.Task.IsEmpty()); })
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()
				[ Line(TAttribute<FText>::CreateLambda([this] { return Now.Title; }), L().Big(27, 20), GoldInk) ]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 2, 0, 0)
				[ Line(TAttribute<FText>::CreateLambda([this] { return Now.Task; }), L().Medium(23), L().Paper, CardWidth) ]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 4, 0, 0)
				[
					SNew(SBox).Visibility_Lambda([this, If] { return If(!Now.Help.IsEmpty()); })
					[ Line(TAttribute<FText>::CreateLambda([this] { return Now.Help; }), L().Medium(19), L().Lime, CardWidth) ]
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 10, 0, 0)
				[
					SNew(SBox).Visibility_Lambda([this, If] { return If(!Now.Note.IsEmpty()); })
					[ Line(TAttribute<FText>::CreateLambda([this] { return Now.Note; }), L().Body(20), L().Warm, CardWidth) ]
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 12, 0, 0)
				[
					SNew(SHorizontalBox)
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[ SNew(SBox).Padding(FMargin(0, 0, 18, 0)).Visibility_Lambda([this, If] { return If(Now.Steps > 0); })[ Dots ] ]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[ SAssignNew(Cap, SBox) ]
					+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)
					[
						Line(TAttribute<FText>::CreateLambda([this] { return Now.Key.IsEmpty() ? LOCTEXT("AwayMenu", "Esc, Quest: put away") : LOCTEXT("Away", "Put away"); }), L().Medium(16), L().Muted)
					]
				]
			]
		]

		// What Hermes says, below the compass.
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Top).Padding(0, 92, 0, 0)
		[
			SAssignNew(Words, SBorder).BorderImage(&L().HudBrush).Padding(FMargin(26, 10, 26, 14))
			.Visibility_Lambda([this, If] { return If(!Now.Words.IsEmpty()); })
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
				[ Line(LOCTEXT("Hermes", "HERMES"), L().Big(22, 60), GoldInk) ]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(0, 1, 0, 0)
				[
					SNew(STextBlock).Text_Lambda([this] { return Now.Words; }).Font(L().Medium(24)).ColorAndOpacity(L().Paper)
					.WrapTextAt(700).Justification(ETextJustify::Center)
				]
			]
		]

		// What he has won, between two lines of Hermes' words and the flyer's head.
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Top).Padding(0, 214, 0, 0)
		[
			SAssignNew(Gift, SVerticalBox)
			.Visibility_Lambda([this, If] { return If(Now.GiftShown > 0); })
			+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
			[ Line(TAttribute<FText>::CreateLambda([this] { return Now.GiftTitle; }), L().Big(104, -10), GoldInk) ]
			+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(0, 2, 0, 0)
			[
				SNew(SBorder).BorderImage(&L().HudBrush).Padding(FMargin(20, 8, 20, 10))
				[
					SNew(STextBlock).Text_Lambda([this] { return Now.Gift; }).Font(L().Medium(22)).ColorAndOpacity(L().Paper)
					.WrapTextAt(640).Justification(ETextJustify::Center)
				]
			]
		]
	];
}

void SZoomiesQuestView::Tick(const FGeometry& Geometry, const double Time, const float Step)
{
	SCompoundWidget::Tick(Geometry, Time, Step);
	Words->SetRenderOpacity(Now.WordsShown);
	Gift->SetRenderOpacity(Now.GiftShown);
	if (Now.Key.EqualTo(CapShown)) return;
	CapShown = Now.Key;
	if (CapShown.IsEmpty()) Cap->SetContent(SNullWidget::NullWidget);
	else Cap->SetContent(SNew(SBox).Padding(FMargin(0, 0, 9, 0))[ ZoomiesParts::KeyCap(CapShown, 15) ]);
}

int32 SZoomiesQuestView::OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect& Clip, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool bEnabled) const
{
	// The marker lies under the words, so that it never hides them.
	if (Now.bShown && Now.bMarker) Layer = PaintMarker(Geometry, Out, Layer);
	return SCompoundWidget::OnPaint(Args, Geometry, Clip, Out, Layer, Style, bEnabled);
}

int32 SZoomiesQuestView::PaintMarker(const FGeometry& Geometry, FSlateWindowElementList& Out, int32 Layer) const
{
	const FVector2f All(Geometry.GetLocalSize());
	const FVector2f At = FVector2f(Now.MarkerAt) * All;
	const auto Place = [&Geometry](const FVector2f& Middle, const FVector2f& Size)
	{
		return Geometry.ToPaintGeometry(Size, FSlateLayoutTransform(Middle - Size * 0.5f));
	};
	++Layer;
	const FVector2f Size(20, 20);
	FSlateDrawElement::MakeRotatedBox(Out, Layer, Place(At, Size), &Diamond, ESlateDrawEffect::None, UE_PI / 4, TOptional<FVector2f>(), FSlateDrawElement::RelativeToElement, GoldInk);
	if (Now.bAside)
	{
		// An arrowhead beside it, pointing where to turn.
		const FVector2f Way(Now.Aside), Across(-Way.Y, Way.X), Tip = At + Way * 30.0f;
		TArray<FVector2f> Head = { Tip - Way * 9.0f + Across * 9.0f, Tip, Tip - Way * 9.0f - Across * 9.0f };
		FSlateDrawElement::MakeLines(Out, Layer, Geometry.ToPaintGeometry(), MoveTemp(Head), ESlateDrawEffect::None, GoldInk, true, 4.0f);
	}

	const FSlateFontInfo Small = L().Bold(18);
	const FVector2f Text(FSlateApplication::Get().GetRenderer()->GetFontMeasureService()->Measure(Now.Distance, Small));
	const FVector2f Below = At + FVector2f(0, 31);
	FSlateDrawElement::MakeText(Out, Layer, Place(Below + FVector2f(1, 1), Text), Now.Distance, Small, ESlateDrawEffect::None, FLinearColor(0, 0, 0, 0.7f));
	FSlateDrawElement::MakeText(Out, Layer + 1, Place(Below, Text), Now.Distance, Small, ESlateDrawEffect::None, L().Paper);
	return Layer + 2;
}

#undef LOCTEXT_NAMESPACE
