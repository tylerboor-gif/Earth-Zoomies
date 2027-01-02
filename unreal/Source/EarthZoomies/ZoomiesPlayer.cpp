#include "ZoomiesPlayer.h"

#include "Engine/Engine.h"
#include "Engine/GameInstance.h"
#include "Engine/GameViewportClient.h"
#include "Engine/LocalPlayer.h"
#include "Engine/World.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "InputMappingContext.h"
#include "GameFramework/GameUserSettings.h"
#include "SZoomiesFlightView.h"
#include "SZoomiesScreens.h"
#include "ZoomiesDisplay.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesFlyer.h"
#include "ZoomiesGlobe.h"
#include "ZoomiesInput.h"
#include "ZoomiesPace.h"
#include "ZoomiesQuest.h"
#include "ZoomiesScreensLink.h"
#include "ZoomiesSettings.h"
#include "ZoomiesStage.h"
#include "ZoomiesTrip.h"

#define LOCTEXT_NAMESPACE "ZoomiesPlayer"

namespace
{
	const FName FullScreen(TEXT("FullScreen"));
	const FName Buildings(TEXT("Buildings")); // choice: 0 Google's, 1 our own
	constexpr float MeltSeconds = 0.35f;

	FKey KeyOf(const UZoomiesInput& Input, FName Action)
	{
		const FZoomiesControl* Control = Input.GetControls().FindByPredicate([Action](const FZoomiesControl& One) { return One.Action == Action; });
		return Control && !Control->Keys.IsEmpty() ? Control->Keys[0] : FKey();
	}
}

AZoomiesPlayer::AZoomiesPlayer()
{
	Trip = CreateDefaultSubobject<UZoomiesTrip>(TEXT("Trip"));
}

void AZoomiesPlayer::BeginPlay()
{
	Super::BeginPlay();
	if (!IsLocalController()) return;

	if (UEnhancedInputLocalPlayerSubsystem* Input = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(GetLocalPlayer()))
	{
		Input->AddMappingContext(GetGameInstance()->GetSubsystem<UZoomiesInput>()->GetKeys(), 0);
	}

	Stage = UZoomiesStage::Get(this);
	Link = MakeShared<FZoomiesScreensLink>(*this);
	Display = MakeShared<FZoomiesDisplay>(*this);
	// He is on his way, so no screen stays in front of it.
	Stage->OnTrip.AddWeakLambda(this, [this](const FZoomiesSpot& Spot)
	{
		if (Screens && Screens->IsWelcome()) Leave(Spot.Lat, Spot.Lon);
		else CloseScreens();
	});
	Stage->OnSaid.AddWeakLambda(this, [this](const FText& Words, float Seconds) { Display->GetWidget()->Say(Words, Seconds); });
	if (UZoomiesSettings* Settings = UZoomiesSettings::Get(this))
	{
		Settings->OnChanged.AddUObject(this, &AZoomiesPlayer::Follow);
		if (Settings->Find(FullScreen) && Settings->IsOn(FullScreen)) Follow(FullScreen);
		if (Settings->Find(Buildings)) Follow(Buildings);
	}
	GetWorld()->GetGameViewport()->AddViewportWidgetContent(Display->GetWidget(), 1);
	Open(EZoomiesPage::Welcome);
}

void AZoomiesPlayer::EndPlay(const EEndPlayReason::Type Reason)
{
	if (Stage)
	{
		Stage->OnTrip.RemoveAll(this);
		Stage->OnSaid.RemoveAll(this);
	}
	if (UZoomiesSettings* Settings = UZoomiesSettings::Get(this)) Settings->OnChanged.RemoveAll(this);
	if (UGameViewportClient* View = GetWorld()->GetGameViewport())
	{
		if (Screens) View->RemoveViewportWidgetContent(Screens.ToSharedRef());
		if (Leaving) View->RemoveViewportWidgetContent(Leaving.ToSharedRef());
		if (Display) View->RemoveViewportWidgetContent(Display->GetWidget());
		View->bDisableWorldRendering = false;
	}
	Screens.Reset();
	Leaving.Reset();
	Display.Reset();
	Link.Reset();
	Super::EndPlay(Reason);
}

