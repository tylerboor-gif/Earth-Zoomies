#include "ZoomiesPlaces.h"

#include "Core/PlaceFile.h"
#include "Core/PlaceHost.h"
#include "Dom/JsonObject.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "Async/Async.h"
#include "Engine/StaticMesh.h"
#include "PlaceMeshes.h"
#include "PlaceServices.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "ZoomiesEarth.h"
#include "ZoomiesTile.h"
#include "ZoomiesWorldLog.h"

using namespace ZoomiesPlace;

namespace
{
	constexpr int32 Zoom = 14;
	constexpr double Across = 1 << Zoom;
	// Metres above the ground, over which streets are left to the photographs.
	constexpr double TooHigh = 9000.0;
	// Tiles this many metres from the player are wanted, and those further than the second number are let go.
	constexpr double Reach = 1500.0, Leave = 4200.0;
	constexpr double SecondsPerFrame = .004;

	FVector2D ToTile(double Lon, double Lat)
	{
		return FVector2D((Lon + 180.0) / 360.0 * Across, (1.0 - FMath::Loge(FMath::Tan(UE_DOUBLE_PI / 4.0 + FMath::DegreesToRadians(FMath::Clamp(Lat, -85.0, 85.0)) / 2.0)) / UE_DOUBLE_PI) / 2.0 * Across);
	}

	double LatOf(double Row) { return FMath::RadiansToDegrees(FMath::Atan(FMath::Sinh(UE_DOUBLE_PI * (1.0 - 2.0 * Row / Across)))); }

	double TileMetres(double Lat) { return 40075016.7 / Across * FMath::Cos(FMath::DegreesToRadians(Lat)); }
}

/** What came back from the builder. Filled on its threads, emptied on the game's. */
struct FZoomiesPlacesInner
{
	struct FAnswer
	{
		FString Op, Error;
		FIntPoint Tile = FIntPoint::ZeroValue;
		TSharedPtr<FPlace> Place;
		// An aerial photograph, so many pixels wide.
		FShared Pixels;
		int32 Size = 0, Found = 0;
		bool bRetry = false;
	};

	TQueue<TSharedPtr<FAnswer>, EQueueMode::Mpsc> Answers;
	// Three forms for each kind of tree, once a thread has prepared them.
	using FForms = TArray<TArray<TSharedRef<PlaceMeshes::FMade>>>;
	TSharedPtr<FForms> Forms;
	// Last, so that its threads end before the rest goes.
	std::unique_ptr<FHost> Host;
};

UZoomiesPlaces* UZoomiesPlaces::Get(const UObject* WorldContext)
{
	const UWorld* const World = GEngine ? GEngine->GetWorldFromContextObject(WorldContext, EGetWorldErrorMode::ReturnNull) : nullptr;
	return World ? World->GetSubsystem<UZoomiesPlaces>() : nullptr;
}

bool UZoomiesPlaces::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* const World = Cast<UWorld>(Outer);
	return Super::ShouldCreateSubsystem(Outer) && World && World->IsGameWorld();
}

TStatId UZoomiesPlaces::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UZoomiesPlaces, STATGROUP_Tickables);
}

void UZoomiesPlaces::OnWorldBeginPlay(UWorld& World)
{
	Super::OnWorldBeginPlay(World);
#if PLATFORM_MAC || PLATFORM_IOS
	Inner = MakeShared<FZoomiesPlacesInner>();
	FZoomiesPlacesInner* const Raw = Inner.Get();
	Inner->Host = std::make_unique<FHost>(std::make_shared<FPlaceServices>(), "builder.js", [Raw](const std::string& Text, std::vector<FShared> Buffers)
	{
		const TSharedPtr<FZoomiesPlacesInner::FAnswer> Answer = MakeShared<FZoomiesPlacesInner::FAnswer>();
		TSharedPtr<FJsonObject> Json;
		if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(FString(UTF8_TO_TCHAR(Text.c_str()))), Json) || !Json) return;
		Json->TryGetStringField(TEXT("op"), Answer->Op);
		Json->TryGetStringField(TEXT("error"), Answer->Error);
		Json->TryGetNumberField(TEXT("x"), Answer->Tile.X);
		Json->TryGetNumberField(TEXT("y"), Answer->Tile.Y);
		Json->TryGetNumberField(TEXT("size"), Answer->Size);
		Json->TryGetNumberField(TEXT("found"), Answer->Found);
		Json->TryGetBoolField(TEXT("retry"), Answer->bRetry);
		if (!Buffers.empty() && Answer->Op == TEXT("photo")) Answer->Pixels = Buffers[0];
		else if (!Buffers.empty())
		{
			const TSharedRef<FPlace> Place = MakeShared<FPlace>();
			if (ReadPlace(Buffers[0], *Place)) Answer->Place = Place;
			else Answer->Error = TEXT("The answer is not a place file.");
		}
		Raw->Answers.Enqueue(Answer);
	});
	Inner->Host->Send("{\"op\":\"models\"}");
