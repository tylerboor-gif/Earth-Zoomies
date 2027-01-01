#include "ZoomiesTrip.h"

#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "Camera/PlayerCameraManager.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/WorldSettings.h"
#include "ShaderCompiler.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesFlyer.h"
#include "ZoomiesGlobe.h"
#include "ZoomiesPace.h"
#include "ZoomiesPlaces.h"
#include "ZoomiesPortals.h"
#include "ZoomiesStage.h"

#define LOCTEXT_NAMESPACE "ZoomiesTrip"

namespace
{
	constexpr double BlindGround = 2600.0;  // metres, where nobody knows how high the ground is: he falls from 5,000
	constexpr double LongestWait = 45.0;    // seconds for the ground and the homes
	constexpr double ShaderWait = 90.0;     // seconds more, at most, while Unreal prepares shaders for the first time
	constexpr double GroundWait = 4.0;      // seconds at most for the last of the ground on all sides, once the homes stand. What is missing then comes during the fall
	constexpr double NearWait = 20.0;       // the same for the ground close by. Without it the town floats above a globe that is still coarse, and lies up to 200 metres too low
	constexpr double ArriveAt = 60000.0;    // metres up, from where the old place can't be seen any more
	constexpr double StandStill = 3.0;      // seconds at most for the welcome screen's globe to melt away
	constexpr double OpeningFrom = 15371000.0; // metres from the middle of the Earth. The welcome screen ends in the same picture
	constexpr float OpeningView = 80.0f;

	/** What Unreal still has to make before the picture can be drawn without stops, as far as it says. */
	int32 ShadersLeft()
	{
#if WITH_EDITOR
		return GShaderCompilingManager ? GShaderCompilingManager->GetNumRemainingJobs() + GShaderCompilingManager->GetNumPendingJobs() : 0;
#else
		return 0;
#endif
	}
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
	// On the other side of the Earth he is far below Unreal's world, which would take him away.
	if (AWorldSettings* World = GetWorld()->GetWorldSettings()) World->bEnableWorldBoundsChecks = false;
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
	Globe->ShowStars(bTravels);
	if (const UZoomiesPace* Pace = UZoomiesPace::Get(this)) Globe->SetCoarseness(Pace->GetGround());
	if (bTravels) Travel(Seconds);
	// In the first fall he turns over and over, and sees every side of the place.
	else if (Now != EZoomiesStage::Fall) Globe->StopPreparing();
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
	const UZoomiesEarth* Earth = UZoomiesEarth::Get(this);
	if (!Hero || !Globe || !Earth) return;

	const bool bFirst = Stage->GetStage() == EZoomiesStage::Space;
	const UZoomiesPortals* Portals = UZoomiesPortals::Get(this);
	const bool bInWonder = Portals && Portals->IsInside();
	Forget();
	ComeHome();

	// The path has to be known to the flight before it moves him, or he would be a frame late.
	Hero->Flight->AddTickPrerequisiteComponent(this);
	if (bFirst)
	{
		Path.FromSpace(Spot.Lon, Spot.Lat);
		Globe->GoTo(Spot.Lon, Spot.Lat);
		const double Way = FMath::DegreesToRadians(Spot.Heading);
		Hero->HoverAt(Earth->GeoToWorld(Spot.Lon, Spot.Lat, FTripPath::SpaceHeight), FVector(FMath::Sin(Way), -FMath::Cos(Way), 0.0));
		ShowOpening(Spot.Lon, Spot.Lat);
	}
	else
	{
		if (bInWonder)
		{
			// Out of a world of its own into the sky above its gate, behind a flash of the gate's light.
			const Zoomies::FGeo& Gate = Earth->GetOrigin();
			Hero->HoverAt(Earth->GeoToWorld(Gate.Lon, Gate.Lat, 6000.0), FVector(0.0, -1.0, 0.0));
			if (APlayerCameraManager* Eye = Player()->PlayerCameraManager) Eye->StartCameraFade(1, 0, 1.1f, FLinearColor(1, 0.95f, 0.85f), false, false);
		}
		FVector At, Speed;
		Hero->Flight->GetTravelForecast(At, Speed);
		const Zoomies::FGeo Start = Earth->WorldToGeo(At);
		const FVector Up = Earth->UpAt(At);
		const FVector East = FVector::CrossProduct(Earth->GeoToWorld(Start.Lon, FMath::Min(Start.Lat + 0.01, 90.0), Start.Height) - At, Up).GetSafeNormal();
		const FVector North = FVector::CrossProduct(Up, East);
		Path.FromFlight(Start, FMath::Min(Globe->GuessHeight(At), Start.Height), { FVector::DotProduct(Speed, East) / 100.0, FVector::DotProduct(Speed, North) / 100.0, FVector::DotProduct(Speed, Up) / 100.0 }, Spot.Lon, Spot.Lat);
	}

