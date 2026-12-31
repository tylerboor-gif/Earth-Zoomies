#include "ZoomiesLook.h"

#include "Brushes/SlateColorBrush.h"
#include "Brushes/SlateNoResource.h"
#include "Brushes/SlateRoundedBoxBrush.h"
#include "Fonts/CompositeFont.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/Paths.h"
#include "Styling/CoreStyle.h"
#include "Widgets/Images/SImage.h"
#include "Widgets/Layout/SBorder.h"
#include "Widgets/Layout/SBox.h"
#include "Widgets/SBoxPanel.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"

namespace
{
	FLinearColor Hex(const TCHAR* Colour, float Alpha = 1.0f)
	{
		FLinearColor Result(FColor::FromHex(Colour));
		Result.A = Alpha;
		return Result;
	}

	FString FontFolder()
	{
		const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("ZoomiesScreens"));
		return Plugin ? Plugin->GetBaseDir() / TEXT("Resources/Fonts") : FPaths::ProjectPluginsDir() / TEXT("ZoomiesScreens/Resources/Fonts");
	}

	void Add(FTypeface& To, const TCHAR* Name, const FString& File)
	{
		To.AppendFont(Name, File, EFontHinting::None, EFontLoadingPolicy::LazyLoad);
	}

	FSlateFontInfo Make(const TSharedPtr<FCompositeFont>& Font, FName Weight, float Pixels, int32 Spacing = 0)
	{
		FSlateFontInfo Info(Font, Pixels * 72.0f / FontConstants::RenderDPI, Weight);
		Info.LetterSpacing = Spacing;
		return Info;
	}

	FButtonStyle Dress(const FSlateBrush& Rest, const FSlateBrush& Over, const FSlateBrush& Down, const FMargin& Room)
	{
		FButtonStyle Result;
		Result.SetNormal(Rest).SetHovered(Over).SetPressed(Down).SetDisabled(Rest);
		Result.SetNormalPadding(Room).SetPressedPadding(FMargin(Room.Left, Room.Top + 1, Room.Right, Room.Bottom - 1));
		return Result;
	}
}

const FZoomiesLook& FZoomiesLook::Get()
{
	// Never freed: widgets may outlive everything else at the end.
	static const FZoomiesLook* Look = new FZoomiesLook;
	return *Look;
}

