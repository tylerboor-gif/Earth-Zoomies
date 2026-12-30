#include "QuestView.h"

#include "Brushes/SlateRoundedBoxBrush.h"
#include "Fonts/FontMeasure.h"
#include "Framework/Application/SlateApplication.h"
#include "Rendering/DrawElements.h"
#include "Styling/CoreStyle.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"

#define LOCTEXT_NAMESPACE "ZoomiesQuest"

namespace
{
	const FLinearColor GoldInk(1.0f, 0.70f, 0.24f);
	const FLinearColor White(1, 1, 1);

	FSlateFontInfo Font(const char* Weight, int32 Size) { return FCoreStyle::GetDefaultFontStyle(Weight, Size); }

	TSharedRef<STextBlock> Line(TAttribute<FText> Text, const char* Weight, int32 Size, const FLinearColor& Color, float Wrap = 0)
	{
		return SNew(STextBlock).Text(Text).Font(Font(Weight, Size)).ColorAndOpacity(Color).WrapTextAt(Wrap)
			.ShadowOffset(FVector2D(1, 1)).ShadowColorAndOpacity(FLinearColor(0, 0, 0, 0.6f));
	}
}

void SZoomiesQuestView::Construct(const FArguments&)
{
	SetVisibility(EVisibility::HitTestInvisible);
	Panel = FSlateRoundedBoxBrush(FLinearColor(0.004f, 0.008f, 0.02f, 0.62f), 14.0f);
	Dot = FSlateRoundedBoxBrush(FLinearColor::White, 6.0f);
	Diamond = FSlateRoundedBoxBrush(FLinearColor(0, 0, 0, 0.25f), 3.0f, FLinearColor::White, 3.0f);

	const auto If = [](bool bShow) { return bShow ? EVisibility::HitTestInvisible : EVisibility::Collapsed; };
	const TSharedRef<SHorizontalBox> Dots = SNew(SHorizontalBox);
	for (int32 Index = 0; Index < 6; ++Index)
	{
		Dots->AddSlot().AutoWidth().Padding(0, 0, 7, 0)
		[
			SNew(SBox).WidthOverride(12).HeightOverride(12).Visibility_Lambda([this, If, Index] { return If(Index < Now.Steps); })
			[
				SNew(SBorder).BorderImage(&Dot)
				.BorderBackgroundColor_Lambda([this, Index] { return FSlateColor(Index < Now.Done ? GoldInk : FLinearColor(1, 1, 1, 0.22f)); })
			]
		];
	}

	ChildSlot
	[
		SNew(SOverlay).Visibility_Lambda([this, If] { return If(Now.bShown); })

		// What to do, at the upper left.
		+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Top).Padding(28, 26)
		[
			SNew(SBorder).BorderImage(&Panel).Padding(FMargin(20, 14, 22, 16))
			.Visibility_Lambda([this, If] { return If(!Now.Task.IsEmpty()); })
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight()
				[ Line(TAttribute<FText>::CreateLambda([this] { return Now.Title; }), "Bold", 10, GoldInk) ]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 3, 0, 0)
				[ Line(TAttribute<FText>::CreateLambda([this] { return Now.Task; }), "Bold", 16, White, 330) ]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 8, 0, 0)
				[
					SNew(SBox).Visibility_Lambda([this, If] { return If(!Now.Note.IsEmpty()); })
					[ Line(TAttribute<FText>::CreateLambda([this] { return Now.Note; }), "Italic", 13, FLinearColor(1.0f, 0.93f, 0.78f), 330) ]
				]
				+ SVerticalBox::Slot().AutoHeight().Padding(0, 10, 0, 0)
				[
					SNew(SBox).Visibility_Lambda([this, If] { return If(Now.Steps > 0); })
					[ Dots ]
				]
			]
		]

		// What Hermes says, above the middle.
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Top).Padding(0, 96, 0, 0)
		[
			SAssignNew(Words, SBorder).BorderImage(&Panel).Padding(FMargin(24, 12, 24, 14))
			.Visibility_Lambda([this, If] { return If(!Now.Words.IsEmpty()); })
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
				[ Line(LOCTEXT("Hermes", "HERMES"), "Bold", 10, GoldInk) ]
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(0, 2, 0, 0)
				[
					SNew(STextBlock).Text_Lambda([this] { return Now.Words; }).Font(Font("Regular", 17)).ColorAndOpacity(White)
					.WrapTextAt(620).Justification(ETextJustify::Center)
				]
			]
		]

		// What he has won.
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Center).Padding(0, 0, 0, 250)
		[
			SAssignNew(Gift, SVerticalBox)
			.Visibility_Lambda([this, If] { return If(Now.GiftShown > 0); })
			+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
			[ Line(TAttribute<FText>::CreateLambda([this] { return Now.GiftTitle; }), "Black", 40, GoldInk) ]
			+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center).Padding(0, 4, 0, 0)
			[
				SNew(STextBlock).Text_Lambda([this] { return Now.Gift; }).Font(Font("Bold", 15)).ColorAndOpacity(White)
				.WrapTextAt(560).Justification(ETextJustify::Center).ShadowOffset(FVector2D(1, 1)).ShadowColorAndOpacity(FLinearColor(0, 0, 0, 0.7f))
			]
		]
	];
}

