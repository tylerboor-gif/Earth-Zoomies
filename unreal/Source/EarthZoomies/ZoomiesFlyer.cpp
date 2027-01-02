#include "ZoomiesFlyer.h"

#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "EnhancedInputComponent.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "ZoomiesBreakable.h"
#include "ZoomiesCharacterComponent.h"
#include "ZoomiesChaseCameraComponent.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesFlightSound.h"
#include "ZoomiesGround.h"
#include "ZoomiesInput.h"
#include "ZoomiesLaserComponent.h"
#include "ZoomiesMusic.h"
#include "ZoomiesPlaces.h"
#include "ZoomiesPortals.h"
#include "ZoomiesSettings.h"
#include "ZoomiesStage.h"
#include "ZoomiesTerrainSubsystem.h"

namespace
{
	constexpr double LookDegrees = 1.2;        // Unreal has already scaled the mouse by 0.07
	constexpr double SpaceHeight = 9000000.0;  // metres
	constexpr double SpaceLat = 22.0;
	constexpr double GateSpeed = 90.0;         // metres a second; any faster, and he would cross a wonder in a blink
}

AZoomiesFlyer::AZoomiesFlyer()
{
	SpaceCamera = CreateDefaultSubobject<UCameraComponent>(TEXT("SpaceCamera"));
	SpaceCamera->SetupAttachment(Capsule);
	SpaceCamera->SetUsingAbsoluteLocation(true);
	SpaceCamera->SetUsingAbsoluteRotation(true);
	SpaceCamera->SetFieldOfView(80.0f);

	Laser = CreateDefaultSubobject<UZoomiesLaserComponent>(TEXT("Laser"));

	Sound = CreateDefaultSubobject<UZoomiesFlightSound>(TEXT("Sound"));
	Sound->SetupAttachment(Capsule);

	Character = CreateDefaultSubobject<UZoomiesCharacterComponent>(TEXT("Character"));
	Character->SetupAttachment(Body);
}

void AZoomiesFlyer::BeginPlay()
{
	// start.sh leaves a part out when the game stopped in it before. One that isn't registered never begins, and does nothing.
	const TPair<const TCHAR*, UActorComponent*> Parts[] = { { TEXT("NoFlyer"), Character }, { TEXT("NoLaser"), Laser }, { TEXT("NoFlightSound"), Sound } };
	for (const auto& [Switch, Part] : Parts)
	{
		if (!FParse::Param(FCommandLine::Get(), Switch)) continue;
		UE_LOG(LogZoomies, Warning, TEXT("%s is left out."), *Part->GetName());
		Part->UnregisterComponent();
	}
	Super::BeginPlay();
	Earth = UZoomiesEarth::Get(this);
	Earth->OnOriginMoved.AddUObject(this, &AZoomiesFlyer::FollowOrigin);
	Portals = UZoomiesPortals::Get(this);
	Terrain = UZoomiesTerrain::Get(this);
	if (UZoomiesBreakEvents* const Events = UZoomiesBreakEvents::Get(this)) Events->OnStruck.AddUObject(this, &AZoomiesFlyer::HearStruck);
	Flight->SetPlanet(this);
	Flight->OnFlightEvent.AddUniqueDynamic(this, &AZoomiesFlyer::HearEvent);
	if (UZoomiesSettings* Settings = UZoomiesSettings::Get(this))
	{
		Settings->OnChanged.AddUObject(this, &AZoomiesFlyer::Follow);
		for (const FName Name : { ZoomiesSettings::Parachute, ZoomiesSettings::FirstPerson, ZoomiesSettings::FieldOfView, ZoomiesSettings::CameraShake }) Follow(Name);
	}
	WatchFromSpace();
}

void AZoomiesFlyer::Follow(FName Setting)
{
	const UZoomiesSettings* Settings = UZoomiesSettings::Get(this);
	if (!Settings) return;
	if (Setting == ZoomiesSettings::Parachute) Flight->bWearsParachute = Settings->IsOn(Setting);
	else if (Setting == ZoomiesSettings::FirstPerson) Camera->SetFirstPerson(Settings->IsOn(Setting));
	else if (Setting == ZoomiesSettings::FieldOfView) Camera->WiderBy = Settings->GetValue(Setting);
	else if (Setting == ZoomiesSettings::CameraShake) Camera->Motion = Settings->GetValue(Setting);
}

void AZoomiesFlyer::EndPlay(const EEndPlayReason::Type Reason)
{
	if (Earth) Earth->OnOriginMoved.RemoveAll(this);
	if (UZoomiesSettings* Settings = UZoomiesSettings::Get(this)) Settings->OnChanged.RemoveAll(this);
	Super::EndPlay(Reason);
}

