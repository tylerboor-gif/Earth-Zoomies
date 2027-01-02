#include "ShowcaseSubsystem.h"

#include "Algo/Sort.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "HAL/FileManager.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformMemory.h"
#include "HAL/PlatformTime.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/CommandLine.h"
#include "ShowcaseArea.h"
#include "ShowcaseLayout.h"
#include "ZoomiesEarth.h"
#include "ZoomiesLaserComponent.h"
#include "ZoomiesPace.h"
#include "ZoomiesShowcaseLog.h"
#include "ZoomiesStage.h"

#define LOCTEXT_NAMESPACE "Showcase"

namespace
{
	const FName First(TEXT("Showcase")); // the piece with the spot to land on; the others add their name to this
	const double HalfSide = 512.0;       // metres
	const double LoadWithin = 3500.0, DropBeyond = 4500.0; // metres from a piece's edge: from any of nine the other eight
	const double CloseWithin = 250.0, CloseBeyond = 400.0; // metres: solid, with a lawn
	const double LaserReach = 3000.0;    // metres
	// A piece that is only seen takes 250 MB, the ordinary homes on the same land more. So all pieces stand always, and memory decides only how fast they follow each other.
	const uint64 Plenty = 3ull << 29;    // bytes free
	const double Patience = 20.0;        // seconds
	const double Ahead = 5.0;            // seconds: pieces he flies towards come first
	const double Haste = 0.2;            // so much of each frame goes into files while a trip waits for its piece. Unreal alone takes 5 ms, and a slow game would wait for a minute

	TAutoConsoleVariable<int32> Most(TEXT("zoomies.TestAreaPieces"), 9, TEXT("So many prepared pieces stand at the same time, the nearest"));
	// For the robot player: 0 while a piece is being put up.
	TAutoConsoleVariable<int32> Ready(TEXT("zoomies.TestAreaReady"), 1, TEXT("0 while a piece of the test area is still being put up"));

	FString Folder()
	{
		const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("ZoomiesShowcase"));
		return Plugin ? Plugin->GetContentDir() / TEXT("Place") : FString();
	}
}

void UShowcaseSubsystem::OnWorldBeginPlay(UWorld& World)
{
	Super::OnWorldBeginPlay(World);
	if (FParse::Param(FCommandLine::Get(), TEXT("NoShowcase"))) return;
	UZoomiesStage* const Stage = UZoomiesStage::Get(this);
	UZoomiesEarth* const Earth = UZoomiesEarth::Get(this);
	if (!Stage || !Earth) return;

	TArray<FString> Names;
	IFileManager::Get().FindFiles(Names, *(Folder() / TEXT("p_*")), false, true);
	Names.Sort();
	for (const FString& Name : Names)
	{
		const TSharedRef<FShowcaseLayout> Head = MakeShared<FShowcaseLayout>();
		// The setup script notes when all models of a piece are made.
		if (!FPaths::FileExists(FPaths::GetPath(Folder()) / TEXT("Models") / Name / TEXT("whole.txt")) || !Head->Load(Folder() / Name / TEXT("layout.bin"), true)) continue;
		FShowcasePiece& Piece = Pieces.AddDefaulted_GetRef();
		const bool bFirst = Name == TEXT("p_0_0");
		Piece.Name = Name;
		TArray<FString> Steps;
		Name.ParseIntoArray(Steps, TEXT("_"));
		if (Steps.Num() == 3) Piece.Step = FIntPoint(FCString::Atoi(*Steps[1]), FCString::Atoi(*Steps[2]));
		Piece.Id = bFirst ? First : FName(First.ToString() + Name.RightChop(1));
		Piece.Head = Head;

		if (UZoomiesPace* const Pace = UZoomiesPace::Get(this)) Pace->AddFinished(Piece.Id);
		if (!bFirst) continue;

		FZoomiesSpot Spot;
		Spot.Id = Piece.Id;
		Spot.Title = LOCTEXT("Title", "Chilesburg, Kentucky");
		Spot.Line = LOCTEXT("Line", "A real suburb, measured house by house. Land by the pond.");
		Spot.Lon = Head->SpotLon;
		Spot.Lat = Head->SpotLat;
		Spot.Heading = Head->Heading;
		Spot.bFeatured = true;
		const FString Picture = Folder() / TEXT("Shared/card.jpg");
		if (FPaths::FileExists(Picture)) Spot.Picture = FPaths::ConvertRelativePathToFull(Picture);
		Stage->AddSpot(Spot);
	}
	TArray<FShowcasePiece*> All;
	for (FShowcasePiece& Piece : Pieces) All.Add(&Piece);
	Own(All);
	UE_LOG(LogShowcase, Display, TEXT("%d prepared pieces in this package."), Pieces.Num());
	if (Pieces.IsEmpty()) return;
	Trip = Stage->OnTrip.AddUObject(this, &UShowcaseSubsystem::SetOff);
	Moved = Earth->OnOriginMoved.AddWeakLambda(this, [this](const FTransform&) { for (const FShowcasePiece& Piece : Pieces) if (Piece.Area) Piece.Area->Place(); });
}

