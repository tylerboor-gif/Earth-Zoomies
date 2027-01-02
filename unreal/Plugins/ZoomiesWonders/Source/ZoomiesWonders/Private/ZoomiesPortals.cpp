#include "ZoomiesPortals.h"

#include "Engine/AssetManager.h"
#include "Engine/HitResult.h"
#include "Engine/StreamableManager.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "WonderGate.h"
#include "WonderList.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesPortal.h"
#include "ZoomiesWonder.h"
#include "ZoomiesWonderBook.h"
#include "ZoomiesWork.h"

#define LOCTEXT_NAMESPACE "ZoomiesPortals"

namespace
{
	constexpr double SeeGates = 9000;    // metres; from here on the gates stand
	constexpr double Build = 12000;      // and from here the wonder behind them is built
	constexpr double Unbuild = 30000;    // and taken down again beyond this
	constexpr double LongStep = 60000;   // cm in one frame: he was put there, he didn't fly
	const FVector Stage(0, 0, -1.0e7);   // a wonder's middle: 100 km below, where the ground hides it

	UMaterialInterface* LookOf(const FString& Name)
	{
		return LoadObject<UMaterialInterface>(nullptr, *FString::Printf(TEXT("/ZoomiesWonders/Portals/%s.%s"), *Name, *Name));
	}

	FString BookOf(const FWonderFacts& Facts)
	{
		return FString::Printf(TEXT("/ZoomiesWonders/%s/DA_%s"), Facts.Id, Facts.Id);
	}

	wonders::Vec Same(const FVector& V) { return { V.X, V.Y, V.Z }; }

	/** The way through the sky gate leans up by its tilt: it is meant to be dived into. Both gates share this unless the low one stands to the east. */
	FVector HighWay(const FWonderFacts& Facts)
	{
		const double Tilt = FMath::DegreesToRadians(Facts.Tilt);
		return FVector(0, FMath::Cos(Tilt), FMath::Sin(Tilt));
	}
	FVector LowWay(const FWonderFacts& Facts) { return Facts.LowEast > 0 ? FVector::XAxisVector : FVector::YAxisVector; }

	int32 Cross(const FTransform& Stands, const FVector& Middle, const FVector& Way, double Wide, double High, const FVector& From, const FVector& To)
	{
		const FVector Across = (FVector::UpVector ^ Way).GetSafeNormal();
		wonders::Gate Gate;
		Gate.middle = Same(Middle);
		Gate.through = Same(Way);
		Gate.wide = Same(Across);
		Gate.high = Same((Way ^ Across).GetSafeNormal());
		Gate.radiusWide = Wide * 100;
		Gate.radiusHigh = High * 100;
		return wonders::crossed(Gate, Same(Stands.InverseTransformPositionNoScale(From)), Same(Stands.InverseTransformPositionNoScale(To)));
	}
}

UZoomiesPortals* UZoomiesPortals::Get(const UObject* WorldContext)
{
	const UWorld* World = WorldContext ? WorldContext->GetWorld() : nullptr;
	return World ? World->GetSubsystem<UZoomiesPortals>() : nullptr;
}

bool UZoomiesPortals::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return Super::ShouldCreateSubsystem(Outer) && World && World->IsGameWorld() && !FParse::Param(FCommandLine::Get(), TEXT("NoWonders"));
}

TStatId UZoomiesPortals::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UZoomiesPortals, STATGROUP_Tickables); }

void UZoomiesPortals::OnWorldBeginPlay(UWorld& World)
{
	Super::OnWorldBeginPlay(World);
	Earth = UZoomiesEarth::Get(this);
	if (Earth) Earth->OnOriginMoved.AddUObject(this, &UZoomiesPortals::FollowOrigin);
	const TConstArrayView<FWonderFacts> All = AllWonders();
	for (int32 Index = 0; Index < All.Num(); ++Index)
	{
		// The setup script writes the book last, so where it is, the rest is too.
		// The setup script writes this note last. Without it, a wonder whose making was broken off would open half empty.
		const FString Note = FPackageName::LongPackageNameToFilename(FString::Printf(TEXT("/ZoomiesWonders/%s/made"), All[Index].Id), TEXT(".sum"));
		if (FPaths::FileExists(Note) && FPackageName::DoesPackageExist(BookOf(All[Index]))) Here.Add(Index);
	}
	UE_LOG(LogZoomies, Log, TEXT("Wonders on this computer: %d of %d"), Here.Num(), All.Num());
}