// A wonder is a flat world of its own, far from the Earth's surface.
FVector AZoomiesFlyer::GetUpAt(const FVector& Location) const
{
	return Portals && Portals->IsInside() ? FVector::UpVector : Earth->UpAt(Location);
}

double AZoomiesFlyer::GetSeaHeightAt(const FVector& Location) const
{
	return Portals && Portals->IsInside() ? Portals->HeightInside(Location) : Earth->AltitudeAt(Location);
}

void AZoomiesFlyer::HearStruck(const FZoomiesImpact& Impact)
{
	FZoomiesTarget Target;
	IZoomiesBreakable* const Things = Impact.bRadial || Impact.Causer != this ? nullptr : Cast<IZoomiesBreakable>(Impact.Actor.Get());
	if (!Things || !Things->FindTarget(Impact.Hit, Target) || Target.Kind != EZoomiesKind::Building) return;
	BrokeIn = Impact.Hit.ImpactPoint;
	BrokeInTime = GetWorld()->GetTimeSeconds();
}

EZoomiesFooting AZoomiesFlyer::GetFootingAt(const FVector& Location, const FVector& Out, FLinearColor& OutColor) const
{
	if (Portals && Portals->IsInside()) return EZoomiesFooting::Paving;
	bool bGrass = false;
	if (const UZoomiesBreakEvents* const Events = UZoomiesBreakEvents::Get(this)) Events->OnAskGrass.Broadcast(Location, bGrass);
	// Through a roof and onto the floor of the house: what lies there is what came down with him, not the lawn's soil.
	const FVector Since = Location - BrokeIn;
	const bool bInside = GetWorld()->GetTimeSeconds() - BrokeInTime < 1.5 && Since.Size() < 3000 && FVector::VectorPlaneProject(Since, Out).Size() < 500;
	if (bGrass && !bInside) return EZoomiesFooting::Turf;
	FVector Normal = Out;
	FZoomiesGroundFacts Facts;
	const UZoomiesPlaces* const Places = UZoomiesPlaces::Get(this);
	const bool bOurs = Places && Places->FindGround(Location, Facts);
	FHitResult Hit;
	const FCollisionQueryParams Query(SCENE_QUERY_STAT(ZoomiesFooting), true, this);
	const bool bHit = GetWorld()->LineTraceSingleByChannel(Hit, Location + Out * 50, Location - Out * 100, ECC_Visibility, Query);
	const auto SkinColour = [&Facts, &OutColor]
	{
		const float Light = FMath::Max(Facts.Colour.GetLuminance(), 0.001f);
		// The photograph's greens come from the trees beside it.
		const FLinearColor Grey(Light * 1.06f, Light * 0.99f, Light * 0.9f);
		if (Facts.Colour.A > 0) OutColor = FMath::Lerp(Facts.Colour, Grey, Facts.Colour.G > Facts.Colour.R ? 0.85f : 0.3f) * (FMath::Clamp(Light, 0.07f, 0.4f) / Light);
	};
	if (bInside)
	{
		SkinColour();
		return EZoomiesFooting::Roof;
	}
	// Whoever draws things that break knows what this is: the homes, and the test area.
	FZoomiesTarget Target;
	if (IZoomiesBreakable* const Things = bHit ? Cast<IZoomiesBreakable>(Hit.GetActor()) : nullptr; Things && Things->FindTarget(Hit, Target))
	{
		if (Target.Kind == EZoomiesKind::Building || Target.Kind == EZoomiesKind::Car)
		{
			if (Target.Kind == EZoomiesKind::Building) SkinColour();
			// A slope has shingles on boards. What is level wears a thin skin.
			return Target.Kind == EZoomiesKind::Building && FVector::DotProduct(Hit.ImpactNormal, GetUpAt(Location)) < 0.985 ? EZoomiesFooting::Roof : EZoomiesFooting::Deck;
		}
	}
	if (bOurs)
	{
		if (Facts.bPaved) return EZoomiesFooting::Paving;
		Normal = Facts.Normal;
	}
	else
	{
		// Beyond the homes lies the bare Earth. Google's doesn't say what it shows, and there it is mostly streets and roofs.
		if (!bHit) return EZoomiesFooting::Paving;
		const AZoomiesGround* const Ground = Cast<AZoomiesGround>(Hit.GetActor());
		if (!Ground || !Terrain || Terrain->GetUrl().IsEmpty() || Ground->GetUrl() != Terrain->GetUrl()) return EZoomiesFooting::Paving;
		Normal = Hit.ImpactNormal;
	}
	const FLinearColor Seen = Facts.Colour;
	const bool bSeen = Seen.A > 0;
	// The photograph has shadows in it, and the ground does not.
	const float Light = FMath::Max(Seen.GetLuminance(), 0.001f), Bright = FMath::Max(Light, 0.1f);
	if (bSeen) OutColor = Seen * (Bright / Light);
	// As steep as M_Ground shows rock.
	if (FVector::DotProduct(Normal, GetUpAt(Location)) < 0.88) return EZoomiesFooting::Rock;
	// Pale green and olive hills are grass too, only not green enough for blades.
	if (Facts.bGrass || (bSeen && Seen.G > Seen.R * 0.97f && Seen.G > Seen.B * 1.3f))
	{
		// Pale stone between the tufts is in the photograph as well, and no blade is that pale.
		if (bSeen) OutColor = FMath::Lerp(OutColor / Bright, FLinearColor(1.04f, 1.02f, 0.42f), 0.65f) * FMath::Min(Bright, 0.095f);
		return EZoomiesFooting::Turf;
	}
	// From the air dry ground is greyer than what comes out of it. Only snow and salt stay as they are.
	if (bSeen) OutColor = FMath::Lerp(OutColor, FLinearColor(1.38f, 0.94f, 0.56f) * Bright, 0.7f * (1 - FMath::SmoothStep(0.45f, 0.65f, Bright)));
	return EZoomiesFooting::Earth;
}