#else
	UE_LOG(LogZoomiesWorld, Warning, TEXT("Homes and streets need macOS or iOS, which bring a script engine."));
#endif
	if (UZoomiesEarth* const Earth = UZoomiesEarth::Get(this))
	{
		Moved = Earth->OnOriginMoved.AddWeakLambda(this, [this](const FTransform&) { for (const auto& One : Tiles) if (One.Value) One.Value->Place(); });
	}
}

void UZoomiesPlaces::Deinitialize()
{
	if (UZoomiesEarth* const Earth = GetWorld() ? GetWorld()->GetSubsystem<UZoomiesEarth>() : nullptr) Earth->OnOriginMoved.Remove(Moved);
	Inner.Reset();
	Super::Deinitialize();
}

TArray<FIntPoint> UZoomiesPlaces::GetReadyTiles() const
{
	return Ready.Array();
}

TArray<FVector2D> UZoomiesPlaces::CornersOf(const FIntPoint& Tile)
{
	const double West = Tile.X / Across * 360.0 - 180.0, East = (Tile.X + 1) / Across * 360.0 - 180.0, North = LatOf(Tile.Y), South = LatOf(Tile.Y + 1);
	return { FVector2D(West, North), FVector2D(East, North), FVector2D(East, South), FVector2D(West, South) };
}

/** Asks for the true roofs around a spot, once he is slow enough to see them. */
void UZoomiesPlaces::Measure(double Lon, double Lat, double Speed)
{
	const double Now = GetWorld()->GetTimeSeconds();
	const double Metres = 111195.0, East = (Lon - Measured.X) * Metres * FMath::Cos(FMath::DegreesToRadians(Lat)), North = (Lat - Measured.Y) * Metres;
	if (Now < NextMeasure || Speed > 60.0 || FMath::Sqrt(East * East + North * North) < 150.0) return;
	const FVector2D Spot = ToTile(Lon, Lat);
	if (!Ready.Contains(FIntPoint(FMath::FloorToInt32(Spot.X), FMath::FloorToInt32(Spot.Y)))) return;
	Measured = FVector2D(Lon, Lat);
	// Until the answer comes, or should none come at all.
	NextMeasure = Now + 90.0;
	const FTCHARToUTF8 Text(*FString::Printf(TEXT("{\"op\":\"measure\",\"lat\":%.7f,\"lon\":%.7f}"), Lat, Lon));
	Inner->Host->Send(Text.Get());
}

void UZoomiesPlaces::PrepareFor(double Lon, double Lat)
{
	Prepared = FVector2D(Lon, Lat);
	PreparedUntil = GetWorld()->GetTimeSeconds() + 180.0;
	NextLook = 0.0;
}

float UZoomiesPlaces::GetReadiness(double Lon, double Lat) const
{
	const FVector2D Spot = ToTile(Lon, Lat);
	return Ready.Contains(FIntPoint(FMath::FloorToInt32(Spot.X), FMath::FloorToInt32(Spot.Y))) ? 1.f : 0.f;
}

void UZoomiesPlaces::Want(const FIntPoint& Tile)
{
	const double Now = GetWorld()->GetTimeSeconds();
	const double* const Again = Asked.Find(Tile);
	if (Tiles.Contains(Tile) || (Again && *Again > Now)) return;
	Asked.Add(Tile, Now + 90.0);
	const FTCHARToUTF8 Text(*FString::Printf(TEXT("{\"op\":\"tile\",\"x\":%d,\"y\":%d}"), Tile.X, Tile.Y));
	Inner->Host->Send(Text.Get());
}

