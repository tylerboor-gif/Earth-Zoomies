#include "ZoomiesDisplay.h"

#include "SZoomiesFlightView.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesFlyer.h"
#include "ZoomiesGlobe.h"
#include "ZoomiesInput.h"
#include "ZoomiesLaserComponent.h"
#include "ZoomiesPlayer.h"
#include "ZoomiesPortals.h"
#include "ZoomiesScreensLink.h"
#include "ZoomiesSettings.h"
#include "ZoomiesStage.h"
#include "ZoomiesTrip.h"

#define LOCTEXT_NAMESPACE "ZoomiesDisplay"

namespace
{
	/** Under these the settings remember which keys the player knows. */
	const TCHAR* const HintNames[] = { TEXT("None"), TEXT("Laser"), TEXT("LaserBurn"), TEXT("TakeOff"), TEXT("Launch"), TEXT("Faster"), TEXT("UpDown"), TEXT("Stop"),
		TEXT("HeroLanding"), TEXT("Parachute"), TEXT("Splash"), TEXT("Place"), TEXT("Help") };
	static_assert(UE_ARRAY_COUNT(HintNames) == int32(EZoomiesHint::Count));

	FName SeenName(EZoomiesHint Hint) { return FName(FString(TEXT("Hint")) + HintNames[int32(Hint)]); }
}

FZoomiesDisplay::FZoomiesDisplay(AZoomiesPlayer& InPlayer) : Player(InPlayer), View(SNew(SZoomiesFlightView))
{
	const UZoomiesSettings* Settings = UZoomiesSettings::Get(&Player);
	if (!Settings) return;
	for (int32 Index = 1; Index < int32(EZoomiesHint::Count); ++Index)
	{
		if (Settings->HasSeen(SeenName(EZoomiesHint(Index)))) Coach.Used(EZoomiesHint(Index));
	}
}

void FZoomiesDisplay::ForgetHints()
{
	Coach.Forget();
}

void FZoomiesDisplay::Learn(EZoomiesHint Hint)
{
	if (Coach.Knows(Hint)) return;
	Coach.Used(Hint);
	if (UZoomiesSettings* Settings = UZoomiesSettings::Get(&Player)) Settings->SetSeen(SeenName(Hint));
}

static const FZoomiesControl* FindControl(const UObject* World, FName Name)
{
	const UZoomiesInput* Input = UZoomiesInput::Get(World);
	return Input ? Input->GetControls().FindByPredicate([Name](const FZoomiesControl& One) { return One.Name == Name; }) : nullptr;
}

bool FZoomiesDisplay::Pressed(FName Control) const
{
	const FZoomiesControl* Found = FindControl(&Player, Control);
	return Found && Found->Keys.ContainsByPredicate([this](const FKey& Key) { return Player.WasInputKeyJustPressed(Key); });
}

bool FZoomiesDisplay::Held(FName Control) const
{
	const FZoomiesControl* Found = FindControl(&Player, Control);
	return Found && Found->Keys.ContainsByPredicate([this](const FKey& Key) { return Player.IsInputKeyDown(Key); });
}

FText FZoomiesDisplay::Cap(FName Control) const
{
	const FZoomiesControl* Found = FindControl(&Player, Control);
	return Found && !Found->Keys.IsEmpty() ? ZoomiesKeyName(Found->Keys[0]) : FText::GetEmpty();
}

void FZoomiesDisplay::Watch(const FZoomiesHintMoment& Now)
{
	const bool bTookOff = bWasOnFoot && Now.bInAir;
	bWasOnFoot = Now.bOnFoot;
	if (!Now.bInControl) return;
	if (bTookOff)
	{
		Learn(EZoomiesHint::TakeOff);
		if (Held(TEXT("Boost")) && Held(TEXT("Forward"))) Learn(EZoomiesHint::Launch);
	}
	if (Pressed(TEXT("Laser"))) Learn(EZoomiesHint::Laser);
	if (Pressed(TEXT("HeroLanding"))) Learn(EZoomiesHint::HeroLanding);
	if (Now.bWearsParachute && Pressed(TEXT("Parachute"))) Learn(EZoomiesHint::Parachute);
	if (Now.bInAir && Held(TEXT("Boost"))) Learn(EZoomiesHint::Faster);
	if (Now.bInAir && !bTookOff && (Pressed(TEXT("Up")) || Pressed(TEXT("Down")))) Learn(EZoomiesHint::UpDown);
	if (Now.bInAir && Pressed(TEXT("Brake"))) Learn(EZoomiesHint::Stop);
	if (Now.bInWater && (Pressed(TEXT("Up")) || Pressed(TEXT("Down")))) Learn(EZoomiesHint::Splash);
	if (Pressed(TEXT("Places"))) Learn(EZoomiesHint::Place);
	if (Pressed(TEXT("Help"))) Learn(EZoomiesHint::Help);
}

