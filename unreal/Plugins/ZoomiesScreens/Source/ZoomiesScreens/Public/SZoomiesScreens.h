#pragma once

#include "CoreMinimal.h"
#include "Animation/CurveSequence.h"
#include "Widgets/SCompoundWidget.h"
#include "ZoomiesScreensHost.h"

class SBox;
class SEditableTextBox;
class SScrollBox;

/** The pages. Welcome, Pause and Places are the ones the game opens; the others open from them. */
enum class EZoomiesPage : uint8 { Welcome, Pause, Places, Settings, Controls, Google, Credits, Quest };

/** The welcome screen and the menus. One widget, which changes pages by itself and asks the host for everything else. */
class ZOOMIESSCREENS_API SZoomiesScreens : public SCompoundWidget
{
public:
	SLATE_BEGIN_ARGS(SZoomiesScreens) : _Start(EZoomiesPage::Welcome) {}
		SLATE_ARGUMENT(EZoomiesPage, Start)
		/** The key that opened it closes it too, like Esc, except where somebody types. */
		SLATE_ARGUMENT(FKey, CloseKey)
	SLATE_END_ARGS()

	void Construct(const FArguments& Args, TSharedRef<IZoomiesScreensHost> InHost);
	/** Opens a page. With bOnTop, Back leads to the page before it. */
	void Show(EZoomiesPage Page, bool bOnTop = true);
	EZoomiesPage GetPage() const { return Pages.Last(); }
	bool IsWelcome() const { return Pages[0] == EZoomiesPage::Welcome; }

	/** On the welcome screen: down to a place on the globe. The screen shows the trip from then on. */
	void Dive(double Lat, double Lon);
	/** The globe has come down, and may melt into the real Earth. */
	bool IsDiveDone() const { return Planet.IsDiveDone(); }
	/** 1 to 0 while the whole welcome screen melts away. */
	void SetMelt(float Strength) { SetRenderOpacity(Strength); }

	virtual bool SupportsKeyboardFocus() const override { return true; }
	virtual void Tick(const FGeometry& Geometry, double Time, float Seconds) override;
	virtual FReply OnPreviewKeyDown(const FGeometry& Geometry, const FKeyEvent& Event) override;
	virtual FReply OnKeyDown(const FGeometry& Geometry, const FKeyEvent& Event) override;
	virtual FReply OnPreviewMouseButtonDown(const FGeometry& Geometry, const FPointerEvent& Event) override;
	virtual FReply OnFocusReceived(const FGeometry& Geometry, const FFocusEvent& Event) override;

private:
	void Fill();
	void Back();

	TSharedRef<SWidget> MakeWelcome();
	TSharedRef<SWidget> MakePause();
	TSharedRef<SWidget> MakePlaces();
	TSharedRef<SWidget> MakeSettings();
	TSharedRef<SWidget> MakeControls();
	TSharedRef<SWidget> MakeGoogle();
	TSharedRef<SWidget> MakeCredits();
	TSharedRef<SWidget> MakeQuest();

	TSharedRef<SWidget> Sheet(const FText& Title, float Width, TSharedRef<SWidget> Body, TSharedPtr<SWidget> Foot = nullptr);
	TSharedRef<SWidget> PlaceBar(float Height);
	TSharedRef<SWidget> SpotRow();
	TSharedRef<SWidget> SpotButton(const FZoomiesScreenSpot& Spot);
	TSharedRef<SWidget> FeaturedCard(const FZoomiesScreenSpot& Spot);
	TSharedRef<SWidget> SettingRow(int32 Index);
	TSharedRef<SWidget> ControlRow(int32 Index);
	TSharedRef<SWidget> NoteLine();
	TSharedRef<SWidget> Words(const FText& Text, float Pixels, const FLinearColor& Colour);
	FSimpleDelegate Open(EZoomiesPage Page);

	void Search();
	void Pick(const FZoomiesScreenSpot& Spot);
	void PointAt(const FZoomiesScreenSpot& Spot);
	void SaveKey();
	void Listen(int32 Control);
	void Hear(const FKey& Key);

	TSharedPtr<IZoomiesScreensHost> Host;
	TArray<EZoomiesPage> Pages;
	TSharedPtr<SBox> Holder;
	TSharedPtr<SEditableTextBox> PlaceBox;
	TSharedPtr<SEditableTextBox> KeyBox;
	TSharedPtr<SWidget> FirstFocus;
	TArray<FZoomiesSettingRow> Settings;
	TArray<FZoomiesControlRow> Controls;
	TArray<TSharedPtr<SBox>> CapHolders;
	TArray<TSharedPtr<struct FSlateBrush>> Pictures;

	FZoomiesPlanetMotion Planet;
	/** The place somebody points at, or picked. */
	TOptional<FZoomiesScreenSpot> Marked;
	float Aspect = 1.6f;
	float ShadeStrength = 1.0f;
	float ShadeShare = 0.62f;

	FCurveSequence Opening;
	FKey CloseKey;
	FText Note;
	FString Remembered;
	int32 Listening = INDEX_NONE;
	bool bSearching = false;
	bool bDived = false;
	bool bKeySaved = false;
};
