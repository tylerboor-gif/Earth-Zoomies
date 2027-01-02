#include "SZoomiesFlightView.h"

#include "Styling/CoreStyle.h"
#include "Widgets/Images/SImage.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"
#include "ZoomiesLook.h"

#define LOCTEXT_NAMESPACE "ZoomiesFlightView"

using namespace ZoomiesParts;

namespace
{
	const FZoomiesLook& L() { return FZoomiesLook::Get(); }

	/** White letters that stay readable over snow: a soft dark edge instead of a box. */
	TSharedRef<STextBlock> OnPicture(const TAttribute<FText>& Words, FSlateFontInfo Font, const FLinearColor& Colour)
	{
		// Small words need the darker edge, or they vanish over sunlit stone.
		Font.OutlineSettings = FFontOutlineSettings(2, FLinearColor(0.002f, 0.004f, 0.008f, Font.Size > 30 ? 0.55f : 0.8f));
		return SNew(STextBlock).Text(Words).Font(Font).ColorAndOpacity(Colour).ShadowOffset(FVector2D(0, 2)).ShadowColorAndOpacity(FLinearColor(0, 0, 0, 0.45f));
	}

	/** Not every single foot and mile an hour, which nobody can read. */
	int64 Calm(double Value)
	{
		const double Step = Value < 100 ? 1 : Value < 1000 ? 5 : Value < 10000 ? 10 : 100;
		return FMath::RoundToInt64(Value / Step) * int64(Step);
	}