FZoomiesClaim UShowcaseSubsystem::Describe(const FShowcasePiece& Piece) const
{
	const FShowcaseLayout& Head = *Piece.Head;
	FZoomiesClaim New;
	New.Id = Piece.Id;
	New.bGround = true;
	const auto Beside = [&](int32 East, int32 North) { return Pieces.ContainsByPredicate([&](const FShowcasePiece& One) { return One.bOwned && One.Step == Piece.Step + FIntPoint(East, North); }); };
	const bool Near[4] = { Beside(0, -1), Beside(1, 0), Beside(0, 1), Beside(-1, 0) };
	// Our ground ends a little beyond its square. Ordinary land begins a metre and a half inside it, so that no slit shows between them,
	// and squares side by side overlap by half a metre, or a strip of ordinary land would stay there.
	const auto Reach = [&](int32 Side) { return (Near[Side] ? HalfSide + 0.5 : HalfSide - 1.5) / HalfSide; };
	const double West = -Reach(3), East = Reach(1), South = -Reach(0), North = Reach(2);
	for (const FVector2D& At : { FVector2D(West, South), FVector2D(East, South), FVector2D(East, North), FVector2D(West, North) })
	{
		const double X = At.X * 0.5 + 0.5, Y = At.Y * 0.5 + 0.5;
		New.Corners.Add(Head.Corners[0] * ((1.0 - X) * (1.0 - Y)) + Head.Corners[1] * (X * (1.0 - Y)) + Head.Corners[2] * (X * Y) + Head.Corners[3] * ((1.0 - X) * Y));
	}
	for (int32 Side = 0; Side < 4; Side++) if (!Near[Side]) New.Edge.Append(Head.Edges[Side]);
	return New;
}

void UShowcaseSubsystem::Own(const TArray<FShowcasePiece*>& Wanted)
{
	bool bChanged = false;
	TArray<FName> Gone;
	for (FShowcasePiece& Piece : Pieces)
	{
		const bool bOwn = Wanted.Contains(&Piece);
		if (bOwn == Piece.bOwned) continue;
		bChanged = true;
		if (!bOwn)
		{
			Show(Piece, false);
			Gone.Add(Piece.Id);
		}
		Piece.bOwned = bOwn;
	}
	if (!bChanged) return;
	// Those that stay have other neighbours now, so their borders change too.
	TArray<FZoomiesClaim> New;
	for (const FShowcasePiece& Piece : Pieces) if (Piece.bOwned) New.Add(Describe(Piece));
	UZoomiesStage::Get(this)->Reclaim(New, Gone);
	UE_LOG(LogShowcase, Display, TEXT("%d of %d prepared pieces are claimed."), New.Num(), Pieces.Num());
}

TArray<FShowcasePiece*> UShowcaseSubsystem::Sort(const FVector& Now, const FVector& Soon)
{
	const UZoomiesEarth* const Earth = UZoomiesEarth::Get(this);
	TArray<FShowcasePiece*> Order;
	for (FShowcasePiece& Piece : Pieces)
	{
		Piece.Away = AwayFrom(Piece, Earth->PlaceToWorld(Piece.Head->Lon, Piece.Head->Lat, Piece.Head->Altitude), Now, Soon);
		Order.Add(&Piece);
	}
	Algo::SortBy(Order, [](const FShowcasePiece* Piece) { return Piece->Away; });
	return Order;
}