void UZoomiesPortals::Deinitialize()
{
	if (Earth) Earth->OnOriginMoved.RemoveAll(this);
	if (Loading) Loading->CancelHandle();
	Loading.Reset();
	Super::Deinitialize();
}

FTransform UZoomiesPortals::Stand(const FWonderFacts& Facts) const
{
	return Earth->PlaceToWorld(Facts.Lon, Facts.Lat, Facts.Base);
}

void UZoomiesPortals::FollowOrigin(const FTransform&)
{
	bHasLast = false;
	if (Gates && Near != INDEX_NONE) Gates->SetActorTransform(Stand(AllWonders()[Near]));
}

double UZoomiesPortals::HeightInside(const FVector& World) const { return (World.Z - Stage.Z) / 100.0; }

void UZoomiesPortals::Tick(float Seconds)
{
	Super::Tick(Seconds);
	const APlayerController* Player = GetWorld()->GetFirstPlayerController();
	const APawn* Him = Player ? Player->GetPawn() : nullptr;
	if (!Earth || !Him || Here.IsEmpty()) return;

	const double Now = GetWorld()->GetTimeSeconds();
	if (Now > WordsUntil) Words = FText::GetEmpty();
	const FVector At = Him->GetActorLocation();

	if (!IsInside() && Now >= NextLook)
	{
		NextLook = Now + 0.25;
		LookAround(At);
	}
	const bool bWhole = Wonder && Wonder->IsWhole();
	if (bWhole && Began > 0)
	{
		UE_LOG(LogZoomies, Log, TEXT("%s stands after %.1f s"), AllWonders()[Prepared].Id, FPlatformTime::Seconds() - Began);
		Began = 0;
	}
	if (Gates) Gates->SetOpen(bWhole && Prepared == Near ? 1 : 0);

	if (bHasLast && FVector::DistSquared(Last, At) < FMath::Square(LongStep) && Now > QuietUntil)
	{
		// Either of these may move him, so what follows must not use At.
		if (IsInside()) TryExit(Last, At);
		else if (bWhole && Prepared == Near) TryGates(Last, At);
	}
	Last = Him->GetActorLocation();
	bHasLast = true;
}

void UZoomiesPortals::LookAround(const FVector& At)
{
	const TConstArrayView<FWonderFacts> All = AllWonders();
	int32 Nearest = INDEX_NONE;
	double Away = TNumericLimits<double>::Max();
	for (const int32 Index : Here)
	{
		const double Distance = FVector::Dist(At, Stand(All[Index]).GetLocation()) / 100.0;
		if (Distance < Away)
		{
			Away = Distance;
			Nearest = Index;
		}
	}

	if (Away < Build) Prepare(Nearest);
	else if (Away > Unbuild) Forget();

	const int32 Now = Away < SeeGates ? Nearest : INDEX_NONE;
	if (Now != Near)
	{
		if (Gates) Gates->Destroy();
		Gates = nullptr;
		Near = Now;
		if (Near != INDEX_NONE) StandGates(Near);
	}
	if (Near == INDEX_NONE) return;
	FindFoot(At);

	const FText Title = FText::FromString(All[Near].Title);
	Words = Wonder && Wonder->IsWhole() && Prepared == Near
		? FText::Format(LOCTEXT("Open", "{0}: fly through the ring"), Title)
		: FText::Format(LOCTEXT("Opening", "{0}: the gate is opening, {1}"), Title, FText::AsPercent(Wonder ? Wonder->GetProgress() : 0.0f));
	WordsUntil = GetWorld()->GetTimeSeconds() + 1;
}