	if (UZoomiesPlaces* Places = UZoomiesPlaces::Get(this)) Places->PrepareFor(Spot.Lon, Spot.Lat);
	Globe->PrepareFor(Spot.Lon, Spot.Lat);
	if (UZoomiesPace* Pace = UZoomiesPace::Get(this)) Pace->Depart();
	bTravels = true;
	Stage->Enter(EZoomiesStage::Travel);
	if (bFirst) Arrive();
	Tell();
}

void UZoomiesTrip::Forget()
{
	bTravels = bArrived = false;
	Ground.Reset();
	Waited = Found = NextLook = 0.0;
	bNear = bHeightKnown = false;
	Parts.Empty();
	Held.Empty();
	Still = -1.0;
	APlayerController* Owner = Player();
	if (Opening && Owner && Owner->GetViewTarget() == Opening) Owner->SetViewTarget(Owner->GetPawn());
}

void UZoomiesTrip::ShowOpening(double Lon, double Lat)
{
	const UZoomiesEarth* Earth = UZoomiesEarth::Get(this);
	const Zoomies::FFrame Frame(Earth->GetOrigin());
	const Zoomies::FVec3 Middle = Frame.EcefToWorld({ 0.0, 0.0, 0.0 });
	const FVector Centre(Middle.X, Middle.Y, Middle.Z), Out = (Earth->GeoToWorld(Lon, Lat, 0.0) - Centre).GetSafeNormal();
	const FVector North = Earth->GeoToWorld(Lon, 90.0, 0.0) - Centre;
	if (!Opening) Opening = GetWorld()->SpawnActor<ACameraActor>();
	if (!Opening) return;
	// Straight above a pole no way is north.
	const FVector Top = FMath::Abs(Lat) > 89.9 ? FVector(0.0, -1.0, 0.0) : North;
	Opening->SetActorLocationAndRotation(Centre + Out * OpeningFrom * 100.0, FRotationMatrix::MakeFromXZ(-Out, Top).ToQuat());
	Opening->GetCameraComponent()->SetFieldOfView(OpeningView);
	Opening->GetCameraComponent()->bConstrainAspectRatio = false;
	Player()->SetViewTarget(Opening);
	Still = 0.0;
}

void UZoomiesTrip::Arrive()
{
	bArrived = true;
	const FZoomiesSpot& Spot = Stage->GetTrip();
	const Zoomies::FGeo& Origin = UZoomiesEarth::Get(this)->GetOrigin();
	if (Origin.Lon != Spot.Lon || Origin.Lat != Spot.Lat) Globe->GoTo(Spot.Lon, Spot.Lat);
	Globe->FindHeight(Spot.Lon, Spot.Lat, [Weak = TWeakObjectPtr<UZoomiesTrip>(this)](TOptional<double> Height)
	{
		if (Weak.IsValid() && Weak->bTravels && Weak->bArrived) Weak->Ground = Height;
	});
}

bool UZoomiesTrip::IsReady(double Seconds)
{
	if (!bArrived || !Path.IsThere()) return false;
	const UZoomiesPace* Pace = UZoomiesPace::Get(this);
	const bool bPreparing = Pace && Pace->IsPreparing();
	if (Waited > LongestWait + ShaderWait) return true;
	// The very first time, the homes have only now told Unreal which shaders they need. Falling would be a slide show.
	if (bPreparing) return false;
	if (Waited > LongestWait) return true;
	if (!Ground || Stage->IsHeld()) return false;
	Found += Seconds;
	return (bNear && (Globe->GetLoaded() > 80.0f || Found > GroundWait)) || Found > NearWait;
}

