#include "ZoomiesPlayer.h"

#include "Engine/GameInstance.h"
#include "Engine/GameViewportClient.h"
#include "Engine/LocalPlayer.h"
#include "Camera/PlayerCameraManager.h"
#include "Engine/World.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "InputMappingContext.h"
#include "Kismet/KismetSystemLibrary.h"
#include "PlaceSearch.h"
#include "Styling/CoreStyle.h"
#include "TimerManager.h"
#include "Widgets/SOverlay.h"
#include "Widgets/Text/STextBlock.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesFlyer.h"
#include "ZoomiesGlobe.h"
#include "ZoomiesInput.h"
#include "ZoomiesMenu.h"
#include "ZoomiesMusic.h"
#include "ZoomiesPace.h"
#include "ZoomiesPlaces.h"
#include "ZoomiesPortals.h"
#include "ZoomiesQuest.h"

#define LOCTEXT_NAMESPACE "ZoomiesPlayer"

namespace
{
	constexpr double Fall = 1500.0;        // metres; ZoomiesFlight is tuned for 13 seconds of this
	constexpr double BlindHeight = 5000.0; // metres, where the ground's height is unknown
	constexpr float LongestWait = 25.0f;   // seconds to find out; homes take 5 to 15 to build
	constexpr double ShaderWait = 90.0;    // seconds more, at most, while Unreal prepares shaders for the first time
}

void AZoomiesPlayer::BeginPlay()
{
	Super::BeginPlay();
	if (!IsLocalController()) return;

	if (UEnhancedInputLocalPlayerSubsystem* Input = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(GetLocalPlayer()))
	{
		Input->AddMappingContext(GetGameInstance()->GetSubsystem<UZoomiesInput>()->GetKeys(), 0);
	}

	Globe = GetWorld()->SpawnActor<AZoomiesGlobe>();
	Globe->GoTo(-95.0, 20.0);
	if (UZoomiesPortals* Portals = UZoomiesPortals::Get(this)) Portals->OnPassed.AddUObject(this, &AZoomiesPlayer::PassThrough);
	if (UZoomiesQuest* Quest = UZoomiesQuest::Get(this)) Quest->OnThrown.AddUObject(this, &AZoomiesPlayer::ThrowTo);
	if (AZoomiesFlyer* Hero = Flyer()) Hero->WatchFromSpace();

	const FSlateFontInfo Small = FCoreStyle::GetDefaultFontStyle("Regular", 10);
	const auto Shown = [this] { return bDropped && !Menu ? EVisibility::HitTestInvisible : EVisibility::Collapsed; };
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
	if (UZoomiesPortals* Portals = UZoomiesPortals::Get(this)) Portals->OnPassed.RemoveAll(this);
	if (UZoomiesQuest* Quest = UZoomiesQuest::Get(this)) Quest->OnThrown.RemoveAll(this);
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
	}
}

void AZoomiesPlayer::PlayerTick(float Seconds)
{
	Super::PlayerTick(Seconds);
	const bool bFlying = bDropped && !Menu;
	UZoomiesPace* Pace = UZoomiesPace::Get(this);
	if (Globe)
	{
		Globe->SetHurry(!bFlying);
		if (Pace) Globe->SetCoarseness(Pace->GetGround());
	}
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
		.bCanResume(bDropped)
		.Wonders(Wonders)
		.OnWonder_Lambda([Weak](int32 Visit) { if (Weak.IsValid()) Weak->VisitWonder(Visit); })
		.Music(UZoomiesMusic::Get(this))
		.Quest(UZoomiesQuest::Get(this))
		.OnPlace_Lambda([Weak](const FPlace& Place) { if (Weak.IsValid()) Weak->DropAt(Place); })
		.OnResume_Lambda([Weak] { if (Weak.IsValid() && !Weak->bFinding) Weak->CloseMenu(); })
		.OnKeyChanged_Lambda([Weak]
		{
			if (!Weak.IsValid() || !Weak->Globe) return;
			Weak->Globe->ReloadGround();
			// The new ground has to stay hidden while he is inside a wonder.
			const UZoomiesPortals* Portals = UZoomiesPortals::Get(Weak.Get());
			if (Portals && Portals->IsInside()) Weak->Globe->SetShown(false);
		})
		.OnQuit_Lambda([Weak] { if (Weak.IsValid()) UKismetSystemLibrary::QuitGame(Weak.Get(), Weak.Get(), EQuitPreference::Quit, false); })
		.Trouble_Lambda([Weak] { return Weak.IsValid() && Weak->Globe ? Weak->Globe->GetTrouble() : FText::GetEmpty(); });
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

	SetShowMouseCursor(false);
	SetInputMode(FInputModeGameOnly());
	if (AZoomiesFlyer* Hero = Flyer()) Hero->SetFrozen(false);
}