	/** The edges of the picture a little darker, where the words are. */
	class SZoomiesEdges : public SLeafWidget
	{
	public:
		SLATE_BEGIN_ARGS(SZoomiesEdges) {}
		SLATE_END_ARGS()
		void Construct(const FArguments&) { SetCanTick(false); }
		virtual FVector2D ComputeDesiredSize(float) const override { return FVector2D::ZeroVector; }
		virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect&, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool) const override
		{
			const FVector2f Size = Geometry.GetLocalSize();
			const float Alpha = Style.GetColorAndOpacityTint().A;
			const auto Band = [&](float Top, float Height, float Above, float Middle, float Below)
			{
				const FLinearColor Night(0.001f, 0.002f, 0.004f);
				const TArray<FSlateGradientStop> Stops = { { FVector2f(0, 0), Night.CopyWithNewOpacity(Above * Alpha) }, { FVector2f(0, Height * 0.5f), Night.CopyWithNewOpacity(Middle * Alpha) }, { FVector2f(0, Height), Night.CopyWithNewOpacity(Below * Alpha) } };
				FSlateDrawElement::MakeGradient(Out, Layer, Geometry.ToPaintGeometry(FVector2f(Size.X, Height), FSlateLayoutTransform(FVector2f(0, Top))), Stops, Orient_Horizontal);
			};
			Band(0, 150, 0.42f, 0.16f, 0.0f);
			Band(Size.Y - 260, 260, 0.0f, 0.22f, 0.62f);
			return Layer;
		}
	};

	/** A strip of the horizon with the points of the compass. */
	class SZoomiesCompass : public SLeafWidget
	{
	public:
		SLATE_BEGIN_ARGS(SZoomiesCompass) {}
			SLATE_ATTRIBUTE(float, Heading)
		SLATE_END_ARGS()
		void Construct(const FArguments& Args)
		{
			Heading = Args._Heading;
			SetCanTick(false);
		}
		virtual FVector2D ComputeDesiredSize(float) const override { return FVector2D(420, 40); }
		virtual bool ComputeVolatility() const override { return true; }
		virtual int32 OnPaint(const FPaintArgs& Args, const FGeometry& Geometry, const FSlateRect&, FSlateWindowElementList& Out, int32 Layer, const FWidgetStyle& Style, bool) const override
		{
			static const FText Names[] = { LOCTEXT("N", "N"), LOCTEXT("NE", "NE"), LOCTEXT("E", "E"), LOCTEXT("SE", "SE"), LOCTEXT("S", "S"), LOCTEXT("SW", "SW"), LOCTEXT("W", "W"), LOCTEXT("NW", "NW") };
			const FVector2f Size = Geometry.GetLocalSize();
			const float Alpha = Style.GetColorAndOpacityTint().A;
			const float PerDegree = Size.X / 120.0f;
			const float Now = Heading.Get();
			const auto Box = [&](float X, float Top, float Width, float Height, FLinearColor Colour, float Strength)
			{
				Colour.A *= Strength * Alpha;
				FSlateDrawElement::MakeBox(Out, Layer + 1, Geometry.ToPaintGeometry(FVector2f(Width, Height), FSlateLayoutTransform(FVector2f(X - Width * 0.5f, Top))), FCoreStyle::Get().GetBrush("WhiteBrush"), ESlateDrawEffect::None, Colour);
			};
			for (int32 Degrees = 0; Degrees < 360; Degrees += 15)
			{
				const float Off = FMath::FindDeltaAngleDegrees(Now, float(Degrees));
				if (FMath::Abs(Off) > 58.0f) continue;
				const float X = Size.X * 0.5f + Off * PerDegree;
				const float Strength = FMath::Clamp((58.0f - FMath::Abs(Off)) / 22.0f, 0.0f, 1.0f);
				if (Degrees % 45 != 0) { Box(X, 10, 2, 8, L().Paper, 0.55f * Strength); continue; }
				const bool bMain = Degrees % 90 == 0;
				FSlateFontInfo Font = bMain ? L().Big(28) : L().Big(20);
				Font.OutlineSettings = FFontOutlineSettings(1, FLinearColor(0.002f, 0.004f, 0.008f, 0.6f * Strength * Alpha));
				const FText& Name = Names[Degrees / 45];
				const FVector2f Wide(Name.ToString().Len() * (bMain ? 13.0f : 8.6f), bMain ? 32.0f : 24.0f);
				const FVector2f At(X - Wide.X * 0.5f, bMain ? -2.0f : 2.0f);
				FSlateDrawElement::MakeText(Out, Layer + 1, Geometry.ToPaintGeometry(Size, FSlateLayoutTransform(At + FVector2f(0, 2))), Name, Font, ESlateDrawEffect::None, FLinearColor(0, 0, 0, 0.7f * Strength * Alpha));
				FLinearColor Ink = L().Paper;
				Ink.A = Strength * Alpha * (bMain ? 1.0f : 0.8f);
				FSlateDrawElement::MakeText(Out, Layer + 2, Geometry.ToPaintGeometry(Size, FSlateLayoutTransform(At)), Name, Font, ESlateDrawEffect::None, Ink);
			}
			Box(Size.X * 0.5f, 34, 28, 3, L().Lime, 1.0f);
			return Layer + 2;
		}
	private:
		TAttribute<float> Heading;
	};
}