/** Real ground may lie higher than the maps say, and must not bury the low gate. */
void UZoomiesPortals::FindFoot(const FVector& At)
{
	if (bFootFound || !Gates) return;
	const FWonderFacts& Facts = AllWonders()[Near];
	FHitResult Hit;
	const FVector Above = Stand(Facts).TransformPositionNoScale(FVector(Facts.LowEast * 100, 0, 60000));
	if (FVector::DistSquared(At, Above) > FMath::Square(300000.0) || !Earth->FindGround(Above, Hit, Gates, 3000)) return;
	bFootFound = true;
	const double Found = Earth->AltitudeAt(Hit.ImpactPoint);
	if (FMath::Abs(Found - LowFoot) < 2 || Found - Facts.Base > Facts.High - 60) return;
	// Never lower than the maps say: the flat globe without a key lies at sea level.
	LowFoot = FMath::Max(Found, Facts.Base);
	Gates->Destroy();
	StandGates(Near);
}

void UZoomiesPortals::StandGates(int32 Index)
{
	const FZoomiesWork Doing(TEXT("wonder: its gates"));
	const FWonderFacts& Facts = AllWonders()[Index];
	if (!Gates) { bFootFound = false; LowFoot = Facts.Base; }
	Gates = GetWorld()->SpawnActor<AZoomiesPortal>(AZoomiesPortal::StaticClass(), Stand(Facts));
	UMaterialInterface* Window = LookOf(FString::Printf(TEXT("MI_Portal_%s"), Facts.Id));
	UMaterialInterface* Gold = LookOf(TEXT("MI_PortalGold"));
	const double Rise = LowFoot - Facts.Base;
	Gates->AddGate(FVector(0, 0, Facts.High * 100), HighWay(Facts), Facts.HighWide, Facts.HighHigh, Window, Gold);
	Gates->AddGate(FVector(Facts.LowEast, 0, Facts.Low + Rise) * 100, LowWay(Facts), Facts.LowWide, Facts.LowHigh, Window, Gold);
	Gates->AddShaft(FVector(0, 0, -30 * 100), 52, Facts.High + 75, LookOf(FString::Printf(TEXT("MI_Shaft_%s"), Facts.Id)));
}

void UZoomiesPortals::Prepare(int32 Index)
{
	if (Prepared == Index) return;
	Forget();
	Prepared = Index;
	Began = FPlatformTime::Seconds();
	const FString Path = BookOf(AllWonders()[Index]);
	Loading = UAssetManager::GetStreamableManager().RequestAsyncLoad(
		FSoftObjectPath(FString::Printf(TEXT("%s.%s"), *Path, *FPackageName::GetShortName(Path))),
		FStreamableDelegate::CreateUObject(this, &UZoomiesPortals::OnBook));
}

void UZoomiesPortals::OnBook()
{
	UZoomiesWonderBook* Book = Loading ? Cast<UZoomiesWonderBook>(Loading->GetLoadedAsset()) : nullptr;
	if (!Book)
	{
		UE_LOG(LogZoomies, Error, TEXT("A wonder did not load. Its gate stays closed."));
		return;
	}
	const FZoomiesWork Doing(TEXT("wonder: its water, fire and air"));
	Wonder = GetWorld()->SpawnActor<AZoomiesWonder>(AZoomiesWonder::StaticClass(), FTransform(Stage));
	Wonder->Build(Book);
}

void UZoomiesPortals::Forget()
{
	const FZoomiesWork Doing(TEXT("wonder: gone"));
	if (Loading) Loading->CancelHandle();
	Loading.Reset();
	if (Wonder) Wonder->Destroy();
	if (Exit) Exit->Destroy();
	Wonder = nullptr;
	Exit = nullptr;
	Prepared = INDEX_NONE;
}

void UZoomiesPortals::TryGates(const FVector& From, const FVector& To)
{
	const FWonderFacts& Facts = AllWonders()[Near];
	const FTransform Stands = Stand(Facts);
	const double Rise = LowFoot - Facts.Base;
	if (const int32 Way = Cross(Stands, FVector(0, 0, Facts.High * 100), HighWay(Facts), Facts.HighWide, Facts.HighHigh, From, To))
	{
		Enter(false, Way, To);
	}
	else if (const int32 LowerWay = Cross(Stands, FVector(Facts.LowEast, 0, Facts.Low + Rise) * 100, LowWay(Facts), Facts.LowWide, Facts.LowHigh, From, To))
	{
		Enter(true, LowerWay, To);
	}
}