// Google's ground doesn't say what is water. The street map does.
bool AZoomiesFlyer::GetWaterAt(const FVector& Location, double& OutAbove, double& OutShore) const
{
	if (!Terrain || (Portals && Portals->IsInside())) return false;
	const Zoomies::FGeo Geo = Earth->WorldToGeo(Location);
	const FZoomiesWater Water = Terrain->FindWater(Geo.Lon, Geo.Lat);
	if (!Water.bKnown || Water.Kind == EZoomiesWater::Land) return false;
	// The level of a river is only good to a few metres, and of the sea to the tide.
	const double Doubt = Water.Kind == EZoomiesWater::River ? 1.5 : 0.0;
	OutAbove = Water.bSurfaceKnown ? Geo.Height - Water.Surface - Doubt : 0.0;
	OutShore = Water.Shore;
	return true;
}

/** Has the map of the water loaded where he will be in a few seconds, once he is low enough to need it. */
void AZoomiesFlyer::LookForWater() const
{
	if (!Terrain || Flight->GetState().Clearance > 1500.0) return;
	FVector At, Velocity;
	Flight->GetTravelForecast(At, Velocity);
	const Zoomies::FGeo Ahead = Earth->WorldToGeo(At + Velocity * 3.0);
	Terrain->LookAhead(Ahead.Lon, Ahead.Lat, FMath::Clamp(Velocity.Size() / 100.0 * 3.0, 500.0, 5000.0));
}