void SZoomiesFlightView::Construct(const FArguments& Args)
{
	SetVisibility(EVisibility::HitTestInvisible);
	const auto Reading = [this]() -> float { return ReadingStrength; };
	ChildSlot
	[
		SNew(SOverlay)
		+ SOverlay::Slot()[ Fading([this] { return FMath::Max(ReadingStrength, TripStrength); }, SNew(SZoomiesEdges)) ]
		// Where he looks.
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Top).Padding(0, 26, 0, 0)
		[
			Fading([this] { return CompassStrength; }, SNew(SBox)
			[ SNew(SZoomiesCompass).Heading_Lambda([this] { return float(Now.Heading); }) ])
		]
		// Speed and height.
		+ SOverlay::Slot().HAlign(HAlign_Left).VAlign(VAlign_Bottom).Padding(TAttribute<FMargin>::CreateLambda([this] { return FMargin(48, 0, 0, Now.bLeaveCorner ? 96 : 40); }))
		[
			Fading(Reading, SNew(SVerticalBox)
			+ SVerticalBox::Slot().AutoHeight()
			[ OnPicture(TAttribute<FText>::CreateLambda([this] { return Now.Mode; }), L().Bold(19), L().Lime) ]
			+ SVerticalBox::Slot().AutoHeight()
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Bottom)
				[ OnPicture(TAttribute<FText>::CreateSP(this, &SZoomiesFlightView::SpeedText), L().Big(84), L().Paper) ]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Bottom).Padding(10, 0, 44, 15)
				[
					OnPicture(TAttribute<FText>::CreateLambda([this]
					{
						const FText Unit = Now.bMetric ? LOCTEXT("Kmh", "km/h") : LOCTEXT("Mph", "mph");
						const double Mach = Now.Speed / FMath::Max(Now.SpeedOfSound, 1.0);
						if (Mach < 0.95) return Unit;
						FNumberFormattingOptions One;
						One.SetMinimumFractionalDigits(1).SetMaximumFractionalDigits(1);
						return FText::Format(LOCTEXT("Mach", "{0}, Mach {1}"), Unit, FText::AsNumber(Mach, &One));
					}), L().Bold(22), L().Paper)
				]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Bottom).Padding(0, 0, 0, 5)
				[ OnPicture(TAttribute<FText>::CreateSP(this, &SZoomiesFlightView::HeightText), L().Big(54), L().Paper) ]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Bottom).Padding(8, 0, 0, 15)
				[ OnPicture(TAttribute<FText>::CreateSP(this, &SZoomiesFlightView::HeightUnit), L().Bold(22), L().Paper) ]
			])
		]
		// One key at a time, or a line from the game. Below his feet when he stands; in flight a long speed needs that room.
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Bottom).Padding(TAttribute<FMargin>::CreateLambda([this] { return FMargin(0, 0, 0, FMath::Lerp(168.0f, 72.0f, FMath::SmoothStep(0.0f, 1.0f, FootStrength))); }))
		[
			Fading([this] { return CalloutStrength; }, SAssignNew(Callout, SBox)
			.RenderTransform_Lambda([this]() -> TOptional<FSlateRenderTransform> { return FSlateRenderTransform(FVector2f(0, (1.0f - CalloutStrength) * 12.0f)); }))
		]
		// The way to a place.
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Top).Padding(0, 96, 0, 0)
		[
			Fading([this] { return TripStrength; }, SNew(SBox).WidthOverride(560.0f)
			[
				SNew(SVerticalBox)
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
				[ OnPicture(TAttribute<FText>::CreateLambda([this] { return Now.TripPlace; }), L().Big(54), L().Paper) ]
				+ SVerticalBox::Slot().AutoHeight().Padding(60, 8, 60, 10)
				[ Progress(TAttribute<float>::CreateLambda([this] { return Now.TripProgress; })) ]
				// On a plate like the key hints: white clouds pass behind it.
				+ SVerticalBox::Slot().AutoHeight().HAlign(HAlign_Center)
				[
					SNew(SBorder).BorderImage(&L().HudBrush).Padding(FMargin(16, 6, 16, 7))
					.Visibility_Lambda([this] { return Now.TripLine.IsEmpty() ? EVisibility::Hidden : EVisibility::HitTestInvisible; })
					[ OnPicture(TAttribute<FText>::CreateLambda([this] { return Now.TripLine; }), L().Medium(20), L().Paper) ]
				]
			])
		]
		+ SOverlay::Slot().HAlign(HAlign_Right).VAlign(VAlign_Bottom).Padding(0, 0, 24, 14)
		[
			Fading([this] { return Now.bShow ? FMath::GetMappedRangeValueClamped(FVector2f(6.0f, 8.0f), FVector2f(1.0f, 0.85f), CreditAge) : 0.0f; }, SNew(SBox)
			[ OnPicture(TAttribute<FText>::CreateLambda([this] { return Now.Credit; }), L().Medium(15), L().Paper) ])
		]
	];
}

