#include "ZoomiesPlayer.h"

#include "Engine/GameInstance.h"
#include "Engine/GameViewportClient.h"
#include "Engine/LocalPlayer.h"
#include "Engine/World.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "InputMappingContext.h"
#include "Kismet/KismetSystemLibrary.h"
#include "PlaceSearch.h"
#include "Styling/CoreStyle.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesFlyer.h"
#include "ZoomiesGlobe.h"
#include "ZoomiesInput.h"
#include "ZoomiesMenu.h"
#include "ZoomiesMusic.h"
#include "ZoomiesPace.h"
#include "ZoomiesPortals.h"
#include "ZoomiesStage.h"
#include "ZoomiesTrip.h"

#define LOCTEXT_NAMESPACE "ZoomiesPlayer"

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
	// He is on his way, so no screen stays in front of it.
	Stage->OnTrip.AddWeakLambda(this, [this](const FZoomiesSpot&) { CloseMenu(); });

	const FSlateFontInfo Small = FCoreStyle::GetDefaultFontStyle("Regular", 10);
	const auto Shown = [this] { return !IsWelcome() && !Menu ? EVisibility::HitTestInvisible : EVisibility::Collapsed; };
	Display = SNew(SOverlay)
		.Visibility(EVisibility::HitTestInvisible)
		+ SOverlay::Slot().HAlign(HAlign_Center).VAlign(VAlign_Bottom).Padding(0, 0, 0, 40)
		[
			SNew(STextBlock)
			.Visibility_Lambda(Shown)
			.Font(FCoreStyle::GetDefaultFontStyle("Bold", 18))
			.ShadowOffset(FVector2D(1, 1))
			.Justification(ETextJustify::Center)
			.Text_Lambda([this] { return Reading(); })
		]
		+ SOverlay::Slot().HAlign(HAlign_Right).VAlign(VAlign_Bottom).Padding(0, 0, 12, 8)
		[
			SNew(STextBlock).Font(Small).ColorAndOpacity(FLinearColor(1, 1, 1, 0.7f)).ShadowOffset(FVector2D(1, 1)).Justification(ETextJustify::Right)
			.Text_Lambda([this] { return Credits(); })
		];
	GetWorld()->GetGameViewport()->AddViewportWidgetContent(Display.ToSharedRef(), 1);
	OpenMenu();
}

void AZoomiesPlayer::EndPlay(const EEndPlayReason::Type Reason)
{
	if (Stage) Stage->OnTrip.RemoveAll(this);
	if (UGameViewportClient* View = GetWorld()->GetGameViewport())
	{
		if (Menu) View->RemoveViewportWidgetContent(Menu.ToSharedRef());
		if (Display) View->RemoveViewportWidgetContent(Display.ToSharedRef());
	}
	Menu.Reset();
	Display.Reset();
	Super::EndPlay(Reason);
}

void AZoomiesPlayer::SetupInputComponent()
{
	Super::SetupInputComponent();
	const UZoomiesInput* Actions = GetGameInstance()->GetSubsystem<UZoomiesInput>();
	if (UEnhancedInputComponent* Input = Cast<UEnhancedInputComponent>(InputComponent))
	{
		Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Pause), ETriggerEvent::Started,
			[this](const FInputActionValue&) { if (!Menu) OpenMenu(); });
		Input->BindActionValueLambda(Actions->Find(ZoomiesActions::FreeMouse), ETriggerEvent::Started,
			[this](const FInputActionValue&) { if (!Menu) FreeMouse(!bMouseFree); });
	}
}