void AZoomiesFlyer::SetupPlayerInputComponent(UInputComponent* Component)
{
	Super::SetupPlayerInputComponent(Component);

	const UZoomiesInput* Actions = GetGameInstance()->GetSubsystem<UZoomiesInput>();
	UEnhancedInputComponent* Input = Cast<UEnhancedInputComponent>(Component);
	if (!Actions || !Input)
	{
		UE_LOG(LogZoomies, Error, TEXT("The controls did not start. Check DefaultInput.ini."));
		return;
	}

	// Enhanced Input calls Completed when a key goes up, with a value of nothing.
	const auto Hold = [Actions, Input](FName Name, auto Set)
	{
		Input->BindActionValueLambda(Actions->Find(Name), ETriggerEvent::Triggered, Set);
		Input->BindActionValueLambda(Actions->Find(Name), ETriggerEvent::Completed, Set);
	};
	Hold(ZoomiesActions::Move, [this](const FInputActionValue& Value)
	{
		const FVector2D Way = Value.Get<FVector2D>();
		Flight->SetMove(Way.Y, Way.X);
	});
	Hold(ZoomiesActions::Rise, [this](const FInputActionValue& Value) { Flight->SetRise(Value.Get<float>()); });
	Hold(ZoomiesActions::Boost, [this](const FInputActionValue& Value) { Flight->SetBoost(Value.Get<bool>()); });
	Hold(ZoomiesActions::Brake, [this](const FInputActionValue& Value) { Flight->SetBrake(Value.Get<bool>()); });
	Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Look), ETriggerEvent::Triggered, [this](const FInputActionValue& Value)
	{
		if (bInSpace || bFrozen) return;
		const UZoomiesSettings* Settings = UZoomiesSettings::Get(this);
		const FVector2D Turn = Value.Get<FVector2D>() * LookDegrees * (Settings ? Settings->GetValue(ZoomiesSettings::MouseSpeed) : 1.0);
		Flight->AddLook(Turn.X, Settings && Settings->IsOn(ZoomiesSettings::InvertLook) ? -Turn.Y : Turn.Y);
	});
	Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Parachute), ETriggerEvent::Started, [this](const FInputActionValue&)
	{
		if (!bInSpace && !bFrozen) Flight->PressParachute();
	});
	Input->BindActionValueLambda(Actions->Find(ZoomiesActions::HeroLanding), ETriggerEvent::Started, [this](const FInputActionValue&)
	{
		if (!bInSpace && !bFrozen) Flight->PressHeroLanding();
	});
	Input->BindActionValueLambda(Actions->Find(ZoomiesActions::View), ETriggerEvent::Started, [this](const FInputActionValue&)
	{
		UZoomiesSettings* Settings = UZoomiesSettings::Get(this);
		if (Settings && !bInSpace && !bFrozen && !Flight->GetState().bOpeningFall && !Flight->GetState().bCarried) Settings->Toggle(ZoomiesSettings::FirstPerson);
	});
	Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Recover), ETriggerEvent::Started, [this](const FInputActionValue&) { Recover(); });
	Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Laser), ETriggerEvent::Started, [this](const FInputActionValue&)
	{
		if (bInSpace || bFrozen) return;
		if (HoldsLaser()) Laser->SetOn(true);
		else Laser->Toggle();
	});
	Input->BindActionValueLambda(Actions->Find(ZoomiesActions::Laser), ETriggerEvent::Completed, [this](const FInputActionValue&)
	{
		if (HoldsLaser()) Laser->SetOn(false);
	});
}

void AZoomiesFlyer::ShowFlight(bool bShow)
{
	bInSpace = !bShow;
	Body->SetVisibility(bShow, true);
	Camera->SetActive(bShow);
	SpaceCamera->SetActive(!bShow);
	// He may arrive while a screen is open, and waits until it closes.
	SetFrozen(bFrozen);
}

void AZoomiesFlyer::SetFrozen(bool bInFrozen)
{
	bFrozen = bInFrozen;
	Flight->SetComponentTickEnabled(!bInSpace && !bFrozen);
	Laser->SetPaused(bInSpace || bFrozen);
	// Nobody holds the key through a menu, and the switch may have been turned in there.
	if (HoldsLaser()) Laser->SetOn(false);
}

bool AZoomiesFlyer::HoldsLaser() const
{
	const UZoomiesSettings* Settings = UZoomiesSettings::Get(this);
	return Settings && Settings->IsOn(ZoomiesSettings::LaserHold);
}

void AZoomiesFlyer::WatchFromSpace()
{
	// The player may be ready before the flyer is. BeginPlay asks again.
	if (!Earth) return;
	ShowFlight(false);
	Laser->SetOn(false);
	SpaceLon = Earth->GetOrigin().Lon;
	TurnInSpace(0.0);
}

void AZoomiesFlyer::StartDrop(const FVector& From, const FVector& Heading, double MetresPerSecond)
{
	const bool bGoesOn = Flight->GetState().bCarried;
	ShowFlight(true);
	Flight->bWaitForGround = true;
	Flight->StartDrop(From, Heading, MetresPerSecond);
	if (!bGoesOn) Camera->Reset();
	if (UZoomiesStage* Stage = UZoomiesStage::Get(this)) Stage->Enter(EZoomiesStage::Fall);
}

void AZoomiesFlyer::Carry(const FVector& Location, const FVector& Velocity, double Inside)
{
	const bool bFromSpace = bInSpace;
	if (bFromSpace) ShowFlight(true);
	Flight->Carry(Location, Velocity, Inside);
	if (bFromSpace) Camera->Reset();
}

