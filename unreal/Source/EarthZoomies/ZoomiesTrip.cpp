#include "ZoomiesTrip.h"

#include "Camera/PlayerCameraManager.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "TimerManager.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesFlyer.h"
#include "ZoomiesGlobe.h"
#include "ZoomiesPace.h"
#include "ZoomiesPlaces.h"
#include "ZoomiesPortals.h"
#include "ZoomiesStage.h"

#define LOCTEXT_NAMESPACE "ZoomiesTrip"

namespace
{
	constexpr double Fall = 1500.0;        // metres; ZoomiesFlight is tuned for 13 seconds of this
	constexpr double BlindHeight = 5000.0; // metres, where the ground's height is unknown
	constexpr float LongestWait = 45.0f;   // seconds to find out; homes take 5 to 30 to build
	constexpr double ShaderWait = 90.0;    // seconds more, at most, while Unreal prepares shaders for the first time
}

UZoomiesTrip::UZoomiesTrip()
{
	PrimaryComponentTick.bCanEverTick = true;
}

void UZoomiesTrip::BeginPlay()
{
	Super::BeginPlay();
	const APlayerController* Owner = Player();
	if (!Owner || !Owner->IsLocalController())
	{
		SetComponentTickEnabled(false);
		return;
	}
	Globe = GetWorld()->SpawnActor<AZoomiesGlobe>();
	Globe->GoTo(-95.0, 20.0);
	Stage = UZoomiesStage::Get(this);
	Stage->OnTrip.AddUObject(this, &UZoomiesTrip::Begin);
	if (UZoomiesPortals* Portals = UZoomiesPortals::Get(this)) Portals->OnPassed.AddUObject(this, &UZoomiesTrip::PassThrough);
	if (AZoomiesFlyer* Hero = Flyer()) Hero->WatchFromSpace();
}

void UZoomiesTrip::EndPlay(const EEndPlayReason::Type Reason)
{
	if (Stage) Stage->OnTrip.RemoveAll(this);
	if (UZoomiesPortals* Portals = UZoomiesPortals::Get(this)) Portals->OnPassed.RemoveAll(this);
	Super::EndPlay(Reason);
}

APlayerController* UZoomiesTrip::Player() const
{
	return Cast<APlayerController>(GetOwner());
}

AZoomiesFlyer* UZoomiesTrip::Flyer() const
{
	const APlayerController* Owner = Player();
	return Owner ? Cast<AZoomiesFlyer>(Owner->GetPawn()) : nullptr;
}

void UZoomiesTrip::TickComponent(float Seconds, ELevelTick Type, FActorComponentTickFunction* Function)
{
	Super::TickComponent(Seconds, Type, Function);
	if (!Globe || !Stage) return;
	const EZoomiesStage Now = Stage->GetStage();
	Globe->SetHurry(Now == EZoomiesStage::Space || Now == EZoomiesStage::Travel);
	if (const UZoomiesPace* Pace = UZoomiesPace::Get(this)) Globe->SetCoarseness(Pace->GetGround());
	if (Now == EZoomiesStage::Travel) Stage->SetProgress(Globe->GetLoaded() / 100.0, FText::Format(LOCTEXT("OnTheWay", "On the way to {0}"), Stage->GetTrip().Title));
}

void UZoomiesTrip::ReloadGround()
{
	if (!Globe) return;
	Globe->ReloadGround();
	// The new ground has to stay hidden while he is inside a wonder.
	const UZoomiesPortals* Portals = UZoomiesPortals::Get(this);
	if (Portals && Portals->IsInside()) Globe->SetShown(false);
}

void UZoomiesTrip::Begin(const FZoomiesSpot& Spot)
{
	AZoomiesFlyer* Hero = Flyer();
	if (!Hero || !Globe) return;

	ComeHome();
	Globe->GoTo(Spot.Lon, Spot.Lat);
	if (UZoomiesPlaces* Places = UZoomiesPlaces::Get(this)) Places->PrepareFor(Spot.Lon, Spot.Lat);
	Hero->WatchFromSpace();
	if (UZoomiesPace* Pace = UZoomiesPace::Get(this)) Pace->Depart();
	Stage->Enter(EZoomiesStage::Travel);
	bFinding = true;
	Patience = GetWorld()->GetRealTimeSeconds() + LongestWait + ShaderWait;

	const int32 This = ++Asked;
	const TWeakObjectPtr<UZoomiesTrip> Weak(this);
	const auto Go = [Weak, This, Lon = Spot.Lon, Lat = Spot.Lat](TOptional<double> Height)
	{
		if (Weak.IsValid() && Weak->bFinding && Weak->Asked == This) Weak->StartFall(Lon, Lat, Height);
	};
	GetWorld()->GetTimerManager().SetTimer(GivingUp, FTimerDelegate::CreateLambda([Go] { Go({}); }), LongestWait, false);
	Globe->FindHeight(Spot.Lon, Spot.Lat, Go);
}