FZoomiesLook::FZoomiesLook()
{
	Night = Hex(TEXT("070b12"));
	Paper = Hex(TEXT("f5f7f1"));
	Lime = Hex(TEXT("dcff62"));
	LimeOver = Hex(TEXT("efffb0"));
	Ink = Hex(TEXT("131a0b"));
	Muted = Hex(TEXT("b4c0c7"));
	Line = Hex(TEXT("e0edf1"), 0.22f);
	Panel = Hex(TEXT("090f17"), 0.86f);
	Field = Hex(TEXT("0c151e"), 0.92f);
	Warm = Hex(TEXT("ffd9a0"));

	const FString Folder = FontFolder();
	Letters = MakeShared<FCompositeFont>();
	Add(Letters->DefaultTypeface, TEXT("Bold"), Folder / TEXT("BarlowCondensed-Bold.ttf"));
	Words = MakeShared<FCompositeFont>();
	Add(Words->DefaultTypeface, TEXT("Regular"), Folder / TEXT("DMSans-Regular.ttf"));
	Add(Words->DefaultTypeface, TEXT("Medium"), Folder / TEXT("DMSans-Medium.ttf"));
	Add(Words->DefaultTypeface, TEXT("Bold"), Folder / TEXT("DMSans-Bold.ttf"));
	// The names of places come in every script.
	const FString World = FPaths::EngineContentDir() / TEXT("Slate/Fonts/DroidSansFallback.ttf");
	if (FPaths::FileExists(World))
	{
		Add(Letters->FallbackTypeface.Typeface, TEXT("Regular"), World);
		Add(Words->FallbackTypeface.Typeface, TEXT("Regular"), World);
	}

	constexpr float Corner = 3.0f;
	const FLinearColor None = FLinearColor::Transparent;
	Strong = Dress(FSlateRoundedBoxBrush(Lime, Corner), FSlateRoundedBoxBrush(LimeOver, Corner), FSlateRoundedBoxBrush(Lime * 0.85f, Corner), FMargin(28, 0));
	Quiet = Dress(FSlateRoundedBoxBrush(Hex(TEXT("121c27"), 0.80f), Corner, Line, 1.0f), FSlateRoundedBoxBrush(Hex(TEXT("1d2b39"), 0.95f), Corner, Lime, 1.0f),
		FSlateRoundedBoxBrush(Hex(TEXT("0c151e")), Corner, Lime, 1.0f), FMargin(18, 9));
	Bare = Dress(FSlateNoResource(), FSlateNoResource(), FSlateNoResource(), FMargin(0, 4));
	Card = Dress(FSlateRoundedBoxBrush(Hex(TEXT("0c151e"), 0.78f), Corner, Line, 1.0f), FSlateRoundedBoxBrush(Hex(TEXT("16222e"), 0.94f), Corner, Lime, 1.0f),
		FSlateRoundedBoxBrush(Hex(TEXT("0c151e")), Corner, Lime, 1.0f), FMargin(22, 14));

	FieldStyle = FCoreStyle::Get().GetWidgetStyle<FEditableTextBoxStyle>("NormalEditableTextBox");
	const FLinearColor Edge = Hex(TEXT("5a6d7a"));
	FieldStyle.SetBackgroundImageNormal(FSlateRoundedBoxBrush(Field, Corner, Edge, 1.0f));
	FieldStyle.SetBackgroundImageHovered(FSlateRoundedBoxBrush(Field, Corner, Muted, 1.0f));
	FieldStyle.SetBackgroundImageFocused(FSlateRoundedBoxBrush(Field, Corner, Lime, 2.0f));
	FieldStyle.SetBackgroundImageReadOnly(FSlateRoundedBoxBrush(Field, Corner, Edge, 1.0f));
	FieldStyle.SetBackgroundColor(FLinearColor::White);
	FieldStyle.SetForegroundColor(Paper);
	FieldStyle.SetFocusedForegroundColor(Paper);
	FieldStyle.SetReadOnlyForegroundColor(Muted);
	FieldStyle.SetFont(Body(21));
	FieldStyle.TextStyle.SetSelectedBackgroundColor(Hex(TEXT("5d7a1c")));

	Slider.SetNormalBarImage(FSlateRoundedBoxBrush(Hex(TEXT("425361")), 2.0f, FVector2f(8, 4)));
	Slider.SetHoveredBarImage(FSlateRoundedBoxBrush(Hex(TEXT("5a6d7a")), 2.0f, FVector2f(8, 4)));
	Slider.SetNormalThumbImage(FSlateRoundedBoxBrush(Paper, 9.0f, FVector2f(18, 18)));
	Slider.SetHoveredThumbImage(FSlateRoundedBoxBrush(Lime, 9.0f, FVector2f(18, 18)));
	Slider.SetBarThickness(4.0f);

	ScrollBar = FCoreStyle::Get().GetWidgetStyle<FScrollBarStyle>("ScrollBar");
	ScrollBar.SetNormalThumbImage(FSlateRoundedBoxBrush(Hex(TEXT("e0edf1"), 0.25f), 3.0f));
	ScrollBar.SetHoveredThumbImage(FSlateRoundedBoxBrush(Hex(TEXT("e0edf1"), 0.55f), 3.0f));
	ScrollBar.SetDraggedThumbImage(FSlateRoundedBoxBrush(Lime, 3.0f));

	PanelBrush = FSlateRoundedBoxBrush(Panel, Corner, Line, 1.0f);
	HudBrush = FSlateRoundedBoxBrush(Hex(TEXT("090f17"), 0.62f), Corner);
	CapBrush = FSlateRoundedBoxBrush(Hex(TEXT("1a2733"), 0.95f), 4.0f, Hex(TEXT("8c9ca6")), 1.0f);
	CapWaitingBrush = FSlateRoundedBoxBrush(Lime, 4.0f);
	SwitchOn = FSlateRoundedBoxBrush(Lime, 14.0f, FVector2f(50, 28));
	SwitchOff = FSlateRoundedBoxBrush(Hex(TEXT("0c151e")), 14.0f, Hex(TEXT("8c9ca6")), 1.0f, FVector2f(50, 28));
	Knob = FSlateRoundedBoxBrush(Ink, 10.0f, FVector2f(20, 20));
	KnobOff = FSlateRoundedBoxBrush(Muted, 10.0f, FVector2f(20, 20));
	Focus = FSlateRoundedBoxBrush(None, Corner + 2, Lime, 2.0f);
	LimeBar = FSlateColorBrush(Lime);
	LineBar = FSlateColorBrush(Line);
	Marker = FSlateRoundedBoxBrush(FLinearColor(0, 0, 0, 0.35f), 9.0f, Lime, 3.0f, FVector2f(18, 18));
}

FSlateFontInfo FZoomiesLook::Big(float Pixels, int32 Spacing) const { return Make(Letters, TEXT("Bold"), Pixels, Spacing); }
FSlateFontInfo FZoomiesLook::Body(float Pixels) const { return Make(Words, TEXT("Regular"), Pixels); }
FSlateFontInfo FZoomiesLook::Medium(float Pixels) const { return Make(Words, TEXT("Medium"), Pixels); }
FSlateFontInfo FZoomiesLook::Bold(float Pixels) const { return Make(Words, TEXT("Bold"), Pixels); }

namespace ZoomiesParts
{
	TSharedRef<SWidget> Text(const TAttribute<FText>& Words, const FSlateFontInfo& Font, const FLinearColor& Colour, bool bWrap)
	{
		return SNew(STextBlock).Text(Words).Font(Font).ColorAndOpacity(Colour).AutoWrapText(bWrap).LineHeightPercentage(bWrap ? 1.12f : 1.0f);
	}