bool FZoomiesDisplay::Teach(EZoomiesHint Hint, FZoomiesFlightWords& Words) const
{
	const auto Say = [this, &Words](std::initializer_list<const TCHAR*> Controls, const FText& Text)
	{
		for (const TCHAR* Control : Controls)
		{
			const FText Key = Cap(Control);
			// The player gave the key away, so there is nothing to teach.
			if (Key.IsEmpty()) { Words.HintKeys.Reset(); return false; }
			Words.HintKeys.Add(Key);
		}
		Words.Hint = Text;
		return true;
	};
	const UZoomiesSettings* Settings = UZoomiesSettings::Get(&Player);
	const bool bHoldsLaser = Settings && Settings->IsOn(ZoomiesSettings::LaserHold);
	switch (Hint)
	{
	case EZoomiesHint::Laser: return Say({ TEXT("Laser") }, bHoldsLaser ? LOCTEXT("LaserHeld", "Hold for laser eyes. They burn whatever you look at") : LOCTEXT("Laser", "Laser eyes. They burn whatever you look at"));
	case EZoomiesHint::LaserBurn: return Say({ TEXT("Laser") }, bHoldsLaser ? LOCTEXT("LaserBurnHeld", "Look at something to burn it. Let go to stop") : LOCTEXT("LaserBurn", "Look at something to burn it. Press again to stop"));
	case EZoomiesHint::TakeOff: return Say({ TEXT("Up"), TEXT("Up") }, LOCTEXT("TakeOff", "Twice to fly"));
	case EZoomiesHint::Launch: return Say({ TEXT("Forward"), TEXT("Boost"), TEXT("Up") }, LOCTEXT("Launch", "Together: take off at full speed"));
	case EZoomiesHint::Faster: return Say({ TEXT("Boost") }, LOCTEXT("Faster", "Hold to go faster, and faster"));
	case EZoomiesHint::UpDown: return Say({ TEXT("Up"), TEXT("Down") }, LOCTEXT("UpDown", "Up and down"));
	case EZoomiesHint::Stop: return Say({ TEXT("Brake") }, LOCTEXT("Stop", "Hold to stop in the air"));
	case EZoomiesHint::HeroLanding: return Say({ TEXT("HeroLanding") }, LOCTEXT("HeroLanding", "Superhero landing"));
	case EZoomiesHint::Parachute: return Say({ TEXT("Parachute") }, LOCTEXT("Parachute", "Open your parachute"));
	case EZoomiesHint::Splash: return Say({ TEXT("Down"), TEXT("Up") }, LOCTEXT("Splash", "Dive, and burst out"));
	case EZoomiesHint::Place: return Say({ TEXT("Places") }, LOCTEXT("Place", "Go anywhere else on Earth"));
	case EZoomiesHint::Help: return Say({ TEXT("Help") }, LOCTEXT("Help", "All the keys"));
	default: return false;
	}
}

void FZoomiesDisplay::FillHint(float Seconds, const AZoomiesFlyer& Flyer, bool bInControl, FZoomiesFlightWords& Words)
{
	const FZoomiesFlightState& State = Flyer.Flight->GetState();
	const UZoomiesSettings* Settings = UZoomiesSettings::Get(&Player);
	const UZoomiesLaserComponent* Laser = Flyer.FindComponentByClass<UZoomiesLaserComponent>();

	FZoomiesHintMoment Now;
	Now.bOnFoot = State.Move == EZoomiesMove::Ground;
	Now.bInAir = State.Move == EZoomiesMove::Flight;
	Now.bInWater = State.Move == EZoomiesMove::Swimming || State.Move == EZoomiesMove::Underwater;
	Now.bInControl = bInControl;
	Now.bWearsParachute = Flyer.Flight->bWearsParachute;
	Now.bParachuteOpen = State.Move == EZoomiesMove::Parachute;
	Now.bLaserOn = Laser && Laser->IsOn();
	Now.bLaserWantsHint = Laser && Laser->WantsHint();
	Now.Speed = State.Speed;
	Now.Altitude = Words.Altitude;
	Watch(Now);

	FText Said;
	const UZoomiesPortals* Portals = UZoomiesPortals::Get(&Player);
	const AZoomiesGlobe* Globe = Player.GetTravel()->GetGlobe();
	if (Flyer.IsWaiting()) Said = LOCTEXT("Waiting", "Waiting for the ground to load");
	else if (Portals && !Portals->GetWords().IsEmpty()) Said = Portals->GetWords();
	else if (Globe && !Globe->GetTrouble().IsEmpty() && !(Portals && Portals->IsInside())) Said = Globe->GetTrouble();
	if (!Said.IsEmpty())
	{
		Words.Hint = Said;
		return;
	}
	if (Settings && !Settings->IsOn(ZoomiesSettings::Hints)) return;
	const EZoomiesHint Hint = Coach.Tick(Seconds, Now);
	if (Hint != EZoomiesHint::None && !Teach(Hint, Words)) Learn(Hint);
	// Read once, known for good.
	if (Hint == EZoomiesHint::LaserBurn) if (UZoomiesSettings* Memory = UZoomiesSettings::Get(&Player)) Memory->SetSeen(SeenName(Hint));
}