void UZoomiesTrip::StartFall(double Lon, double Lat, TOptional<double> GroundHeight)
{
	FTimerManager& Timers = GetWorld()->GetTimerManager();
	Timers.ClearTimer(GivingUp);
	// The very first time, the homes have only now told Unreal which shaders they need. Falling would be a slide show.
	const UZoomiesPace* Pace = UZoomiesPace::Get(this);
	if (((Pace && Pace->IsPreparing()) || Stage->IsHeld()) && GetWorld()->GetRealTimeSeconds() < Patience)
	{
		const auto Again = [this, This = Asked, Lon, Lat, GroundHeight] { if (bFinding && Asked == This) StartFall(Lon, Lat, GroundHeight); };
		Timers.SetTimer(GivingUp, FTimerDelegate::CreateWeakLambda(this, Again), 0.5f, false);
		return;
	}
	for (const FName Part : Stage->GetHolds()) UE_LOG(LogZoomies, Warning, TEXT("%s was not ready when the fall began."), *Part.ToString());
	bFinding = false;
	AZoomiesFlyer* Hero = Flyer();
	if (!Hero) return;

	const UZoomiesEarth* Earth = UZoomiesEarth::Get(this);
	const double Height = GroundHeight ? *GroundHeight + Fall : BlindHeight;
	// The origin lies at the place, so north is -Y.
	const double Way = FMath::DegreesToRadians(Stage->GetTrip().Heading);
	Hero->StartDrop(Earth->GeoToWorld(Lon, Lat, Height), FVector(FMath::Sin(Way), -FMath::Cos(Way), 0.0));
	Stage->Enter(EZoomiesStage::Fall);
}

void UZoomiesTrip::VisitWonder(int32 Visit)
{
	AZoomiesFlyer* Hero = Flyer();
	const UZoomiesPortals* Portals = UZoomiesPortals::Get(this);
	if (!Hero || !Globe || !Portals) return;
	const TArray<FZoomiesVisit> Visits = Portals->GetVisits();
	if (!Visits.IsValidIndex(Visit)) return;

	ComeHome();
	Globe->GoTo(Visits[Visit].Lon, Visits[Visit].Lat);
	bFinding = false; // an earlier trip may still be waiting for its ground
	GetWorld()->GetTimerManager().ClearTimer(GivingUp);
	FVector From, Heading;
	if (!Portals->GetStart(Visit, From, Heading)) return;
	if (UZoomiesPace* Pace = UZoomiesPace::Get(this)) Pace->Depart();
	Hero->HoverAt(From, Heading);
	if (APlayerCameraManager* Eye = Player()->PlayerCameraManager) Eye->SetGameCameraCutThisFrame();
	Stage->Enter(EZoomiesStage::Free);
}

void UZoomiesTrip::PassThrough(const FZoomiesPassage& Passage)
{
	// The light of the gate covers the moment in which one world is swapped for the other.
	if (APlayerCameraManager* Eye = Player()->PlayerCameraManager)
	{
		Eye->StartCameraFade(1, 0, 1.1f, FLinearColor(1, 0.95f, 0.85f), false, false);
		// The eye would need ten seconds to get used to the other world's light. After a cut it does so at once.
		Eye->SetGameCameraCutThisFrame();
	}
	if (Globe) Globe->SetShown(!Passage.bInto);
	if (UZoomiesPace* Pace = UZoomiesPace::Get(this)) Pace->Enter(Passage.bInto);
	if (AZoomiesFlyer* Hero = Flyer()) Hero->PassThrough(Passage);
	Stage->Enter(EZoomiesStage::Free);
}

void UZoomiesTrip::ComeHome()
{
	UZoomiesPortals* Portals = UZoomiesPortals::Get(this);
	if (!Portals || !Portals->IsInside()) return;
	Portals->Leave();
	Globe->SetShown(true);
}

#undef LOCTEXT_NAMESPACE
