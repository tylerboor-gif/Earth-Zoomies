#include "ZoomiesPlaces.h"

#include "Core/PlaceFile.h"
#include "Core/PlaceRemote.h"
#include "Dom/JsonObject.h"
#include "Engine/Engine.h"
#include "Misc/CommandLine.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "Async/Async.h"
#include "Engine/StaticMesh.h"
#include "HAL/IConsoleManager.h"
#include "HomeThreads.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "PlaceMeshes.h"
#include "PlaceServices.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "StaticMeshResources.h"
#include "ZoomiesEarth.h"
#include "ZoomiesSkyline.h"
#include "ZoomiesStage.h"
#include "ZoomiesTile.h"
#include "ZoomiesWork.h"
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
	// The same for tall buildings on the horizon.
	constexpr double FarReach = 9000.0, FarLeave = 13000.0;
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
		/** Where grass grows, one bit a dot. */
		FShared Lawn;
		int32 Size = 0, Found = 0;
		/** Milliseconds the builder took for a tile: map data, shapes, file. */
		double Loading = 0.0, Composing = 0.0, Packing = 0.0;
		bool bRetry = false;
	};

	TQueue<TSharedPtr<FAnswer>, EQueueMode::Mpsc> Answers;
	/** One kind of tree, prop or car, prepared by a thread. */
	struct FKind
	{
		TSharedPtr<PlaceMeshes::FMade> Made;
		PlaceMeshes::FShape Shape;
		TArray<UStaticMesh*> FZoomiesKinds::* List = nullptr;
	};
	struct FPrepared
	{
		TArray<FKind> Kinds;
		TArray<float> PropReach;
	};
	TSharedPtr<FPrepared> Prepared;
	FZoomiesKinds Building, Built;
	/** The program stopped by itself. */
	std::atomic<bool> bLost = false;
	// Last, so that its threads end before the rest goes.
	std::unique_ptr<IBuilder> Host;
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

/** Starts the program that puts places together, or does the same inside the game. */
void UZoomiesPlaces::StartBuilder(bool bApart)
{
#if PLATFORM_MAC || PLATFORM_IOS
	FZoomiesPlacesInner* const Raw = Inner.Get();
	const std::shared_ptr<FPlaceServices> Services = std::make_shared<FPlaceServices>();
	const ZoomiesPlace::FAnswer Take = [Raw](const std::string& Text, std::vector<FShared> Buffers)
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
		Json->TryGetNumberField(TEXT("loading"), Answer->Loading);
		Json->TryGetNumberField(TEXT("composing"), Answer->Composing);
		Json->TryGetNumberField(TEXT("packing"), Answer->Packing);
		Json->TryGetBoolField(TEXT("retry"), Answer->bRetry);
		if (!Buffers.empty() && Answer->Op == TEXT("photo"))
		{
			// In the order in which the answer names them.
			Answer->Pixels = Buffers[0];
			if (Buffers.size() > 1) Answer->Lawn = Buffers[1];
		}
		else if (!Buffers.empty())
		{
			const TSharedRef<FPlace> Place = MakeShared<FPlace>();
			if (ReadPlace(Buffers[0], *Place)) Answer->Place = Place;
			else Answer->Error = TEXT("The answer is not a place file.");
		}
		Raw->Answers.Enqueue(Answer);
	};
	Inner->Host.reset();
	ToldHere = FVector2D::ZeroVector;
	Inner->bLost = false;
#if PLATFORM_MAC
	if (bApart)
	{
		const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("ZoomiesWorld"));
		const FString Folder = Plugin ? FPaths::ConvertRelativePathToFull(Plugin->GetBaseDir()) : FString();
		const FTCHARToUTF8 Program(*FPaths::Combine(Folder, TEXT("Binaries/Mac/ZoomiesPlaceWorker"))), Scripts(*FPaths::Combine(Folder, TEXT("Content/Place")));
		Inner->Host = FRemote::Start(Program.Get(), Scripts.Get(), Services, "builder.js", Take, [Raw] { Raw->bLost = true; });
		if (Inner->Host) UE_LOG(LogZoomiesWorld, Log, TEXT("Place builder: in a program of its own."));
	}