void UShowcaseSubsystem::Deinitialize()
{
	if (UZoomiesStage* const Stage = UZoomiesStage::Get(this)) Stage->OnTrip.Remove(Trip);
	if (UZoomiesEarth* const Earth = UZoomiesEarth::Get(this)) Earth->OnOriginMoved.Remove(Moved);
	Super::Deinitialize();
}

/** The trip waits for the piece he lands in and for no other. Its neighbours come while he falls. */
void UShowcaseSubsystem::SetOff(const FZoomiesSpot& To)
{
	UZoomiesStage* const Stage = UZoomiesStage::Get(this);
	// Once for each trip, before any ordinary home is asked for: in flight a change makes the homes around it anew. What isn't claimed gets ordinary homes.
	const FVector At = UZoomiesEarth::Get(this)->PlaceToWorld(To.Lon, To.Lat, Pieces[0].Head->Altitude).GetLocation();
	TArray<FShowcasePiece*> Order = Sort(At, At);
	if (Order[0]->Away < LoadWithin)
	{
		Order.SetNum(FMath::Clamp(Most->GetInt(), 1, Order.Num()));
		Own(Order);
	}
	// He is leaving, and nobody sees one long frame now. The next place needs the memory at once.
	int32 Gone = 0;
	const double From = FPlatformTime::Seconds();
	for (FShowcasePiece& Piece : Pieces)
	{
		if (!Piece.Area || Piece.Away < DropBeyond) continue;
		Show(Piece, false, true);
		Gone++;
	}
	if (Gone)
	{
		GEngine->ForceGarbageCollection(true);
		UE_LOG(LogShowcase, Display, TEXT("%d pieces taken down in %.0f ms."), Gone, (FPlatformTime::Seconds() - From) * 1000.0);
	}
	const FZoomiesClaim* const Claim = Stage->FindClaim(To.Lon, To.Lat);
	FShowcasePiece* const Into = Claim ? Pieces.FindByPredicate([&](const FShowcasePiece& Piece) { return Piece.Id == Claim->Id; }) : nullptr;
	Landing = NAME_None;
	Look = 0.0;
	if (!Into) return;
	Show(*Into, true);
	if (Into->Area) Into->Area->SetClose(true, At);
	if (!Into->Area || Into->Area->IsReady()) return;
	Landing = Into->Id;
	Stage->Hold(First);
}

void UShowcaseSubsystem::Show(FShowcasePiece& Piece, bool bShow, bool bAtOnce)
{
	if (bShow == (Piece.Area != nullptr)) return;
	if (!bShow)
	{
		UE_LOG(LogShowcase, Display, TEXT("%s goes."), *Piece.Name);
		if (UZoomiesStage* const Stage = UZoomiesStage::Get(this)) Stage->SetStanding(Piece.Id, false);
		if (bAtOnce) Piece.Area->Destroy();
		else
		{
			Piece.Area->Leave();
			Leaving.Add(Piece.Area);
		}
		Piece.Area = nullptr;
		return;
	}
	FActorSpawnParameters How;
	How.ObjectFlags |= RF_Transient;
	Piece.Area = GetWorld()->SpawnActor<AShowcaseArea>(How);
	if (Piece.Area) Piece.Area->Begin(Piece.Head.ToSharedRef(), Folder() / Piece.Name, Piece.Name);
}