void AZoomiesPlayer::SetupInputComponent()
{
	Super::SetupInputComponent();
	const UZoomiesInput* Actions = GetGameInstance()->GetSubsystem<UZoomiesInput>();
	if (UEnhancedInputComponent* Input = Cast<UEnhancedInputComponent>(InputComponent))
	{
		Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Pause), ETriggerEvent::Started,
			[this](const FInputActionValue&) { Open(EZoomiesPage::Pause, EKeys::P); });
		Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Help), ETriggerEvent::Started,
			[this, Actions](const FInputActionValue&) { Open(EZoomiesPage::Controls, KeyOf(*Actions, ZoomiesActions::Help)); });
		Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Places), ETriggerEvent::Started,
			[this](const FInputActionValue&) { Open(EZoomiesPage::Places); });
		Input->BindActionValueLambda(Actions->Find(TEXT("Quest")), ETriggerEvent::Started, [this](const FInputActionValue&)
		{
			if (UZoomiesQuest* Quest = UZoomiesQuest::Get(this); Quest && !Screens && !Leaving && !IsWelcome()) Quest->Toggle();
		});
		Input->BindActionValueLambda(Actions->Find(ZoomiesActions::FreeMouse), ETriggerEvent::Started,
			[this](const FInputActionValue&) { if (!Screens) FreeMouse(!bMouseFree); });
	}
}

void AZoomiesPlayer::PlayerTick(float Seconds)
{
	Super::PlayerTick(Seconds);
	TickWelcome(Seconds);
	// A small panel leaves the flight in sight, and so its display.
	const bool bBox = Screens && Screens->GetPage() == EZoomiesPage::Places;
	if (Display) Display->Tick(Seconds, Leaving || (Screens && !bBox), bBox);
	if (UZoomiesQuest* Quest = UZoomiesQuest::Get(this)) Quest->SetScreenOpen(Leaving || Screens);
	const bool bFlying = Stage && (Stage->GetStage() == EZoomiesStage::Fall || Stage->GetStage() == EZoomiesStage::Free) && !Screens;
	UZoomiesPace* Pace = UZoomiesPace::Get(this);
	const AZoomiesFlyer* Hero = Flyer();
	if (!bFlying || !Pace || !Hero) return;
	const FZoomiesFlightState& State = Hero->Flight->GetState();
	// With nothing below, the flight reports a very large clearance.
	Pace->Fly(FMath::Min(State.Clearance, FMath::Max(0.0, State.SeaHeight)));
}

AZoomiesFlyer* AZoomiesPlayer::Flyer() const
{
	return Cast<AZoomiesFlyer>(GetPawn());
}

bool AZoomiesPlayer::IsWelcome() const
{
	return !Stage || Stage->GetStage() == EZoomiesStage::Space;
}

void AZoomiesPlayer::FreeMouse(bool bFree)
{
	bMouseFree = bFree;
	PlayOn();
	const FText Key = GetGameInstance()->GetSubsystem<UZoomiesInput>()->GetKeyText(ZoomiesActions::FreeMouse);
	Stage->Say(bFree ? FText::Format(LOCTEXT("MouseFree", "The mouse is free. Hold a button to look around, {0} to catch it again"), Key) : LOCTEXT("MouseCaught", "The mouse steers"));
}

void AZoomiesPlayer::PlayOn()
{
	SetShowMouseCursor(bMouseFree);
	if (!bMouseFree)
	{
		SetInputMode(FInputModeGameOnly());
		return;
	}
	FInputModeGameAndUI Mode;
	Mode.SetLockMouseToViewportBehavior(EMouseLockMode::DoNotLock);
	Mode.SetHideCursorDuringCapture(true);
	SetInputMode(Mode);
}