void UZoomiesPlaces::LookAround()
{
	const UZoomiesEarth* const Earth = UZoomiesEarth::Get(this);
	const APlayerController* const Player = GetWorld()->GetFirstPlayerController();
	if (!Earth || !Player) return;
	FVector Eye;
	FRotator Ignored;
	Player->GetPlayerViewPoint(Eye, Ignored);
	const FVector Speed = Player->GetPawn() ? Player->GetPawn()->GetVelocity() : FVector::ZeroVector;

	// Where he is now, and in three seconds. A diver first needs the place below him.
	TArray<TPair<double, FIntPoint>> Order;
	const auto Around = [&Order](double Lon, double Lat, double Late)
	{
		const FVector2D Spot = ToTile(Lon, Lat);
		const double Metres = TileMetres(Lat);
		const int32 Wide = FMath::CeilToInt32(Reach / Metres);
		for (int32 J = -Wide; J <= Wide; J++) for (int32 I = -Wide; I <= Wide; I++)
		{
			const FIntPoint Tile(FMath::FloorToInt32(Spot.X) + I, FMath::FloorToInt32(Spot.Y) + J);
			const double East = FMath::Max3(Tile.X - Spot.X, Spot.X - Tile.X - 1.0, 0.0), South = FMath::Max3(Tile.Y - Spot.Y, Spot.Y - Tile.Y - 1.0, 0.0);
			const double Away = FMath::Sqrt(East * East + South * South) * Metres;
			if (Tile.Y >= 0 && Tile.Y < Across && Away < Reach) Order.Emplace(Away + Late, Tile);
		}
	};
	const Zoomies::FGeo Here = Earth->WorldToGeo(Eye);
	FHitResult Ground;
	const bool bLow = Earth->FindGround(Eye, Ground, Player->GetPawn(), TooHigh);
	if (bLow)
	{
		const Zoomies::FGeo Soon = Earth->WorldToGeo(Eye + Speed * 3.0);
		Around(Here.Lon, Here.Lat, 0.0);
		Measure(Here.Lon, Here.Lat, Speed.Size() / 100.0);
		Around(Soon.Lon, Soon.Lat, 400.0);
	}
	if (PreparedUntil > GetWorld()->GetTimeSeconds()) Around(Prepared.X, Prepared.Y, 0.0);
	Order.Sort([](const TPair<double, FIntPoint>& A, const TPair<double, FIntPoint>& B) { return A.Key < B.Key; });
	for (const TPair<double, FIntPoint>& One : Order) Want(One.Value);

	for (auto It = Tiles.CreateIterator(); It; ++It)
	{
		const FIntPoint Tile = It->Key;
		if (Order.ContainsByPredicate([&Tile](const TPair<double, FIntPoint>& One) { return One.Value == Tile; })) continue;
		if (It->Value && FVector::Dist(It->Value->GetActorLocation(), Eye) < Leave * 100.0) continue;
		if (Ready.Remove(Tile)) OnTileGone.Broadcast(Tile);
		if (It->Value) It->Value->Destroy();
		It.RemoveCurrent();
		Asked.Remove(Tile);
	}

	for (const auto& One : Tiles)
	{
		if (!One.Value) continue;
		if (const int32 Finer = One.Value->WantsPhoto(Eye))
		{
			const FTCHARToUTF8 Text(*FString::Printf(TEXT("{\"op\":\"photo\",\"x\":%d,\"y\":%d,\"zoom\":%d}"), One.Key.X, One.Key.Y, Finer));
			Inner->Host->Send(Text.Get());
		}
		TArray<int32> Blocks;
		TArray<FString> Keys;
		One.Value->Look(Eye, Blocks, Keys);
		const auto Send = [this, &One](const TCHAR* Op, const TCHAR* Name, const FString& List)
		{
			const FTCHARToUTF8 Text(*FString::Printf(TEXT("{\"op\":\"%s\",\"x\":%d,\"y\":%d,\"%s\":[%s]}"), Op, One.Key.X, One.Key.Y, Name, *List));
			Inner->Host->Send(Text.Get());
		};
		if (!Blocks.IsEmpty()) Send(TEXT("middle"), TEXT("blocks"), FString::JoinBy(Blocks, TEXT(","), [](int32 Block) { return FString::FromInt(Block); }));
		// In handfuls, so that the nearest homes come first.
		for (int32 I = 0; I < Keys.Num(); I += 12)
		{
			const TArrayView<const FString> Some = MakeArrayView(Keys).Slice(I, FMath::Min(12, Keys.Num() - I));
			Send(TEXT("near"), TEXT("keys"), FString::JoinBy(Some, TEXT(","), [](const FString& Key) { return TEXT("\"") + Key + TEXT("\""); }));
		}
	}
}

/** One kind in each frame. */
void UZoomiesPlaces::BuildTrees()
{
	if (!Inner->Forms) return;
	const int32 Kind = TreeKinds.Num();
	if (!Inner->Forms->IsValidIndex(Kind))
	{
		Inner->Forms.Reset();
		return;
	}
	UStaticMesh* const Made = PlaceMeshes::FinishTree(this, (*Inner->Forms)[Kind], true);
	if (!Made) UE_LOG(LogZoomiesWorld, Warning, TEXT("Tree %d could not be built."), Kind);
	TreeKinds.Add(Made);
}