void FZoomiesDisplay::Tick(float Seconds, bool bScreenOpen, bool bBoxOpen)
{
	FZoomiesFlightWords Words;
	const UZoomiesStage* Stage = UZoomiesStage::Get(&Player);
	const UZoomiesSettings* Settings = UZoomiesSettings::Get(&Player);
	const AZoomiesFlyer* Flyer = Cast<AZoomiesFlyer>(Player.GetPawn());
	const EZoomiesStage Now = Stage ? Stage->GetStage() : EZoomiesStage::Space;
	Words.bBoxOpen = bBoxOpen;
	Words.bShow = !bScreenOpen && Now != EZoomiesStage::Space;
	if (Words.bShow && Flyer)
	{
		const FZoomiesFlightState& State = Flyer->Flight->GetState();
		Words.bReadings = !Settings || Settings->IsOn(ZoomiesSettings::Readings);
		Words.bMetric = Settings && Settings->GetChoice(ZoomiesSettings::Units) == 1;
		Words.bOnFoot = State.Move == EZoomiesMove::Ground;
		Words.Speed = State.Speed;
		// With nothing below, the flight reports a very large clearance.
		Words.Altitude = FMath::Min(State.Clearance, FMath::Max(0.0, State.SeaHeight));
		if (State.Mach > 0.05) Words.SpeedOfSound = State.Speed / State.Mach;
		// The origin lies at the place, so north is -Y.
		const FVector Aim = Flyer->Flight->GetAim();
		Words.Heading = FMath::RadiansToDegrees(FMath::Atan2(Aim.X, -Aim.Y));

		const UZoomiesLaserComponent* Laser = Flyer->FindComponentByClass<UZoomiesLaserComponent>();
		if (State.bDiving) Words.Mode = LOCTEXT("ModeLanding", "Superhero landing");
		else if (State.Move == EZoomiesMove::Parachute) Words.Mode = LOCTEXT("ModeParachute", "Parachute");
		else if (Laser && Laser->IsOn()) Words.Mode = LOCTEXT("ModeLaser", "Laser eyes on");

		Words.bTrip = Now == EZoomiesStage::Travel;
		Words.TripPlace = Stage->GetTrip().Title;
		Words.TripLine = Stage->GetWords();
		Words.TripProgress = Stage->GetProgress();

		const AZoomiesGlobe* Globe = Player.GetTravel()->GetGlobe();
		const UZoomiesPortals* Portals = UZoomiesPortals::Get(&Player);
		Words.bLeaveCorner = Globe && Globe->HasGoogle();
		// The licences want the makers named on the picture or one step away from it. The full list is on the credits page.
		if (Portals && Portals->IsInside()) Words.Credit = LOCTEXT("CreditInside", "All credits: Esc");
		else if (Words.bLeaveCorner) Words.Credit = LOCTEXT("CreditGoogle", "© OpenMapTiles © OpenStreetMap contributors. All credits: Esc");
		else Words.Credit = LOCTEXT("Credit", "© OpenMapTiles © OpenStreetMap contributors. Photos: EOX, USGS. All credits: Esc");

		if (!Words.bTrip) FillHint(Seconds, *Flyer, Now == EZoomiesStage::Free && !bBoxOpen, Words);
	}
	View->Set(Words);
}

#undef LOCTEXT_NAMESPACE
