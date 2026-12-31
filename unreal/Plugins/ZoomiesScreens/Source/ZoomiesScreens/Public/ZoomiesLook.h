#pragma once

#include "CoreMinimal.h"
#include "Fonts/SlateFontInfo.h"
#include "Framework/SlateDelegates.h"
#include "Styling/SlateTypes.h"
#include "Widgets/Input/SButton.h"

/** The game's colours, type and buttons. Sizes are pixels on a picture 1,080 high. */
class ZOOMIESSCREENS_API FZoomiesLook
{
public:
	static const FZoomiesLook& Get();

	/** The big condensed letters of the title. */
	FSlateFontInfo Big(float Pixels, int32 Spacing = 0) const;
	FSlateFontInfo Body(float Pixels) const;
	FSlateFontInfo Medium(float Pixels) const;
	FSlateFontInfo Bold(float Pixels) const;

	FLinearColor Night, Paper, Lime, LimeOver, Ink, Muted, Line, Panel, Field, Warm;

	FButtonStyle Strong, Quiet, Bare, Card;
	FEditableTextBoxStyle FieldStyle;
	FSliderStyle Slider;
	FScrollBarStyle ScrollBar;
	FSlateBrush PanelBrush, HudBrush, CapBrush, CapWaitingBrush, SwitchOn, SwitchOff, Knob, KnobOff, Focus, LimeBar, LineBar, Marker;

private:
	FZoomiesLook();
	TSharedPtr<FCompositeFont> Letters;
	TSharedPtr<FCompositeFont> Words;
};

/** A button that shows when the keyboard is on it: a lime ring, or for words alone the colour of the words. */
class ZOOMIESSCREENS_API SZoomiesButton : public SButton
{
public:
	virtual const FSlateBrush* GetFocusBrush() const override { return GetBorderImage() && GetBorderImage()->DrawAs == ESlateBrushDrawType::NoDrawType ? nullptr : &FZoomiesLook::Get().Focus; }
	bool IsLit() const { return IsHovered() || HasKeyboardFocus(); }
};

namespace ZoomiesParts
{
	ZOOMIESSCREENS_API TSharedRef<SWidget> Text(const TAttribute<FText>& Words, const FSlateFontInfo& Font, const FLinearColor& Colour, bool bWrap = false);
	/** Lime, for the one thing to do next. */
	ZOOMIESSCREENS_API TSharedRef<SWidget> StrongButton(const TAttribute<FText>& Words, FSimpleDelegate Do, bool bArrow = false);
	ZOOMIESSCREENS_API TSharedRef<SWidget> QuietButton(const TAttribute<FText>& Words, FSimpleDelegate Do);
	/** Words only. They light up under the mouse. */
	ZOOMIESSCREENS_API TSharedRef<SWidget> BareButton(const TAttribute<FText>& Words, const FSlateFontInfo& Font, const FLinearColor& Colour, FSimpleDelegate Do);
	ZOOMIESSCREENS_API TSharedRef<SWidget> KeyCap(const FText& Key, float Pixels = 17.0f, bool bWaiting = false);
	ZOOMIESSCREENS_API TSharedRef<SWidget> KeyCaps(const TArray<FText>& Keys, float Pixels = 17.0f);
	/** Shows what is inside at this strength, 0 to 1. */
	ZOOMIESSCREENS_API TSharedRef<SWidget> Fading(TFunction<float()> Strength, TSharedRef<SWidget> Inside);
	/** A thin line that fills from the left. */
	ZOOMIESSCREENS_API TSharedRef<SWidget> Progress(const TAttribute<float>& Share);
}