void AZoomiesPlayer::PlayerTick(float Seconds)
{
	Super::PlayerTick(Seconds);
	const bool bFlying = Stage && (Stage->GetStage() == EZoomiesStage::Fall || Stage->GetStage() == EZoomiesStage::Free) && !Menu;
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

void AZoomiesPlayer::OpenMenu()
{
	if (Menu) return;
	// Keys held now would otherwise still count as held when play goes on.
	FlushPressedKeys();
	// The game goes on loading ground behind the menu, so only the flyer stops.
	if (AZoomiesFlyer* Hero = Flyer()) Hero->SetFrozen(true);

	const TWeakObjectPtr<AZoomiesPlayer> Weak(this);
	TArray<FText> Wonders;
	if (const UZoomiesPortals* Portals = UZoomiesPortals::Get(this))
	{
		for (const FZoomiesVisit& Visit : Portals->GetVisits()) Wonders.Add(Visit.Title);
	}
	Menu = SNew(SZoomiesMenu)
		.bCanResume(!IsWelcome())
		.Wonders(Wonders)
		.OnWonder_Lambda([Weak](int32 Visit) 
		{
			if (!Weak.IsValid()) return;
			Weak->Trip->VisitWonder(Visit);
			Weak->CloseMenu();
		})
		.Music(UZoomiesMusic::Get(this))
		.OnPlace_Lambda([Weak](const FPlace& Place)
		{
			if (!Weak.IsValid()) return;
			FZoomiesSpot Spot;
			Spot.Title = FText::FromString(Place.Name);
			Spot.Lon = Place.Lon;
			Spot.Lat = Place.Lat;
			Weak->Stage->Go(Spot);
		})
		.OnResume_Lambda([Weak] { if (Weak.IsValid()) Weak->CloseMenu(); })
		.OnKeyChanged_Lambda([Weak] { if (Weak.IsValid()) Weak->Trip->ReloadGround(); })
		.OnQuit_Lambda([Weak] { if (Weak.IsValid()) UKismetSystemLibrary::QuitGame(Weak.Get(), Weak.Get(), EQuitPreference::Quit, false); })
		.Trouble_Lambda([Weak] { return Weak.IsValid() && Weak->Trip->GetGlobe() ? Weak->Trip->GetGlobe()->GetTrouble() : FText::GetEmpty(); });
	GetWorld()->GetGameViewport()->AddViewportWidgetContent(Menu.ToSharedRef(), 10);

	SetShowMouseCursor(true);
	FInputModeUIOnly Mode;
	Mode.SetWidgetToFocus(Menu);
	SetInputMode(Mode);
}

void AZoomiesPlayer::CloseMenu()
{
	if (!Menu) return;
	// Keep it alive until its own click has been dealt with.
	const TSharedPtr<SZoomiesMenu> Closing = Menu;
	Menu.Reset();
	GetWorld()->GetGameViewport()->RemoveViewportWidgetContent(Closing.ToSharedRef());

	PlayOn();
	if (AZoomiesFlyer* Hero = Flyer()) Hero->SetFrozen(false);
}

FText AZoomiesPlayer::Reading() const
{
	const AZoomiesFlyer* Hero = Flyer();
	const AZoomiesGlobe* Globe = Trip->GetGlobe();
	if (!Hero || !Globe || !Stage) return FText::GetEmpty();
	if (Stage->GetStage() == EZoomiesStage::Travel) return Stage->GetWords();

	const FZoomiesFlightState& State = Hero->Flight->GetState();
	// With nothing below, the flight reports a very large clearance.
	const double Feet = FMath::Min(State.Clearance, FMath::Max(0.0, State.SeaHeight)) * 3.28084;
	const FText Speed = FText::Format(LOCTEXT("Reading", "{0} mph     {1} ft"),
		FText::AsNumber(FMath::RoundToInt(State.Speed * 2.23694)), FText::AsNumber(FMath::RoundToInt(Feet)));
	const FText Two = LOCTEXT("Two", "{0}\n{1}");
	const UZoomiesPortals* Portals = UZoomiesPortals::Get(this);
	if (Portals && !Portals->GetWords().IsEmpty()) return FText::Format(Two, Portals->GetWords(), Speed);
	if (Portals && Portals->IsInside()) return Speed;
	if (!Globe->GetTrouble().IsEmpty()) return FText::Format(Two, Globe->GetTrouble(), Speed);
	if (Hero->IsWaiting()) return LOCTEXT("Waiting", "Waiting for the ground to load. Space flies on");
	if (State.Move == EZoomiesMove::Swimming) return FText::Format(Two, LOCTEXT("Swimming", "C dives, Space bursts out"), Speed);
	if (State.Move == EZoomiesMove::Underwater) return FText::Format(Two, LOCTEXT("Diving", "Space bursts out"), Speed);
	if (State.bOverWater && State.Move == EZoomiesMove::Flight && State.Clearance < 15.0) return FText::Format(Two, LOCTEXT("OverWater", "C goes into the water"), Speed);
	return Speed;
}

FText AZoomiesPlayer::Credits() const
{
	const UZoomiesMusic* Music = UZoomiesMusic::Get(this);
	const FText Cars = LOCTEXT("Cars", "Map: OpenStreetMap contributors (ODbL), OpenFreeMap, OpenMapTiles. Parked cars: Generic passenger car pack by Comrade1280 and the CARLA simulator, both CC BY 4.0, changed for this game");
	const FText Song = Music && !Music->GetCredit().IsEmpty() ? FText::Format(LOCTEXT("Both", "{0}\n{1}"), Music->GetCredit(), Cars) : Cars;
	// Cesium shows Google's own credits. These are for the photos used without a key.
	const AZoomiesGlobe* Globe = Trip->GetGlobe();
	if (!Globe || Globe->HasGoogle()) return Song;
	const FText Photos = LOCTEXT("Credits", "Imagery: EOxCloudless by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2025, CC BY-NC-SA 4.0); USDA / USGS The National Map. Heights: Mapzen Terrain Tiles");
	return FText::Format(LOCTEXT("Both", "{0}\n{1}"), Song, Photos);
}

#undef LOCTEXT_NAMESPACE