void UZoomiesPortals::Enter(bool bLow, int32 Way, const FVector& At)
{
	const FZoomiesWork Doing(TEXT("wonder: going in"));
	const FWonderFacts& Facts = AllWonders()[Near];
	bLowUsed = bLow;
	WayIn = Way;
	Inside = Near;

	Exit = GetWorld()->SpawnActor<AZoomiesPortal>(AZoomiesPortal::StaticClass(), FTransform(Stage));
	Exit->AddGate(WonderSpace::Point(Facts.Exit), WonderSpace::Flat(Facts.Outward), Facts.ExitWide, Facts.ExitHigh, LookOf(TEXT("MI_PortalHome")), LookOf(TEXT("MI_PortalGold")));
	Exit->SetOpen(1);
	if (Gates) Gates->SetActorHiddenInGame(true);
	Wonder->SetLit(true);

	FZoomiesPassage Passage;
	Passage.bInto = true;
	Passage.To = Stage + WonderSpace::Point(Facts.Entry);
	Passage.Heading = WonderSpace::Flat(Facts.Ahead);
	const FVector Up = Earth->UpAt(At);
	const FVector Through = Stand(Facts).TransformVectorNoScale(bLow ? LowWay(Facts) : HighWay(Facts)) * Way;
	const APawn* Him = GetWorld()->GetFirstPlayerController()->GetPawn();
	FVector Going = FVector::VectorPlaneProject(Him->GetVelocity(), Up);
	// Falling straight down says nothing about where he is heading.
	if (Going.Size() < 100) Going = FVector::VectorPlaneProject(Through, Up);
	const FTransform Old(FRotationMatrix::MakeFromZX(Up, Going).ToQuat(), At);
	const FTransform New(FRotationMatrix::MakeFromZX(FVector::UpVector, Passage.Heading).ToQuat(), Passage.To);
	Passage.OldToNew = Old.Inverse() * New;

	Words = FText::Format(LOCTEXT("Inside", "{0}. The blue gate behind you leads back"), FText::FromString(Facts.Title));
	WordsUntil = GetWorld()->GetTimeSeconds() + 9;
	QuietUntil = GetWorld()->GetTimeSeconds() + 0.5;
	UE_LOG(LogZoomies, Log, TEXT("Into %s"), Facts.Id);
	OnPassed.Broadcast(Passage);
}

void UZoomiesPortals::TryExit(const FVector& From, const FVector& To)
{
	const FWonderFacts& Facts = AllWonders()[Inside];
	const FVector Spot = (To - Stage) / 100.0;
	const bool bBeyond = FVector2D(Spot.X, Spot.Y - Facts.ReachSouth).Size() > Facts.Reach || Spot.Z > Facts.Top || Spot.Z < -300;
	if (bBeyond || Cross(FTransform(Stage), WonderSpace::Point(Facts.Exit), WonderSpace::Flat(Facts.Outward), Facts.ExitWide, Facts.ExitHigh, From, To) > 0) GoBack(To);
}