void SZoomiesFlightView::Set(const FZoomiesFlightWords& New)
{
	if (!New.Credit.EqualTo(Now.Credit)) CreditAge = 0.0f;
	Now = New;
}

void SZoomiesFlightView::Say(const FText& Words, float Seconds)
{
	Said = Words;
	SaidLeft = Seconds;
}

void SZoomiesFlightView::Tick(const FGeometry& Geometry, double Time, float Seconds)
{
	SCompoundWidget::Tick(Geometry, Time, Seconds);
	Seconds = FMath::Min(Seconds, 0.1f);
	const auto Ease = [Seconds](float& Value, bool bOn, float Speed) { Value = FMath::FInterpConstantTo(Value, bOn ? 1.0f : 0.0f, Seconds, Speed); };
	SaidLeft = FMath::Max(0.0f, SaidLeft - Seconds);
	if (Now.bShow) CreditAge += Seconds;
	Ease(ReadingStrength, Now.bShow && Now.bReadings && !Now.bTrip, 4.0f);
	Ease(CompassStrength, Now.bShow && Now.bReadings && !Now.bTrip && !Now.bBoxOpen, 6.0f);
	Ease(FootStrength, Now.bOnFoot, 4.0f);
	Ease(TripStrength, Now.bShow && Now.bTrip, 4.0f);

	const bool bSaid = SaidLeft > 0.0f;
	const FText& Want = bSaid ? Said : Now.Hint;
	FString Keys;
	if (!bSaid) for (const FText& Key : Now.HintKeys) Keys += Key.ToString() + TEXT("|");
	const bool bSame = Want.EqualTo(Shown) && Keys == ShownKeys;
	Ease(CalloutStrength, Now.bShow && bSame && !Shown.IsEmpty(), 6.0f);
	if (!bSame && CalloutStrength <= 0.0f)
	{
		Shown = Want;
		ShownKeys = Keys;
		FillCallout();
	}
}

void SZoomiesFlightView::FillCallout()
{
	if (Shown.IsEmpty())
	{
		Callout->SetContent(SNullWidget::NullWidget);
		return;
	}
	const TSharedRef<SHorizontalBox> Row = SNew(SHorizontalBox);
	if (!ShownKeys.IsEmpty()) Row->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(0, 0, 14, 0)[ KeyCaps(Now.HintKeys, 20) ];
	Row->AddSlot().AutoWidth().VAlign(VAlign_Center)[ Text(Shown, L().Medium(23), L().Paper) ];
	Callout->SetContent(SNew(SBorder).BorderImage(&L().HudBrush).Padding(FMargin(ShownKeys.IsEmpty() ? 22 : 14, 11, 22, 11))[ Row ]);
}

FText SZoomiesFlightView::SpeedText() const
{
	return FText::AsNumber(Calm(Now.Speed * (Now.bMetric ? 3.6 : 2.23694)));
}

FText SZoomiesFlightView::HeightText() const
{
	const double Height = FMath::Max(0.0, Now.Altitude);
	const double Big = Now.bMetric ? Height / 1000.0 : Height / 1609.344;
	if (Big < 10.0) return FText::AsNumber(Calm(Now.bMetric ? Height : Height * 3.28084));
	return FText::AsNumber(FMath::RoundToInt64(Big));
}

FText SZoomiesFlightView::HeightUnit() const
{
	const bool bBig = FMath::Max(0.0, Now.Altitude) / (Now.bMetric ? 1000.0 : 1609.344) >= 10.0;
	if (Now.bMetric) return bBig ? LOCTEXT("KmUp", "km up") : LOCTEXT("MUp", "m up");
	return bBig ? LOCTEXT("MilesUp", "miles up") : LOCTEXT("FtUp", "ft up");
}

#undef LOCTEXT_NAMESPACE