void AZoomiesPlayer::Open(EZoomiesPage Page, const FKey& CloseKey)
{
	if (Screens || Leaving) return;
	// Keys held now would otherwise still count as held when play goes on.
	FlushPressedKeys();
	// The game goes on loading ground behind a menu, so only the flyer stops. The small panel for places lets him fly on.
	AZoomiesFlyer* Hero = Flyer();
	if (Hero && Page != EZoomiesPage::Places) Hero->SetFrozen(true);

	Screens = SNew(SZoomiesScreens, Link.ToSharedRef()).Start(Page).CloseKey(CloseKey);
	GetWorld()->GetGameViewport()->AddViewportWidgetContent(Screens.ToSharedRef(), 10);
	SetShowMouseCursor(true);
	FInputModeUIOnly Mode;
	Mode.SetWidgetToFocus(Screens);
	SetInputMode(Mode);
}

void AZoomiesPlayer::CloseScreens()
{
	if (!Screens) return;
	// Keep it alive until its own click has been dealt with.
	const TSharedPtr<SZoomiesScreens> Closing = Screens;
	Screens.Reset();
	UGameViewportClient* View = GetWorld()->GetGameViewport();
	View->RemoveViewportWidgetContent(Closing.ToSharedRef());
	View->bDisableWorldRendering = false;
	if (Closing->IsWelcome()) Stage->bGlobeGone = true;

	PlayOn();
	if (AZoomiesFlyer* Hero = Flyer()) Hero->SetFrozen(false);
}

void AZoomiesPlayer::Leave(double Lat, double Lon)
{
	Leaving = MoveTemp(Screens);
	Screens.Reset();
	Melt = 1.0f;
	Stage->bGlobeGone = false;
	Leaving->Dive(Lat, Lon);
	Leaving->SetVisibility(EVisibility::HitTestInvisible);
	// From now on, so that its first frames, which are slow, stay behind the globe.
	GetWorld()->GetGameViewport()->bDisableWorldRendering = false;
	PlayOn();
	if (AZoomiesFlyer* Hero = Flyer()) Hero->SetFrozen(false);
}

void AZoomiesPlayer::TickWelcome(float Seconds)
{
	UGameViewportClient* View = GetWorld()->GetGameViewport();
	if (Screens && Screens->IsWelcome())
	{
		// The drawn globe hides the world completely, so the graphics chip may rest.
		View->bDisableWorldRendering = Link->GetGlobe() != nullptr;
		return;
	}
	if (!Leaving) return;
	// Without a drawn globe there is nothing to watch going down.
	if (Link->GetGlobe() && !Leaving->IsDiveDone()) return;
	Melt -= FMath::Min(Seconds, 0.05f) / MeltSeconds;
	Leaving->SetMelt(FMath::Max(0.0f, Melt));
	if (Melt > 0.0f) return;
	View->RemoveViewportWidgetContent(Leaving.ToSharedRef());
	Leaving.Reset();
	Stage->bGlobeGone = true;
}

void AZoomiesPlayer::VisitWonder(int32 Visit)
{
	Trip->VisitWonder(Visit);
	CloseScreens();
}

void AZoomiesPlayer::ForgetHints()
{
	Display->ForgetHints();
}

void AZoomiesPlayer::Follow(FName Setting)
{
	if (Setting == Buildings && Trip->GetGlobe()) Trip->GetGlobe()->SetOwnHomes(UZoomiesSettings::Get(this)->GetChoice(Buildings) == 1);
	UGameUserSettings* Window = GEngine ? GEngine->GetGameUserSettings() : nullptr;
	if (Setting != FullScreen || !Window) return;
	const bool bFull = UZoomiesSettings::Get(this)->IsOn(FullScreen);
	Window->SetFullscreenMode(bFull ? EWindowMode::WindowedFullscreen : EWindowMode::Windowed);
	Window->SetScreenResolution(bFull ? Window->GetDesktopResolution() : FIntPoint(1440, 900));
	Window->ApplyResolutionSettings(false);
}

#undef LOCTEXT_NAMESPACE