#endif
	if (!Inner->Host)
	{
		UE_LOG(LogZoomiesWorld, Log, TEXT("Place builder: inside the game, without the program of its own."));
		Inner->Host = std::make_unique<FHost>(Services, "builder.js", Take);
	}
	SendClaims();
	if (!Models.Num() && !Inner->Prepared) Inner->Host->Send("{\"op\":\"models\"}");
#endif
}

void UZoomiesPlaces::OnWorldBeginPlay(UWorld& World)
{
	Super::OnWorldBeginPlay(World);
#if PLATFORM_MAC || PLATFORM_IOS
	// A way to open the game at all, should something in here ever bring it down.
	if (FParse::Param(FCommandLine::Get(), TEXT("NoHomes")))
	{
		UE_LOG(LogZoomiesWorld, Warning, TEXT("Homes and streets are switched off with -NoHomes."));
		return;
	}
	Inner = MakeShared<FZoomiesPlacesInner>();
	StartBuilder(!FParse::Param(FCommandLine::Get(), TEXT("NoPlaceWorker")));
	if (UZoomiesStage* const Stage = UZoomiesStage::Get(this))
	{
		Claimed = Stage->OnClaims.AddUObject(this, &UZoomiesPlaces::OnClaims);
		// Once he has landed, only where he is counts. Or else the place would hold the builder while he flies on, and 20 km away from it nothing would be asked for.
		Landed = Stage->OnStage.AddWeakLambda(this, [this](EZoomiesStage, EZoomiesStage New) { if (New == EZoomiesStage::Free) PreparedUntil = 0.0; });
	}
#else
	UE_LOG(LogZoomiesWorld, Warning, TEXT("Homes and streets need macOS or iOS, which bring a script engine."));
#endif
	if (UZoomiesEarth* const Earth = UZoomiesEarth::Get(this))
	{
		Moved = Earth->OnOriginMoved.AddWeakLambda(this, [this](const FTransform&) 
		{
			for (const auto& One : Tiles) if (One.Value) One.Value->Place();
			for (const auto& One : Skyline) if (One.Value) One.Value->Place();
		});
	}
}