void UZoomiesPlaces::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if (!Inner || !Inner->Host) return;

	TSharedPtr<FZoomiesPlacesInner::FAnswer> Answer;
	while (Inner->Answers.Dequeue(Answer))
	{
		if (Answer->Op == TEXT("measure"))
		{
			if (!Answer->Error.IsEmpty()) UE_LOG(LogZoomiesWorld, Warning, TEXT("Laser scan: %s"), *Answer->Error);
			NextMeasure = GetWorld()->GetTimeSeconds() + (Answer->bRetry ? 30.0 : 2.0);
			if (Answer->bRetry) Measured = FVector2D(1000.0, 1000.0);
			continue;
		}
		TObjectPtr<AZoomiesTile>* const Known = Tiles.Find(Answer->Tile);
		if (Answer->Op == TEXT("models"))
		{
			if (!Answer->Place)
			{
				UE_LOG(LogZoomiesWorld, Warning, TEXT("No trees: %s"), *Answer->Error);
				continue;
			}
			Async(EAsyncExecution::ThreadPool, [Weak = TWeakObjectPtr<UZoomiesPlaces>(this), From = Answer->Place.ToSharedRef()]
			{
				const TSharedRef<FZoomiesPlacesInner::FForms> Forms = MakeShared<FZoomiesPlacesInner::FForms>();
				// The forms of a kind follow each other in the file, the fullest first.
				for (const FMeshView& Mesh : From->TreeModels)
				{
					const int32 Kind = static_cast<int32>(Mesh.Id & 0xffffffff);
					while (Forms->Num() <= Kind) Forms->AddDefaulted();
					(*Forms)[Kind].Add(PlaceMeshes::Prepare(Mesh));
				}
				AsyncTask(ENamedThreads::GameThread, [Weak, Forms] { if (UZoomiesPlaces* const Self = Weak.Get(); Self && Self->Inner) Self->Inner->Forms = Forms; });
			});
			continue;
		}
		if (Answer->Op == TEXT("trees"))
		{
			if (Known && *Known && Answer->Place) (*Known)->Plant(Answer->Place.ToSharedRef());
			else if (!Answer->Error.IsEmpty()) UE_LOG(LogZoomiesWorld, Warning, TEXT("Trees of tile %d/%d: %s"), Answer->Tile.X, Answer->Tile.Y, *Answer->Error);
			continue;
		}
		if (Answer->Op == TEXT("photo"))
		{
			if (Known && *Known) (*Known)->Wear(Answer->Pixels, Answer->Size);
			continue;
		}
		if (!Answer->Place)
		{
			UE_LOG(LogZoomiesWorld, Warning, TEXT("Tile %d/%d, %s: %s"), Answer->Tile.X, Answer->Tile.Y, *Answer->Op, *Answer->Error);
			if (Answer->Op == TEXT("tile")) Asked.Add(Answer->Tile, GetWorld()->GetTimeSeconds() + 10.0);
			else if (Known && *Known) (*Known)->AskAgain();
			continue;
		}
		if (Answer->Op != TEXT("tile"))
		{
			if (!Known || !*Known) continue;
			if (Answer->Op == TEXT("better")) (*Known)->Improve(Answer->Place.ToSharedRef());
			else (*Known)->Add(Answer->Place.ToSharedRef());
			continue;
		}
		if (Known) continue;
		FActorSpawnParameters How;
		How.ObjectFlags |= RF_Transient;
		if (AZoomiesTile* const Tile = GetWorld()->SpawnActor<AZoomiesTile>(How))
		{
			Tile->Open(Answer->Place.ToSharedRef());
			Tiles.Add(Answer->Tile, Tile);
			const FTCHARToUTF8 Trees(*FString::Printf(TEXT("{\"op\":\"trees\",\"x\":%d,\"y\":%d}"), Answer->Tile.X, Answer->Tile.Y));
			Inner->Host->Send(Trees.Get());
			NextLook = 0.0;
		}
	}

	const double Now = GetWorld()->GetTimeSeconds();
	if (Now >= NextLook)
	{
		NextLook = Now + .25;
		LookAround();
	}
	BuildTrees();
	const double Until = FPlatformTime::Seconds() + SecondsPerFrame;
	for (const auto& One : Tiles) if (One.Value) One.Value->Work(Until, TreeKinds);
	TArray<FIntPoint> New;
	for (const auto& One : Tiles) if (One.Value && !Ready.Contains(One.Key) && One.Value->Stands()) New.Add(One.Key);
	for (const FIntPoint& Tile : New)
	{
		Ready.Add(Tile);
		OnTileReady.Broadcast(Tile, CornersOf(Tile));
	}
}