void AZoomiesFlyer::Recover()
{
	const FZoomiesFlightState& State = Flight->GetState();
	if (bInSpace || bFrozen || State.bOpeningFall || State.bCarried) return;
	const FVector Up = GetUpAt(GetActorLocation());
	FVector To = GetActorLocation() + Up * 300.0;
	FHitResult Roof;
	// From above, because walls and ground have only one side: from inside they aren't there.
	const FVector Above = To + Up * 60000.0;
	// A wonder is ordinary models, which the sweeps of the flight meet too.
	const bool bRoof = Portals && Portals->IsInside() ? GetWorld()->LineTraceSingleByChannel(Roof, Above, Above - Up * 100000.0, ECC_Pawn, FCollisionQueryParams(SCENE_QUERY_STAT(ZoomiesRecover), true, this))
		: Earth->FindGround(Above, Roof, this, 1000.0);
	if (State.Clearance < 100.0 && bRoof)
	{
		To += Up * FMath::Max(0.0, FVector::DotProduct(Roof.ImpactPoint - To, Up) + 300.0);
	}
	Flight->PlaceAt(To, Flight->GetAim());
	Camera->Reset();
}

void AZoomiesFlyer::HoverAt(const FVector& From, const FVector& Heading)
{
	ShowFlight(true);
	Flight->bWaitForGround = true;
	Flight->PlaceAt(From, Heading);
	Camera->Reset();
}

void AZoomiesFlyer::PassThrough(const FZoomiesPassage& Passage)
{
	// A wonder is loaded before its gate opens, and the Earth below it is hidden.
	Flight->bWaitForGround = !Passage.bInto;
	const FZoomiesFlightState& State = Flight->GetState();
	if (State.Speed > GateSpeed || State.bOpeningFall) Flight->PlaceAt(Passage.To, Passage.Heading);
	else Flight->RebaseWorld(Passage.OldToNew);
	Camera->Reset();
}

void AZoomiesFlyer::FollowOrigin(const FTransform& OldToNew)
{
	// The camera turns with him.
	Flight->RebaseWorld(OldToNew);
	BrokeIn = OldToNew.TransformPosition(BrokeIn);
}

void AZoomiesFlyer::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if (bInSpace)
	{
		TurnInSpace(Seconds);
		return;
	}
	if (UZoomiesMusic* Music = UZoomiesMusic::Get(this)) Music->SetSubmerged(Flight->GetState().Move == EZoomiesMove::Underwater);
	if (bFrozen) return;
	const FZoomiesFlightState& State = Flight->GetState();
	UZoomiesStage* Stage = UZoomiesStage::Get(this);
	if (Stage && Stage->GetStage() == EZoomiesStage::Fall && !State.bOpeningFall && !State.bCarried) Stage->Enter(EZoomiesStage::Free);
	// A trip moves the origin itself.
	if (State.bCarried || (Portals && Portals->IsInside())) return;
	Earth->KeepOriginNear(GetActorLocation());
	LookForWater();
}

void AZoomiesFlyer::HearEvent(EZoomiesEvent Event, FVector Location, FVector, double, double Strength)
{
	// As far as the outer ring of broken slabs reaches (ImpactFx::slam). Grass would grow through them.
	if (Event == EZoomiesEvent::HeroLanding)
	{
		const float Broken = static_cast<float>(FMath::Lerp(210.0, 430.0, FMath::Clamp(Strength, 0.0, 1.0)));
		if (UZoomiesPlaces* const Places = UZoomiesPlaces::Get(this)) Places->Flatten(Location, Broken);
		if (UZoomiesBreakEvents* const Events = UZoomiesBreakEvents::Get(this)) Events->OnCrater.Broadcast(Location, Broken);
	}
	const bool bLoud = Event == EZoomiesEvent::SonicBoom || Event == EZoomiesEvent::HypersonicSurge
		|| Event == EZoomiesEvent::HeroLanding || Event == EZoomiesEvent::Knockback || Event == EZoomiesEvent::Smash || Event == EZoomiesEvent::ThunderStart;
	UZoomiesMusic* Music = bLoud ? UZoomiesMusic::Get(this) : nullptr;
	if (Music) Music->Duck(static_cast<float>(Strength));
}

void AZoomiesFlyer::TurnInSpace(double Seconds)
{
	SpaceLon = FMath::Fmod(SpaceLon + Seconds * 1.2 + 540.0, 360.0) - 180.0;
	const FVector At = Earth->GeoToWorld(SpaceLon, SpaceLat, SpaceHeight);
	const FVector North = (Earth->GeoToWorld(SpaceLon, SpaceLat + 0.1, SpaceHeight) - At).GetSafeNormal();
	// A little to the left of straight down, so that the Earth sits right of the menu.
	const FVector Forward = FQuat(North, FMath::DegreesToRadians(-17.0)).RotateVector(-Earth->UpAt(At));
	SpaceCamera->SetWorldLocationAndRotation(At, FRotationMatrix::MakeFromXZ(Forward, North).ToQuat());
}