bool UShowcaseSubsystem::FindPlayer(FVector& Now, FVector& Soon) const
{
	const UZoomiesEarth* const Earth = UZoomiesEarth::Get(this);
	const UZoomiesStage* const Stage = UZoomiesStage::Get(this);
	if (!Earth || !Stage || Stage->GetStage() == EZoomiesStage::Space) return false;
	const APlayerController* const Player = GetWorld()->GetFirstPlayerController();
	const APawn* const Pawn = Player ? Player->GetPawn() : nullptr;
	if (Stage->GetStage() == EZoomiesStage::Free && Pawn)
	{
		Now = Pawn->GetActorLocation();
		Soon = Now + Pawn->GetVelocity() * Ahead;
		return true;
	}
	const FZoomiesSpot& To = Stage->GetTrip();
	Now = Soon = Earth->PlaceToWorld(To.Lon, To.Lat, Pieces[0].Head->Altitude).GetLocation();
	return true;
}

double UShowcaseSubsystem::AwayFrom(const FShowcasePiece& Piece, const FTransform& Place, const FVector& Now, const FVector& Soon)
{
	// The nearest he gets to the square on his way: a few points on it are enough for a square this large.
	double Best = UE_DOUBLE_BIG_NUMBER;
	for (int32 I = 0; I <= 8; I++)
	{
		const FVector At = Place.InverseTransformPosition(FMath::Lerp(Now, Soon, I / 8.0)) / 100.0;
		Best = FMath::Min(Best, FVector(FMath::Max(FMath::Abs(At.X) - HalfSide, 0.0), FMath::Max(FMath::Abs(At.Y) - HalfSide, 0.0), FMath::Max(At.Z, 0.0)).Size());
	}
	return Best;
}

/** What he is close to, what he reaches in the next seconds, and what his laser points at. */
void UShowcaseSubsystem::Touch(const FVector& Now)
{
	const APlayerController* const Player = GetWorld()->GetFirstPlayerController();
	const APawn* const Pawn = Player ? Player->GetPawn() : nullptr;
	const UZoomiesLaserComponent* const Laser = Pawn ? Pawn->FindComponentByClass<UZoomiesLaserComponent>() : nullptr;
	const double Clock = FPlatformTime::Seconds();
	for (FShowcasePiece& Piece : Pieces)
	{
		if (!Piece.Area) continue;
		FVector Around = Now;
		bool bNear = Piece.Away < CloseWithin;
		if (Laser && Laser->IsOn())
		{
			const FTransform Place = Piece.Area->GetActorTransform();
			const FVector Eye = Place.InverseTransformPosition(Player->PlayerCameraManager->GetCameraLocation()), Way = Place.InverseTransformVector(Player->GetControlRotation().Vector());
			// Where the beam comes down to the height of the roofs, or its end.
			const double Far = FMath::Min(Way.Z < -0.01 ? FMath::Max(Eye.Z / -Way.Z, 0.0) : UE_DOUBLE_BIG_NUMBER, LaserReach * 100.0);
			for (double Part = 0.25; Part <= 1.0 && !bNear; Part += 0.25)
			{
				const FVector At = Eye + Way * (Far * Part);
				if (At.Z > 6000.0 || FMath::Max(FMath::Abs(At.X), FMath::Abs(At.Y)) > HalfSide * 100.0) continue;
				bNear = true;
				Around = Place.TransformPosition(At);
			}
		}
		if (bNear) Piece.Wanted = Clock;
		// Not at once, or a piece at the edge of his way would turn again and again.
		if (bNear || (Piece.Away > CloseBeyond && Clock - Piece.Wanted > 15.0)) Piece.Area->SetClose(bNear, Around);
	}
}

bool UShowcaseSubsystem::MayCome()
{
	const double Now = FPlatformTime::Seconds();
	const FPlatformMemoryStats Memory = FPlatformMemory::GetStats();
	const FPlatformMemoryStats::EMemoryPressureStatus Pressure = Memory.GetMemoryPressureStatus(); // a Mac says so itself
	const bool bRoom = Memory.AvailablePhysical > Plenty && Pressure != FPlatformMemoryStats::EMemoryPressureStatus::Critical;
	if (!bRoom && Tight == 0.0) Tight = Now;
	if (!bRoom && Now - Tight < Patience) return false;
	if (!bRoom) UE_LOG(LogShowcase, Display, TEXT("Only %llu MB free, the next piece comes all the same."), Memory.AvailablePhysical >> 20);
	Tight = 0.0;
	return true;
}