void UZoomiesPlaces::Deinitialize()
{
	if (UZoomiesEarth* const Earth = GetWorld() ? GetWorld()->GetSubsystem<UZoomiesEarth>() : nullptr) Earth->OnOriginMoved.Remove(Moved);
	if (UZoomiesStage* const Stage = UZoomiesStage::Get(this))
	{
		Stage->OnClaims.Remove(Claimed);
		Stage->OnStage.Remove(Landed);
	}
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

void UZoomiesPlaces::Flatten(const FVector& Where, float Radius)
{
	for (const auto& One : Tiles) if (One.Value) One.Value->Flatten(Where, Radius);
}

bool UZoomiesPlaces::IsGrass(const FVector& Where) const
{
	for (const auto& One : Tiles) if (One.Value && One.Value->IsGrass(Where)) return true;
	return false;
}

float UZoomiesPlaces::GetReadiness(double Lon, double Lat) const
{
	const FVector2D Spot = ToTile(Lon, Lat);
	const FIntPoint Tile(FMath::FloorToInt32(Spot.X), FMath::FloorToInt32(Spot.Y));
	if (Ready.Contains(Tile)) return 1.f;
	const TObjectPtr<AZoomiesTile>* const Known = Tiles.Find(Tile);
	return Known && *Known ? FMath::Lerp(.5f, .95f, (*Known)->HowFar()) : 0.f;
}

/** Tells the builder which land others build by themselves. */
void UZoomiesPlaces::SendClaims()
{
	const UZoomiesStage* const Stage = UZoomiesStage::Get(this);
	if (!Stage || !Inner || !Inner->Host || (Stage->GetClaims().IsEmpty() && !bToldClaims)) return;
	bToldClaims = true;
	const FString List = FString::JoinBy(Stage->GetClaims(), TEXT(","), [](const FZoomiesClaim& One)
	{
		return FString::Printf(TEXT("{\"ground\":%s,\"corners\":[%s],\"edge\":[%s]}"), One.bGround ? TEXT("true") : TEXT("false"),
			*FString::JoinBy(One.Corners, TEXT(","), [](const FVector2D& Corner) { return FString::Printf(TEXT("[%.8f,%.8f]"), Corner.X, Corner.Y); }),
			*FString::JoinBy(One.Edge, TEXT(","), [](const FVector& Spot) { return FString::Printf(TEXT("[%.8f,%.8f,%.3f]"), Spot.X, Spot.Y, Spot.Z); }));
	});
	const FTCHARToUTF8 Text(*FString::Printf(TEXT("{\"op\":\"claims\",\"list\":[%s]}"), *List));
	Inner->Host->Send(Text.Get());
}

void UZoomiesPlaces::OnClaims()
{
	SendClaims();
	// Claims should come before any place. What stands already is made again without the claimed land.
	LetGoOfAll();
}

void UZoomiesPlaces::SetWanted(bool bNow)
{
	if (bWanted == bNow) return;
	bWanted = bNow;
	NextLook = 0.0;
	if (!bNow) LetGoOfAll();
}

void UZoomiesPlaces::LetGoOfAll()
{
	for (const auto& One : Tiles)
	{
		if (Ready.Remove(One.Key)) OnTileGone.Broadcast(One.Key);
		if (!One.Value) continue;
		One.Value->GiveUp();
		Leaving.Add(One.Value);
	}
	for (const auto& One : Skyline) if (One.Value) One.Value->Destroy();
	Skyline.Reset();
	FarAsked = FIntPoint(-1, -1);
	FarRound++;
	Tiles.Reset();
	Ready.Reset();
	Asked.Reset();
	Treeless.Reset();
	Coming.Reset();
}

void UZoomiesPlaces::Want(const FIntPoint& Tile)
{
	const double Now = GetWorld()->GetTimeSeconds();
	const double* const Again = Asked.Find(Tile);
	if (Tiles.Contains(Tile) || (Again && *Again > Now)) return;
	Asked.Add(Tile, Now + 90.0);
	Began.Add(Tile, FPlatformTime::Seconds());
	Coming.Add(Tile);
	const FTCHARToUTF8 Text(*FString::Printf(TEXT("{\"op\":\"tile\",\"x\":%d,\"y\":%d}"), Tile.X, Tile.Y));
	Inner->Host->Send(Text.Get());
}

/** Asks for the photograph of a tile, or for a sharper one, if it needs one. */
void UZoomiesPlaces::AskPhoto(const FIntPoint& Tile, AZoomiesTile& Of)
{
	FVector Eye = Of.GetActorLocation();
	FRotator Ignored;
	if (const APlayerController* const Player = GetWorld()->GetFirstPlayerController()) Player->GetPlayerViewPoint(Eye, Ignored);
	const int32 Finer = Of.WantsPhoto(Eye);
	if (!Finer) return;
	const FTCHARToUTF8 Text(*FString::Printf(TEXT("{\"op\":\"photo\",\"x\":%d,\"y\":%d,\"zoom\":%d}"), Tile.X, Tile.Y, Finer));
	Inner->Host->Send(Text.Get());
}

void UZoomiesPlaces::AskTrees(const FIntPoint& Tile)
{
	const FTCHARToUTF8 Text(*FString::Printf(TEXT("{\"op\":\"trees\",\"x\":%d,\"y\":%d}"), Tile.X, Tile.Y));
	Inner->Host->Send(Text.Get());
}

void UZoomiesPlaces::LookFar(double Lon, double Lat, bool bMayAsk)
{
	const double Now = GetWorld()->GetTimeSeconds(), Metres = TileMetres(Lat);
	const FVector2D Spot = ToTile(Lon, Lat);
	const auto AwayOf = [&Spot, Metres](const FIntPoint& Tile) { return FVector2D::Distance(FVector2D(Tile.X + .5, Tile.Y + .5), Spot) * Metres; };
	for (auto It = Skyline.CreateIterator(); It; ++It)
	{
		if (AwayOf(It->Key) > FarLeave)
		{
			if (It->Value) It->Value->Destroy();
			It.RemoveCurrent();
			continue;
		}
		if (!It->Value) continue;
		It->Value->SetActorHiddenInGame(Ready.Contains(It->Key));
	}
	if (!bMayAsk || Now < FarAgain || (FarAsked.X >= 0 && Now < FarUntil)) return;
	const int32 Wide = FMath::Min(FMath::CeilToInt32(FarReach / Metres), 12);
	FIntPoint Best(-1, -1);
	double Least = FarReach;
	for (int32 J = -Wide; J <= Wide; J++) for (int32 I = -Wide; I <= Wide; I++)
	{
		const FIntPoint Tile(FMath::FloorToInt32(Spot.X) + I, FMath::FloorToInt32(Spot.Y) + J);
		const double Away = AwayOf(Tile);
		if (Away >= Least || Tile.X < 0 || Tile.X >= Across || Tile.Y < 0 || Tile.Y >= Across || Skyline.Contains(Tile) || Ready.Contains(Tile)) continue;
		Best = Tile;
		Least = Away;
	}
	FarAsked = Best;
	if (Best.X < 0) return;
	FarUntil = Now + 60.0;
	const FTCHARToUTF8 Text(*FString::Printf(TEXT("{\"op\":\"skyline\",\"x\":%d,\"y\":%d}"), Best.X, Best.Y));
	Inner->Host->Send(Text.Get());
}

void UZoomiesPlaces::LookAround()
{
	const UZoomiesEarth* const Earth = UZoomiesEarth::Get(this);
	const APlayerController* const Player = GetWorld()->GetFirstPlayerController();
	if (!Earth || !Player || !bWanted) return;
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
	const bool bPrepared = PreparedUntil > GetWorld()->GetTimeSeconds();
	// On the way to another place nothing more is fetched for the old one.
	const double Metres = 111195.0, Along = (Here.Lon - Prepared.X) * Metres * FMath::Cos(FMath::DegreesToRadians(Here.Lat)), Up = (Here.Lat - Prepared.Y) * Metres;
	const bool bLeaving = bPrepared && FMath::Sqrt(Along * Along + Up * Up) > 20000.0;
	const bool bNear = !bLeaving && Earth->FindGround(Eye, Ground, Player->GetPawn(), TooHigh);
	if (bNear)
	{
		Around(Here.Lon, Here.Lat, 0.0);
		Measure(Here.Lon, Here.Lat, Speed.Size() / 100.0);
		// On a trip across the continent three seconds are hundreds of kilometres, and asking there would drop the work for the place he goes to.
		if (Speed.Size() * 3.0 < 500000.0)
		{
			const Zoomies::FGeo Soon = Earth->WorldToGeo(Eye + Speed * 3.0);
			Around(Soon.Lon, Soon.Lat, 400.0);
		}
	}
	if (bPrepared) Around(Prepared.X, Prepared.Y, 0.0);
	Order.Sort([](const TPair<double, FIntPoint>& A, const TPair<double, FIntPoint>& B) { return A.Key < B.Key; });
	// The builder keeps every detail of the tiles nearest to him only.
	if (bNear || bPrepared)
	{
		const FVector2D Spot = bPrepared ? ToTile(Prepared.X, Prepared.Y) : ToTile(Here.Lon, Here.Lat);
		if (FVector2D::Distance(Spot, ToldHere) > 0.2)
		{
			ToldHere = Spot;
			const FTCHARToUTF8 Text(*FString::Printf(TEXT("{\"op\":\"here\",\"x\":%.2f,\"y\":%.2f}"), Spot.X, Spot.Y));
			Inner->Host->Send(Text.Get());
		}
	}
	// The tile below him has the line and the builder for itself. Its neighbours come after it, two at work and two on their way.
	for (auto It = Coming.CreateIterator(); It; ++It) if (Asked.FindRef(*It) < GetWorld()->GetTimeSeconds()) It.RemoveCurrent();
	for (const TPair<double, FIntPoint>& One : Order)
	{
		const bool bAlone = One.Value == Order[0].Value;
		if (!bAlone && (Coming.Contains(Order[0].Value) || Coming.Num() >= 4)) break;
		Want(One.Value);
	}
	// The tile below him comes first. Then every other gets its tall buildings, also those that are being made, or a city would lie flat until they stand.
	if (!bLeaving) LookFar(Here.Lon, Here.Lat, bNear && (Order.IsEmpty() || !Coming.Contains(Order[0].Value)));

	for (auto It = Tiles.CreateIterator(); It; ++It)
	{
		const FIntPoint Tile = It->Key;
		if (Order.ContainsByPredicate([&Tile](const TPair<double, FIntPoint>& One) { return One.Value == Tile; })) continue;
		if (It->Value && FVector::Dist(It->Value->GetActorLocation(), Eye) < Leave * 100.0) continue;
		if (Ready.Remove(Tile))
		{
			bSidesChanged = true;
			OnTileGone.Broadcast(Tile);
		}
		if (It->Value)
		{
			It->Value->GiveUp();
			Leaving.Add(It->Value);
		}
		It.RemoveCurrent();
		Asked.Remove(Tile);
		Treeless.Remove(Tile);
	}

	for (const auto& One : Tiles)
	{
		if (!One.Value) continue;
		AskPhoto(One.Key, *One.Value);
		if (const double* const When = Treeless.Find(One.Key); When && *When < GetWorld()->GetTimeSeconds())
		{
			Treeless.Remove(One.Key);
			AskTrees(One.Key);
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

void UZoomiesPlaces::TuneFarTrees()
{
	static const IConsoleVariable* const Lumen = IConsoleManager::Get().FindConsoleVariable(TEXT("r.Lumen.DiffuseIndirect.Allow"));
	const float Now = Lumen && Lumen->GetInt() != 0 ? 1.f : 0.f;
	if (!FarTrees || Now == Bounce) return;
	Bounce = Now;
	FarTrees->SetScalarParameterValue(TEXT("Bounce"), Bounce);
}

/** One kind in each frame. */
void UZoomiesPlaces::BuildKinds()
{
	if (!Inner->Prepared) return;
	const FZoomiesWork Doing(TEXT("homes: models"));
	const int32 Next = Models.Num();
	const FZoomiesPlacesInner::FKind& Kind = Inner->Prepared->Kinds[Next];
	UStaticMesh* const Made = Kind.Made ? PlaceMeshes::Finish(this, *Kind.Made, Kind.Shape) : nullptr;
	if (!Made) UE_LOG(LogZoomiesWorld, Warning, TEXT("Tree, prop or car %d could not be built."), Next);
	if (Made) for (FStaticMaterial& One : Made->GetStaticMaterials())
	{
		if (One.MaterialSlotName != TEXT("TreeFar") || !One.MaterialInterface) continue;
		if (!FarTrees) FarTrees = UMaterialInstanceDynamic::Create(One.MaterialInterface, this);
		if (FarTrees) One.MaterialInterface = FarTrees;
	}
	Models.Add(Made);
	(Inner->Building.*Kind.List).Add(Made);
	const bool bLast = Next + 1 == Inner->Prepared->Kinds.Num();
	// Each list goes out as a whole.
	if (bLast || Inner->Prepared->Kinds[Next + 1].List != Kind.List) Inner->Built.*Kind.List = Inner->Building.*Kind.List;
	if (!bLast) return;
	Inner->Built.PropReach = Inner->Prepared->PropReach;
	UE_LOG(LogZoomiesWorld, Log, TEXT("All %d kinds of trees, props and cars are built."), Models.Num());
	Inner->Prepared.Reset();
}

namespace
{
	/** Any thread. All kinds of a list of models, whose forms follow each other in the file, the finest first. */
	void Collect(const std::vector<FMeshView>& Meshes, TArray<UStaticMesh*> FZoomiesKinds::* List, TArray<FZoomiesPlacesInner::FKind>& Out)
	{
		const int32 First = Out.Num();
		TArray<TArray<const FMeshView*>> Forms;
		for (const FMeshView& Mesh : Meshes)
		{
			const int32 Kind = First + static_cast<int32>(Mesh.Id & 0xffffffff);
			while (Out.Num() <= Kind) Out.AddDefaulted_GetRef().List = List;
			while (Forms.Num() <= Kind) Forms.AddDefaulted();
			Forms[Kind].Add(&Mesh);
		}
		for (int32 Kind = First; Kind < Forms.Num(); Kind++) if (!Forms[Kind].IsEmpty()) Out[Kind].Made = PlaceMeshes::Prepare(Forms[Kind], false);
	}

	/** How far its corners reach, in metres: half the diagonal of the box around it, and its top. */
	FVector2f SpanOf(const FMeshView& Mesh)
	{
		FBox3f Box(ForceInit);
		for (uint32 I = 0; I < Mesh.Corners; I++) Box += FVector3f(Mesh.Position[I * 3], Mesh.Position[I * 3 + 1], Mesh.Position[I * 3 + 2]);
		return FVector2f(Box.GetExtent().Size(), Box.Max.Z);
	}

	TSharedRef<FZoomiesPlacesInner::FPrepared> PrepareKinds(const FPlace& From)
	{
		const TSharedRef<FZoomiesPlacesInner::FPrepared> Out = MakeShared<FZoomiesPlacesInner::FPrepared>();
		Collect(From.TreeModels, &FZoomiesKinds::Trees, Out->Kinds);
		for (FZoomiesPlacesInner::FKind& Tree : Out->Kinds)
		{
			// About 30, 55 and 100 m from a tree of usual height. Light kinds have no form in between.
			if (Tree.Made && Tree.Made->Drawn && Tree.Made->Drawn->LODResources.Num() == 4) Tree.Shape.Sizes = { 1.f, .38f, .2f, .11f };
			else Tree.Shape.Sizes = { 1.f, .38f, .11f };
			FKSphylElem Trunk(2.f, 52.f);
			Trunk.Center = FVector(0.0, 0.0, 27.0);
			Tree.Shape.Posts.Add(Trunk);
		}
		Collect(From.GrassModels, &FZoomiesKinds::Grass, Out->Kinds);
		const int32 Props = Out->Kinds.Num();
		Collect(From.PropModels, &FZoomiesKinds::Props, Out->Kinds);
		const int32 Cars = Out->Kinds.Num();
		for (const FMeshView& Mesh : From.PropModels)
		{
			// The second half of an id says which form it is.
			const int32 Kind = static_cast<int32>(Mesh.Id & 0xffffffff);
			if (Mesh.Id >> 32 || size_t(Kind) * 2 + 1 >= From.PropReach.Count) continue;
			const FVector2f Span = SpanOf(Mesh);
			PlaceMeshes::FShape& Shape = Out->Kinds[Props + Kind].Shape;
			Shape.Sizes = { 1.f, PlaceMeshes::SizeAt(Span.X, From.PropReach.Data[Kind * 2]) };
			Out->PropReach.SetNumZeroed(FMath::Max(Out->PropReach.Num(), Kind + 1));
			Out->PropReach[Kind] = From.PropReach.Data[Kind * 2 + 1];
			// The two power poles. He sweeps mailboxes and bins aside without feeling them.
			if (Kind > 1) continue;
			FKSphylElem Post(14.f, Span.Y * 100.f - 28.f);
			Post.Center = FVector(0.0, 0.0, Span.Y * 50.0);
			Shape.Posts.Add(Post);
		}
		Collect(From.CarModels, &FZoomiesKinds::Cars, Out->Kinds);
		for (const FMeshView& Mesh : From.CarModels)
		{
			if (Mesh.Id >> 32) continue;
			const int32 Kind = static_cast<int32>(Mesh.Id & 0xffffffff);
			const float Radius = SpanOf(Mesh).X;
			PlaceMeshes::FShape& Shape = Out->Kinds[Cars + Kind].Shape;
			Shape.Car = Kind;
			Shape.Sizes = { 1.f, PlaceMeshes::SizeAt(Radius, 12.f), PlaceMeshes::SizeAt(Radius, 40.f), PlaceMeshes::SizeAt(Radius, 125.f) };
			for (size_t I = 0; I + 5 <= From.CarBoxes.Count; I += 5)
			{
				const float* const Box = From.CarBoxes.Data + I;
				if (static_cast<int32>(Box[0]) != Kind) continue;
				FKBoxElem Solid((Box[2] - Box[1]) * 100.f, Box[3] * 200.f, Box[4] * 100.f);
				Solid.Center = FVector((Box[1] + Box[2]) * 50.0, 0.0, Box[4] * 50.0);
				Shape.Boxes.Add(Solid);
			}
		}
		return Out;
	}
}

void UZoomiesPlaces::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if (!Inner || !Inner->Host) return;

	if (Inner->bLost)
	{
		UE_LOG(LogZoomiesWorld, Warning, TEXT("The program that puts places together has stopped, so the game does it from here on."));
		StartBuilder(false);
		Coming.Reset();
		for (auto It = Asked.CreateIterator(); It; ++It) if (!Tiles.Contains(It->Key)) It.RemoveCurrent();
	}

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
		if (Answer->Op == TEXT("skyline"))
		{
			if (Answer->Tile != FarAsked) continue;
			FarAsked = FIntPoint(-1, -1);
			if (!Answer->Place)
			{
				UE_LOG(LogZoomiesWorld, Log, TEXT("Tall buildings of tile %d/%d: %s"), Answer->Tile.X, Answer->Tile.Y, *Answer->Error);
				FarAgain = GetWorld()->GetTimeSeconds() + 20.0;
				continue;
			}
			Skyline.Add(Answer->Tile, nullptr);
			if (Answer->Place->Far.empty()) continue;
			HomeThreads::Do(EQueuedWorkPriority::Normal, [Weak = TWeakObjectPtr<UZoomiesPlaces>(this), From = Answer->Place.ToSharedRef(), Tile = Answer->Tile, Round = FarRound]
			{
				const TSharedRef<PlaceMeshes::FMade> Made = PlaceMeshes::Prepare({ &From->Far[0] }, false);
				AsyncTask(ENamedThreads::GameThread, [Weak, From, Made, Tile, Round]
				{
					UZoomiesPlaces* const Self = Weak.Get();
					TObjectPtr<AZoomiesSkyline>* const Known = Self && Self->FarRound == Round ? Self->Skyline.Find(Tile) : nullptr;
					if (!Known || *Known) return;
					const FZoomiesWork Doing(TEXT("homes: skyline"));
					FActorSpawnParameters How;
					How.ObjectFlags |= RF_Transient;
					*Known = Self->GetWorld()->SpawnActor<AZoomiesSkyline>(How);
					if (*Known) (*Known)->Open(*From, *Made);
				});
			});
			continue;
		}
		if (Answer->Op == TEXT("tile"))
		{
			Coming.Remove(Answer->Tile);
			NextLook = 0.0;
		}
		TObjectPtr<AZoomiesTile>* const Known = Tiles.Find(Answer->Tile);
		if (Answer->Op == TEXT("models"))
		{
			if (!Answer->Place)
			{
				UE_LOG(LogZoomiesWorld, Warning, TEXT("No trees, cars or mailboxes: %s"), *Answer->Error);
				continue;
			}
			HomeThreads::Do(EQueuedWorkPriority::Normal, [Weak = TWeakObjectPtr<UZoomiesPlaces>(this), From = Answer->Place.ToSharedRef()]
			{
				const TSharedRef<FZoomiesPlacesInner::FPrepared> Made = PrepareKinds(*From);
				if (Made->Kinds.IsEmpty()) return;
				AsyncTask(ENamedThreads::GameThread, [Weak, Made] { if (UZoomiesPlaces* const Self = Weak.Get(); Self && Self->Inner) Self->Inner->Prepared = Made; });
			});
			continue;
		}
		if (Answer->Op == TEXT("trees"))
		{
			if (Known && *Known && Answer->Place) (*Known)->Plant(Answer->Place.ToSharedRef());
			else if (!Answer->Error.IsEmpty())
			{
				UE_LOG(LogZoomiesWorld, Warning, TEXT("Trees of tile %d/%d: %s"), Answer->Tile.X, Answer->Tile.Y, *Answer->Error);
				if (Known && *Known) Treeless.Add(Answer->Tile, GetWorld()->GetTimeSeconds() + 3.0);
			}
			continue;
		}
		if (Answer->Op == TEXT("photo"))
		{
			if (!Answer->Error.IsEmpty()) UE_LOG(LogZoomiesWorld, Warning, TEXT("Photograph of tile %d/%d: %s"), Answer->Tile.X, Answer->Tile.Y, *Answer->Error);
			if (Known && *Known)
			{
				if (!Answer->Error.IsEmpty()) (*Known)->MissPhoto();
				(*Known)->Wear(Answer->Pixels, Answer->Size);
				if (Answer->Lawn) (*Known)->Sow(Answer->Lawn);
			}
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
		// One that nobody waits for any more, since he went elsewhere, would only take up memory.
		if (Known || !bWanted) continue;
		FActorSpawnParameters How;
		How.ObjectFlags |= RF_Transient;
		if (AZoomiesTile* const Tile = GetWorld()->SpawnActor<AZoomiesTile>(How))
		{
			UE_LOG(LogZoomiesWorld, Log, TEXT("A tile came with %d buildings, %.1f s after it was asked for: map data %.1f, shapes %.1f, file %.1f."), static_cast<int32>(Answer->Place->BuildingCount),
				FPlatformTime::Seconds() - Began.FindRef(Answer->Tile), Answer->Loading / 1000.0, Answer->Composing / 1000.0, Answer->Packing / 1000.0);
			Tile->Open(Answer->Place.ToSharedRef());
			Tiles.Add(Answer->Tile, Tile);
			// The photograph before the trees, which take longer: the tile does not show without it.
			AskPhoto(Answer->Tile, *Tile);
			AskTrees(Answer->Tile);
			NextLook = 0.0;
		}
	}

	const double Now = GetWorld()->GetTimeSeconds();
	if (Now >= NextLook)
	{
		NextLook = Now + .25;
		LookAround();
	}
	BuildKinds();
	TuneFarTrees();
	// On the way to a place nobody steers yet, so more of each frame goes into building it. In slow frames a fixed share would take forever.
	const FVector2D Goal = ToTile(Prepared.X, Prepared.Y);
	const bool bAwaited = PreparedUntil > Now && !Ready.Contains(FIntPoint(FMath::FloorToInt32(Goal.X), FMath::FloorToInt32(Goal.Y)));
	const double Until = FPlatformTime::Seconds() + (bAwaited ? FMath::Clamp(Seconds * .3, .010, .150) : SecondsPerFrame);
	FVector Eye = FVector::ZeroVector;
	FRotator Ignored;
	if (const APlayerController* const Player = GetWorld()->GetFirstPlayerController()) Player->GetPlayerViewPoint(Eye, Ignored);
	for (const auto& One : Tiles) if (One.Value) 
	{
		One.Value->Grow(Eye, Inner->Built);
		One.Value->Work(Until, Inner->Built);
	}
	if (!Leaving.IsEmpty() && (!Leaving[0] || Leaving[0]->Leave(FPlatformTime::Seconds() + .001)))
	{
		if (Leaving[0]) Leaving[0]->Destroy();
		Leaving.RemoveAt(0);
	}
	TArray<FIntPoint> New;
	for (const auto& One : Tiles) if (One.Value && !Ready.Contains(One.Key) && One.Value->Stands(Eye)) New.Add(One.Key);
	for (const FIntPoint& Tile : New)
	{
		Ready.Add(Tile);
		bSidesChanged = true;
		Tiles[Tile]->SetActorHiddenInGame(false);
		if (const TObjectPtr<AZoomiesSkyline>* const Far = Skyline.Find(Tile); Far && *Far) (*Far)->SetActorHiddenInGame(true);
		UE_LOG(LogZoomiesWorld, Log, TEXT("A tile stands, %d in all, %.1f s after it was asked for; its file came, %s."), Ready.Num(), FPlatformTime::Seconds() - Began.FindRef(Tile), *Tiles[Tile]->Times());
		Began.Remove(Tile);
		OnTileReady.Broadcast(Tile, CornersOf(Tile));
	}
	if (bSidesChanged)
	{
		bSidesChanged = false;
		for (const auto& One : Tiles)
		{
			if (!One.Value) continue;
			TStaticArray<bool, 4> Open(InPlace, false);
			const FIntPoint Sides[] = { FIntPoint(-1, 0), FIntPoint(1, 0), FIntPoint(0, -1), FIntPoint(0, 1) };
			for (int32 I = 0; I < 4; I++) Open[I] = !Ready.Contains(One.Key + Sides[I]);
			One.Value->SetOpen(Open);
		}
	}
}