	static FOnClicked Click(FSimpleDelegate Do)
	{
		return FOnClicked::CreateLambda([Do] { Do.ExecuteIfBound(); return FReply::Handled(); });
	}

	TSharedRef<SWidget> StrongButton(const TAttribute<FText>& Words, FSimpleDelegate Do, bool bArrow)
	{
		const FZoomiesLook& Look = FZoomiesLook::Get();
		return SNew(SZoomiesButton).ContentPadding(0).ButtonStyle(&Look.Strong).VAlign(VAlign_Center).OnClicked(Click(Do))
			[
				SNew(SHorizontalBox)
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center)[ Text(Words, Look.Bold(22), Look.Ink) ]
				+ SHorizontalBox::Slot().AutoWidth().VAlign(VAlign_Center).Padding(bArrow ? 18 : 0, 0, 0, 0)
				[ Text(bArrow ? INVTEXT("\u2197") : FText::GetEmpty(), Look.Bold(26), Look.Ink) ]
			];
	}

	TSharedRef<SWidget> QuietButton(const TAttribute<FText>& Words, FSimpleDelegate Do)
	{
		const FZoomiesLook& Look = FZoomiesLook::Get();
		return SNew(SZoomiesButton).ContentPadding(0).ButtonStyle(&Look.Quiet).VAlign(VAlign_Center).OnClicked(Click(Do))[ Text(Words, Look.Medium(18), Look.Paper) ];
	}

	TSharedRef<SWidget> BareButton(const TAttribute<FText>& Words, const FSlateFontInfo& Font, const FLinearColor& Colour, FSimpleDelegate Do)
	{
		const FZoomiesLook& Look = FZoomiesLook::Get();
		const TSharedRef<SZoomiesButton> Button = SNew(SZoomiesButton).ContentPadding(0).ButtonStyle(&Look.Bare).OnClicked(Click(Do));
		const TWeakPtr<SZoomiesButton> Weak = Button;
		Button->SetContent(SNew(STextBlock).Text(Words).Font(Font).ColorAndOpacity_Lambda([Weak, Colour, &Look]
		{
			const TSharedPtr<SZoomiesButton> Pin = Weak.Pin();
			return FSlateColor(Pin && Pin->IsLit() ? Look.Lime : Colour);
		}));
		return Button;
	}

	TSharedRef<SWidget> KeyCap(const FText& Key, float Pixels, bool bWaiting)
	{
		const FZoomiesLook& Look = FZoomiesLook::Get();
		return SNew(SBox).MinDesiredWidth(Pixels * 1.9f).HeightOverride(Pixels * 1.9f)
			[
				SNew(SBorder).BorderImage(bWaiting ? &Look.CapWaitingBrush : &Look.CapBrush).Padding(FMargin(Pixels * 0.5f, 0)).HAlign(HAlign_Center).VAlign(VAlign_Center)
				[ Text(Key, Look.Bold(Pixels), bWaiting ? Look.Ink : Look.Paper) ]
			];
	}

	TSharedRef<SWidget> KeyCaps(const TArray<FText>& Keys, float Pixels)
	{
		const TSharedRef<SHorizontalBox> Row = SNew(SHorizontalBox);
		for (int32 Index = 0; Index < Keys.Num(); ++Index)
		{
			Row->AddSlot().AutoWidth().VAlign(VAlign_Center).Padding(Index > 0 ? 6 : 0, 0, 0, 0)[ KeyCap(Keys[Index], Pixels) ];
		}
		return Row;
	}

	TSharedRef<SWidget> Fading(TFunction<float()> Strength, TSharedRef<SWidget> Inside)
	{
		return SNew(SBorder).BorderImage(FStyleDefaults::GetNoBrush()).Padding(0)
			.Visibility_Lambda([Strength] { return Strength() > 0.0f ? EVisibility::HitTestInvisible : EVisibility::Hidden; })
			.ColorAndOpacity_Lambda([Strength] { return FLinearColor(1, 1, 1, FMath::Clamp(Strength(), 0.0f, 1.0f)); })
			[ Inside ];
	}

	TSharedRef<SWidget> Progress(const TAttribute<float>& Share)
	{
		const FZoomiesLook& Look = FZoomiesLook::Get();
		return SNew(SBox).HeightOverride(4.0f)
			[
				SNew(SOverlay)
				+ SOverlay::Slot()[ SNew(SImage).Image(&Look.LineBar) ]
				+ SOverlay::Slot()
				[
					SNew(SImage).Image(&Look.LimeBar).RenderTransformPivot(FVector2D(0, 0.5))
					.RenderTransform_Lambda([Share]() -> TOptional<FSlateRenderTransform>
					{ return FSlateRenderTransform(FScale2D(FMath::Clamp(Share.Get(), 0.0f, 1.0f), 1.0f)); })
				]
			];
	}
}