void SZoomiesQuestView::Tick(const FGeometry& Geometry, const double Time, const float Step)
{
	SCompoundWidget::Tick(Geometry, Time, Step);
	Words->SetRenderOpacity(Now.WordsShown);
	Gift->SetRenderOpacity(Now.GiftShown);
}

int32 SZoomiesQuestView::OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect& Clip, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool bEnabled) const
{
	Layer = SCompoundWidget::OnPaint(Args, Geometry, Clip, Out, Layer, Style, bEnabled);
	if (!Now.bShown || !Now.bMarker) return Layer;

	const FVector2f All(Geometry.GetLocalSize());
	const FVector2f At = FVector2f(Now.MarkerAt) * All;
	const auto Place = [&Geometry](const FVector2f& Middle, const FVector2f& Size)
	{
		return Geometry.ToPaintGeometry(Size, FSlateLayoutTransform(Middle - Size * 0.5f));
	};
	++Layer;
	const FVector2f Size(17, 17);
	FSlateDrawElement::MakeRotatedBox(Out, Layer, Place(At, Size), &Diamond, ESlateDrawEffect::None, UE_PI / 4, TOptional<FVector2f>(), FSlateDrawElement::RelativeToElement, GoldInk);
	if (Now.bAside)
	{
		// An arrowhead beside it, pointing where to turn.
		const FVector2f Way(Now.Aside), Across(-Way.Y, Way.X), Tip = At + Way * 30.0f;
		TArray<FVector2f> Head = { Tip - Way * 9.0f + Across * 9.0f, Tip, Tip - Way * 9.0f - Across * 9.0f };
		FSlateDrawElement::MakeLines(Out, Layer, Geometry.ToPaintGeometry(), MoveTemp(Head), ESlateDrawEffect::None, GoldInk, true, 4.0f);
	}

	const FSlateFontInfo Small = Font("Bold", 12);
	const FVector2f Text(FSlateApplication::Get().GetRenderer()->GetFontMeasureService()->Measure(Now.Distance, Small));
	const FVector2f Below = At + FVector2f(0, 26);
	FSlateDrawElement::MakeText(Out, Layer, Place(Below + FVector2f(1, 1), Text), Now.Distance, Small, ESlateDrawEffect::None, FLinearColor(0, 0, 0, 0.7f));
	FSlateDrawElement::MakeText(Out, Layer + 1, Place(Below, Text), Now.Distance, Small, ESlateDrawEffect::None, White);
	return Layer + 1;
}

#undef LOCTEXT_NAMESPACE