void UShowcaseSubsystem::Tick(float Seconds)
{
	if (Pieces.IsEmpty()) return;
	UZoomiesStage* const Stage = UZoomiesStage::Get(this);
	UZoomiesEarth* const Earth = UZoomiesEarth::Get(this);
	if (!Leaving.IsEmpty() && !Leaving.ContainsByPredicate([](const TWeakObjectPtr<AShowcaseArea>& One) { return One.IsValid(); }))
	{
		// ZoomiesPace would wait up to five minutes for a quiet moment, and so much memory can't wait.
		Leaving.Reset();
		GEngine->ForceGarbageCollection(false);
	}
	const FShowcasePiece* Coming = nullptr;
	int32 Arriving = 0;
	bool bFetching = false;
	for (const FShowcasePiece& Piece : Pieces)
	{
		if (Piece.Area && !Piece.Area->IsReady())
		{
			if (!Coming || Piece.Id == Landing) Coming = &Piece;
			Arriving++;
			bFetching |= !Piece.Area->HasFiles();
		}
		else if (Piece.Area && Stage) Stage->SetStanding(Piece.Id, true); // the globe's own ground stays until ours is there
	}
	Ready->Set(Coming ? 0 : 1);
	if (!Landing.IsNone())
	{
		if (Coming && Coming->Id == Landing)
		{
			if (!Coming->Area->HasFiles()) ProcessAsyncLoading(true, false, Seconds * Haste);
			return;
		}
		Landing = NAME_None;
		if (Stage) Stage->LetGo(First);
	}
	Look -= Seconds;
	if (Look > 0.0 || !Stage || !Earth) return;
	Look = 0.25;
	FVector Now, Soon;
	if (!FindPlayer(Now, Soon)) return;
	const TArray<FShowcasePiece*> Order = Sort(Now, Soon).FilterByPredicate([](const FShowcasePiece* Piece) { return Piece->bOwned; });
	Touch(Now);
	int32 Standing = 0;
	for (const FShowcasePiece& Piece : Pieces) Standing += Piece.Area != nullptr;
	const int32 Room = FMath::Max(Most->GetInt(), 1);
	for (int32 I = 0; I < Order.Num(); I++) if (Order[I]->Away > DropBeyond || I >= Room + 1) Show(*Order[I], false); // one to spare, or two at the same distance take turns
	if (bFetching || Arriving > 1) return; // one fetches its files while another is put up; more, and the nearest would wait for the farthest
	Standing = 0;
	for (const FShowcasePiece& Piece : Pieces) Standing += Piece.Area != nullptr;
	// While he falls, those he looks at come first, or their land would lie flat and blurred before him. Later the nearest on his way do.
	const FZoomiesSpot& To = Stage->GetTrip();
	const double Turn = FMath::DegreesToRadians(To.Heading);
	const bool bFalls = Stage->GetStage() != EZoomiesStage::Free;
	const FVector Front = bFalls ? Now + Earth->PlaceToWorld(To.Lon, To.Lat, Pieces[0].Head->Altitude).TransformVectorNoScale(FVector(FMath::Sin(Turn), -FMath::Cos(Turn), 0.0)) * (HalfSide * 200.0) : Now;
	FShowcasePiece* Next = nullptr;
	double Best = UE_DOUBLE_BIG_NUMBER;
	for (int32 I = 0; I < FMath::Min(Room, Order.Num()); I++)
	{
		if (Order[I]->Away > LoadWithin) break;
		if (Order[I]->Area) continue;
		const FShowcaseLayout& Head = *Order[I]->Head;
		const double Rank = bFalls ? FVector::Dist(Front, Earth->PlaceToWorld(Head.Lon, Head.Lat, Head.Altitude).GetLocation()) : I;
		if (Rank >= Best) continue;
		Best = Rank;
		Next = Order[I];
	}
	if (!Next || !MayCome()) return;
	if (Standing > Room) Show(*Order[Room], false);
	Show(*Next, true);
}

TStatId UShowcaseSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UShowcaseSubsystem, STATGROUP_Tickables);
}

#undef LOCTEXT_NAMESPACE