void AZoomiesPlayer::DropAt(const FPlace& Place)
{
	AZoomiesFlyer* Hero = Flyer();
	if (!Hero || !Globe) return;

	ComeHome();
	Globe->GoTo(Place.Lon, Place.Lat);
	if (UZoomiesPlaces* Places = UZoomiesPlaces::Get(this)) Places->PrepareFor(Place.Lon, Place.Lat);
	Hero->WatchFromSpace();
	if (UZoomiesPace* Pace = UZoomiesPace::Get(this)) Pace->Depart();
	bFinding = true;
	Patience = GetWorld()->GetRealTimeSeconds() + LongestWait + ShaderWait;

	const int32 This = ++Asked;
	const TWeakObjectPtr<AZoomiesPlayer> Weak(this);
	const auto Go = [Weak, This, Lon = Place.Lon, Lat = Place.Lat](TOptional<double> Height)
	{
		if (Weak.IsValid() && Weak->bFinding && Weak->Asked == This) Weak->StartFall(Lon, Lat, Height);
	};
	GetWorldTimerManager().SetTimer(GivingUp, FTimerDelegate::CreateLambda([Go] { Go({}); }), LongestWait, false);
	Globe->FindHeight(Place.Lon, Place.Lat, Go);
}

void AZoomiesPlayer::StartFall(double Lon, double Lat, TOptional<double> GroundHeight)
{
	GetWorldTimerManager().ClearTimer(GivingUp);
	// The very first time, the homes have only now told Unreal which shaders they need. Falling would be a slide show.
	const UZoomiesPace* Pace = UZoomiesPace::Get(this);
	if (Pace && Pace->IsPreparing() && GetWorld()->GetRealTimeSeconds() < Patience)
	{
		const auto Again = [this, This = Asked, Lon, Lat, GroundHeight] { if (bFinding && Asked == This) StartFall(Lon, Lat, GroundHeight); };
		GetWorldTimerManager().SetTimer(GivingUp, FTimerDelegate::CreateWeakLambda(this, Again), 0.5f, false);
		return;
	}
	bFinding = false;
	AZoomiesFlyer* Hero = Flyer();
	if (!Hero) return;

	const UZoomiesEarth* Earth = UZoomiesEarth::Get(this);
	const double Height = GroundHeight ? *GroundHeight + Fall : BlindHeight;
	bDropped = true;
	CloseMenu();
	Hero->StartDrop(Earth->GeoToWorld(Lon, Lat, Height));
}

void AZoomiesPlayer::VisitWonder(int32 Visit)
{
	AZoomiesFlyer* Hero = Flyer();
	const UZoomiesPortals* Portals = UZoomiesPortals::Get(this);
	if (!Hero || !Globe || !Portals) return;
	const TArray<FZoomiesVisit> Visits = Portals->GetVisits();
	if (!Visits.IsValidIndex(Visit)) return;

	ComeHome();
	Globe->GoTo(Visits[Visit].Lon, Visits[Visit].Lat);
	bFinding = false; // an earlier drop may still be waiting for its ground
	GetWorldTimerManager().ClearTimer(GivingUp);
	FVector From, Heading;
	if (!Portals->GetStart(Visit, From, Heading)) return;
	if (UZoomiesPace* Pace = UZoomiesPace::Get(this)) Pace->Depart();
	bDropped = true;
	CloseMenu();
	Hero->HoverAt(From, Heading);
	if (PlayerCameraManager) PlayerCameraManager->SetGameCameraCutThisFrame();
}

void AZoomiesPlayer::PassThrough(const FZoomiesPassage& Passage)
{
	// The light of the gate covers the moment in which one world is swapped for the other.
	Flash();
	if (Globe) Globe->SetShown(!Passage.bInto);
	if (UZoomiesPace* Pace = UZoomiesPace::Get(this)) Pace->Enter(Passage.bInto);
	if (AZoomiesFlyer* Hero = Flyer()) Hero->PassThrough(Passage);
}

void AZoomiesPlayer::Flash()
{
	if (!PlayerCameraManager) return;
	PlayerCameraManager->StartCameraFade(1, 0, 1.1f, FLinearColor(1, 0.95f, 0.85f), false, false);
	// The eye would need ten seconds to get used to the other world's light. After a cut it does so at once.
	PlayerCameraManager->SetGameCameraCutThisFrame();
}

void AZoomiesPlayer::ThrowTo(const FZoomiesThrow& There)
{
	AZoomiesFlyer* Hero = Flyer();
	if (!Hero || !Globe) return;
	Flash();
	Globe->GoTo(There.Lon, There.Lat);
	const FTransform Place = UZoomiesEarth::Get(this)->PlaceToWorld(There.Lon, There.Lat, There.Altitude);
	Hero->FlyFrom(Place.GetLocation(), Place.TransformVectorNoScale(There.Velocity));
}

void AZoomiesPlayer::ComeHome()
{
	UZoomiesPortals* Portals = UZoomiesPortals::Get(this);
	if (!Portals || !Portals->IsInside()) return;
	Portals->Leave();
	Globe->SetShown(true);
}

FText AZoomiesPlayer::Reading() const
{
	const AZoomiesFlyer* Hero = Flyer();
	if (!Hero || !Globe) return FText::GetEmpty();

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
	if (Hero->IsWaiting()) return LOCTEXT("Waiting", "Waiting for the ground to load");
	if (State.bOpeningFall) return FText::Format(Two, LOCTEXT("Falling", "G opens the parachute"), Speed);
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
	if (!Globe || Globe->HasGoogle()) return Song;
	const FText Photos = LOCTEXT("Credits", "Imagery: EOxCloudless by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2025, CC BY-NC-SA 4.0); USDA / USGS The National Map. Heights: Mapzen Terrain Tiles");
	return FText::Format(LOCTEXT("Both", "{0}\n{1}"), Song, Photos);
}

#undef LOCTEXT_NAMESPACE