/** Out of the gate he used, on the side he came from, flying away from it. */
void UZoomiesPortals::GoBack(const FVector& At)
{
	const FWonderFacts& Facts = AllWonders()[Inside];
	const FTransform Stands = Stand(Facts);
	const FVector Middle = bLowUsed ? FVector(Facts.LowEast, 0, Facts.Low + LowFoot - Facts.Base) : FVector(0, 0, Facts.High);
	const FVector Away = FVector::VectorPlaneProject((bLowUsed ? LowWay(Facts) : HighWay(Facts)) * -WayIn, FVector::UpVector).GetSafeNormal();

	FZoomiesPassage Passage;
	Passage.To = Stands.TransformPositionNoScale(Middle * 100 + Away * 6000);
	Passage.Heading = Stands.TransformVectorNoScale(Away);
	// Today's Babylon has houses where the low gate lets him out. Above their roofs, not in a room.
	const FVector Up = Earth->UpAt(Passage.To);
	FHitResult Roof;
	if (Earth->FindGround(Passage.To + Up * 60000, Roof, Gates, 1000)) Passage.To += Up * FMath::Max(0.0, FVector::DotProduct(Roof.ImpactPoint - Passage.To, Up) + 2500);
	const APawn* Him = GetWorld()->GetFirstPlayerController()->GetPawn();
	FVector Going = FVector::VectorPlaneProject(Him->GetVelocity(), FVector::UpVector);
	if (Going.Size() < 100) Going = WonderSpace::Flat(Facts.Outward);
	const FTransform Old(FRotationMatrix::MakeFromZX(FVector::UpVector, Going).ToQuat(), At);
	const FTransform New(FRotationMatrix::MakeFromZX(Up, Passage.Heading).ToQuat(), Passage.To);
	Passage.OldToNew = Old.Inverse() * New;

	Leave();
	UE_LOG(LogZoomies, Log, TEXT("Back from %s"), Facts.Id);
	OnPassed.Broadcast(Passage);
}

void UZoomiesPortals::Leave()
{
	if (!IsInside()) return;
	Inside = INDEX_NONE;
	bHasLast = false;
	QuietUntil = GetWorld()->GetTimeSeconds() + 1.5;
	if (Wonder) Wonder->SetLit(false);
	if (Exit) Exit->Destroy();
	Exit = nullptr;
	if (Gates) Gates->SetActorHiddenInGame(false);
}

TArray<FZoomiesVisit> UZoomiesPortals::GetVisits() const
{
	TArray<FZoomiesVisit> Visits;
	for (const int32 Index : Here)
	{
		const FWonderFacts& Facts = AllWonders()[Index];
		Visits.Add({ FName(Facts.Id), FText::FromString(Facts.Title), Facts.Lon, Facts.Lat });
	}
	return Visits;
}

bool UZoomiesPortals::IsOpen() const { return !IsInside() && Near != INDEX_NONE && Near == Prepared && Wonder && Wonder->IsWhole(); }
FName UZoomiesPortals::GetInside() const { return IsInside() ? FName(AllWonders()[Inside].Id) : FName(); }
FTransform UZoomiesPortals::GetStage() const { return FTransform(Stage); }

bool UZoomiesPortals::GetGate(FName Id, const FVector& Close, FVector& Middle) const
{
	if (!Earth) return false;
	for (const int32 Index : Here)
	{
		const FWonderFacts& Facts = AllWonders()[Index];
		if (Id != FName(Facts.Id)) continue;
		const FTransform Stands = Stand(Facts);
		// The low gate may have been raised onto real ground, which is known only once it stands.
		const double Rise = Index == Near ? LowFoot - Facts.Base : 0;
		const FVector High = Stands.TransformPositionNoScale(FVector(0, 0, Facts.High) * 100);
		const FVector Low = Stands.TransformPositionNoScale(FVector(Facts.LowEast, 0, Facts.Low + Rise) * 100);
		Middle = FVector::DistSquared(Close, High) < FVector::DistSquared(Close, Low) ? High : Low;
		return true;
	}
	return false;
}

bool UZoomiesPortals::GetWayOut(FVector& Middle) const
{
	if (!IsInside()) return false;
	Middle = Stage + WonderSpace::Point(AllWonders()[Inside].Exit);
	return true;
}

bool UZoomiesPortals::GetStart(int32 Visit, FVector& Location, FVector& Heading) const
{
	if (!Earth || !Here.IsValidIndex(Visit)) return false;
	const FWonderFacts& Facts = AllWonders()[Here[Visit]];
	const FTransform Stands = Stand(Facts);
	// North of the sky gate and a little above, so that the wonder's gate fills the view.
	Location = Stands.TransformPositionNoScale(FVector(0, -260, Facts.High + 45) * 100);
	Heading = Stands.TransformVectorNoScale(FVector::YAxisVector);
	return true;
}

#undef LOCTEXT_NAMESPACE