void UZoomiesTrip::Travel(float Seconds)
{
	AZoomiesFlyer* Hero = Flyer();
	const UZoomiesEarth* Earth = UZoomiesEarth::Get(this);
	if (!Hero || !Earth) return;
	if (bArrived)
	{
		Waited += Seconds;
		if (!bNear && Waited >= NextLook)
		{
			NextLook = Waited + 0.25;
			bNear = Globe->IsNearSharp();
			if (bNear) Parts += FString::Printf(TEXT(", near ground %.1f"), Waited);
		}
		if (Ground && !bHeightKnown)
		{
			bHeightKnown = true;
			Parts += FString::Printf(TEXT(", height and homes %.1f"), Waited);
		}
		for (const FName Part : Held) if (!Stage->GetHolds().Contains(Part)) Parts += FString::Printf(TEXT(", %s %.1f"), *Part.ToString(), Waited);
		Held = Stage->GetHolds();
	}

	if (Still >= 0.0)
	{
		Still += Seconds;
		if (Stage->bGlobeGone || Still > StandStill)
		{
			Still = -1.0;
			Player()->SetViewTargetWithBlend(Hero, 1.6f, VTBlend_EaseInOut, 2.0f, true);
		}
	}
	else
	{
		Path.Step(Seconds);
	}

	if (!Path.IsDiving() && Path.GetLeft() < 0.0 && IsReady(Seconds))
	{
		for (const FName Part : Stage->GetHolds()) UE_LOG(LogZoomies, Warning, TEXT("%s was not ready when the fall began."), *Part.ToString());
		UE_LOG(LogZoomies, Log, TEXT("Trip: the place was ready after %.1f s, ground %.0f%% loaded, %.1f s of it for the ground alone%s%s"), Waited, Globe->GetLoaded(), Found, *Parts, Ground ? TEXT("") : TEXT(", but its height is unknown"));
		Path.Land(Ground ? *Ground : BlindGround);
	}
	FTripPath::FPoint Now = Path.Get();
	if (!bArrived && Now.Above > ArriveAt) Arrive();
	Globe->LightUp(Now.At.Lon, Now.At.Lat);
	if (Path.IsOver())
	{
		StartFall();
		return;
	}

	constexpr double Moment = 0.02;
	const Zoomies::FGeo Soon = Path.GetNext(Moment).At;
	const FVector At = Earth->GeoToWorld(Now.At.Lon, Now.At.Lat, Now.At.Height);
	const FVector Speed = Still >= 0.0 ? FVector::ZeroVector : (Earth->GeoToWorld(Soon.Lon, Soon.Lat, Soon.Height) - At) / Moment;
	const double Left = Path.GetLeft();
	Hero->Carry(At, Speed, Left >= 0.0 ? FMath::Clamp(1.0 - Left, 0.0, 1.0) : 0.0);

	// He arrives looking the way that the place wants to be seen.
	if (Path.IsThere())
	{
		const double Way = FMath::DegreesToRadians(Stage->GetTrip().Heading);
		const FVector Aim = Hero->Flight->GetAim().GetSafeNormal2D();
		const double Off = FMath::RadiansToDegrees(FMath::Atan2(Aim.X * -FMath::Cos(Way) - Aim.Y * FMath::Sin(Way), Aim.X * FMath::Sin(Way) - Aim.Y * FMath::Cos(Way)));
		Hero->Flight->AddLook(Off * FMath::Min(1.0, 1.2 * Seconds), 0.0);
	}
	Tell();
}

void UZoomiesTrip::Tell() const
{
	const FText& Title = Stage->GetTrip().Title;
	const UZoomiesPace* Pace = UZoomiesPace::Get(this);
	FText Words;
	if (Path.IsDiving()) Words = FText::Format(LOCTEXT("HereItComes", "Here comes {0}"), Title);
	else if (!Path.IsThere()) Words = FText::Format(LOCTEXT("OnTheWay", "On the way to {0}"), Title);
	else if (Pace && Pace->IsPreparing())
	{
		const int32 Left = ShadersLeft();
		Words = Left > 0 ? FText::Format(LOCTEXT("Shaders", "Unreal is getting the picture ready, {0} to go. Only the first time"), Left)
			: LOCTEXT("LastShaders", "Unreal is getting the picture ready. Only the first time");
	}
	else if (Globe->HasOwnHomes()) Words = FText::Format(LOCTEXT("Building", "Building the streets of {0}"), Title);
	else Words = FText::Format(LOCTEXT("Looking", "Looking for a spot above {0}"), Title);
	Stage->SetProgress(Path.GetProgress(), Words);
}

void UZoomiesTrip::StartFall()
{
	AZoomiesFlyer* Hero = Flyer();
	const Zoomies::FGeo At = Path.Get().At;
	const double Way = FMath::DegreesToRadians(Stage->GetTrip().Heading);
	Forget();
	// The origin lies at the place, so north is -Y.
	Hero->StartDrop(UZoomiesEarth::Get(this)->GeoToWorld(At.Lon, At.Lat, At.Height), FVector(FMath::Sin(Way), -FMath::Cos(Way), 0.0), FTripPath::FallSpeed);
	Stage->Enter(EZoomiesStage::Fall);
}

void UZoomiesTrip::VisitWonder(int32 Visit)
{
	AZoomiesFlyer* Hero = Flyer();
	const UZoomiesPortals* Portals = UZoomiesPortals::Get(this);
	if (!Hero || !Globe || !Portals) return;
	const TArray<FZoomiesVisit> Visits = Portals->GetVisits();
	if (!Visits.IsValidIndex(Visit)) return;

	Forget();
	ComeHome();
	Globe->GoTo(Visits[Visit].Lon, Visits[Visit].Lat);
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
