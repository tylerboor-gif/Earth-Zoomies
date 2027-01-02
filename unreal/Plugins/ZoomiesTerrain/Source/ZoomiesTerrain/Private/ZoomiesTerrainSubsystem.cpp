#include "ZoomiesTerrainSubsystem.h"

#include <cstdio>
#include <string>

#include "Async/Async.h"
#include "GroundThreads.h"
#include "../Core/BareGround.h"
#include "../Core/LoopbackServer.h"
#include "../Core/Photos.h"
#include "../Core/TerrainService.h"
#include "../Core/Water.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GroundPictures.h"
#include "HAL/CriticalSection.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/ScopeLock.h"
#include "Misc/FileHelper.h"
#include "Misc/Guid.h"
#include "Misc/Paths.h"
#include "StreetMap.h"
#include "ZoomiesEarth.h"
#include "ZoomiesGeo.h"
#include "ZoomiesTerrainLog.h"

namespace
{
	/**
	 * Metres that the drawn ground lies too low. The homes bring their own ground. Along its outer edge Cesium hides
	 * this one but leaves it solid, so it should be below theirs, or he would walk on air.
	 */
	constexpr double Sunk = 1.0;

	/** For the homes, who ask from threads of their own and may outlive the world. */
	FCriticalSection HeightsLock;
	std::shared_ptr<ZoomiesTerrain::FBareGround> SharedHeights;

	TArray<uint8> ReadData(const TCHAR* PluginName, const TCHAR* Name)
	{
		TArray<uint8> Bytes;
		const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(PluginName);
		if (Plugin) FFileHelper::LoadFileToArray(Bytes, *FPaths::Combine(Plugin->GetContentDir(), TEXT("Data"), Name));
		return Bytes;
	}
}

UZoomiesTerrain* UZoomiesTerrain::Get(const UObject* WorldContext)
{
	const UWorld* World = GEngine ? GEngine->GetWorldFromContextObject(WorldContext, EGetWorldErrorMode::ReturnNull) : nullptr;
	return World ? World->GetSubsystem<UZoomiesTerrain>() : nullptr;
}

bool UZoomiesTerrain::DoesSupportWorldType(const EWorldType::Type Type) const
{
	return (Type == EWorldType::Game || Type == EWorldType::PIE) && !FParse::Param(FCommandLine::Get(), TEXT("NoTerrain"));
}

void UZoomiesTerrain::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	Collection.InitializeDependency<UZoomiesEarth>();

	ZoomiesTerrain::FSeas Seas;
	const TArray<uint8> Map = ReadData(TEXT("ZoomiesTerrain"), TEXT("seas.bin"));
	if (!Seas.Load(Map.GetData(), Map.Num()))
	{
		UE_LOG(LogZoomiesTerrain, Error, TEXT("The map of the seas is missing. The ground will show the sea bed."));
	}
	// Ground is made on other threads, which may outlive this object, so they get a table of their own.
	const TSharedRef<const TArray<uint8>, ESPMode::ThreadSafe> Geoid = MakeShared<const TArray<uint8>, ESPMode::ThreadSafe>(ReadData(TEXT("ZoomiesCore"), TEXT("egm96-degree.bin")));
	const bool bGeoid = Geoid->Num() == static_cast<int32>(Zoomies::GeoidBytes);

	Downloads = MakeShared<FQuietDownloads, ESPMode::ThreadSafe>();
	const TSharedRef<FGroundPictures, ESPMode::ThreadSafe> Pictures = MakeShared<FGroundPictures, ESPMode::ThreadSafe>(Downloads.ToSharedRef());
	const TSharedRef<FStreetMap, ESPMode::ThreadSafe> Streets = MakeShared<FStreetMap, ESPMode::ThreadSafe>(Downloads.ToSharedRef());
	ZoomiesTerrain::FHelpers Helpers;
	const auto Bare = std::make_shared<ZoomiesTerrain::FBareGround>(ZoomiesTerrain::FBareHelpers{
		[Pictures](const ZoomiesTerrain::FPictureKey& Key, std::function<void(ZoomiesTerrain::EBareAnswer, std::vector<uint8>)> Done) { Pictures->FetchBare(Key, MoveTemp(Done)); },
		[Pictures](const ZoomiesTerrain::FPictureKey& Key, std::function<void(ZoomiesTerrain::FPixels)> Done) { Pictures->FetchHeights(Key, MoveTemp(Done)); } });
	{
		FScopeLock Hold(&HeightsLock);
		SharedHeights = Bare;
	}
	Helpers.Fetch = [Bare](const ZoomiesTerrain::FPictureKey& Key, std::function<void(ZoomiesTerrain::FPixels)> Done) { Bare->Get(Key, MoveTemp(Done)); };
	const auto Work = [](std::function<void()> Do) { GroundThreads::Do([Do = MoveTemp(Do)] { Do(); }); };
	Helpers.Work = Work;
	Helpers.SeaLevel = [Geoid, bGeoid](double Lat, double Lon) { return (bGeoid ? Zoomies::SeaLevel(Geoid->GetData(), Lat, Lon) : 0.0) - Sunk; };
	Service = std::make_shared<ZoomiesTerrain::FTerrainService>(MoveTemp(Helpers), Seas);
	GroundThreads::Do([Pictures, Streets] { Pictures->Tidy(); Streets->Tidy(); });

	ZoomiesTerrain::FWaterHelpers WaterHelpers;
	WaterHelpers.Fetch = [Streets](int X, int Y, FStreetMap::FDone Done) { Streets->Fetch(ZoomiesTerrain::DeepestZoom, X, Y, MoveTemp(Done)); };
	WaterHelpers.Work = Work;
	WaterHelpers.Ground = [Service = Service](const ZoomiesTerrain::FPictureKey& Key, std::function<void(ZoomiesTerrain::FSheetPtr)> Done) { Service->FindSheet(Key, MoveTemp(Done)); };
	Water = std::make_shared<ZoomiesTerrain::FWaterService>(MoveTemp(WaterHelpers), Seas);

	ZoomiesTerrain::FPhotoHelpers PhotoHelpers;
	PhotoHelpers.Fetch = [Pictures](const ZoomiesTerrain::FPhotoKey& Key, std::function<void(ZoomiesTerrain::FPixels)> Done) { Pictures->FetchPhoto(Key, MoveTemp(Done)); };
	PhotoHelpers.FetchStreets = [Streets](const ZoomiesTerrain::FPhotoKey& Key, FStreetMap::FDone Done) { Streets->Fetch(Key.Zoom, Key.X, Key.Y, MoveTemp(Done)); };
	PhotoHelpers.Work = Work;
	Photos = std::make_shared<ZoomiesTerrain::FPhotoService>(MoveTemp(PhotoHelpers), MoveTemp(Seas));

	// Other programs on this computer could ask too, and web pages as well. They don't know this word.
	const std::string Folder = std::string("/") + TCHAR_TO_UTF8(*FGuid::NewGuid().ToString(EGuidFormats::Digits)) + "/";
	Server = MakeShared<ZoomiesTerrain::FLoopbackServer>();
	const bool bStarted = Server->Start([Service = Service, Photos = Photos, Folder](const std::string& Path, ZoomiesTerrain::FReply Reply)
	{
		if (Path.compare(0, Folder.size(), Folder) != 0) { Reply({}); return; }
		const std::string Name = Path.substr(Folder.size());
		if (Name == "layer.json")
		{
			const std::string Json = ZoomiesTerrain::LayerJson();
			Reply({ 200, "application/json", { Json.begin(), Json.end() } });
			return;
		}
		ZoomiesTerrain::FTile Tile;
		if (std::sscanf(Name.c_str(), "photo/%d/%d/%d.tga", &Tile.Level, &Tile.X, &Tile.Y) == 3 && Tile.IsOnEarth())
		{
			Photos->MakePhoto(Tile, [Reply](std::vector<std::uint8_t> File) { Reply(File.empty() ? ZoomiesTerrain::FAnswer() : ZoomiesTerrain::FAnswer{ 200, "image/x-tga", MoveTemp(File) }); });
			return;
		}
		if (std::sscanf(Name.c_str(), "%d/%d/%d.terrain", &Tile.Level, &Tile.X, &Tile.Y) != 3 || !Tile.IsOnEarth()) { Reply({}); return; }
		Service->MakeTile(Tile, [Reply](std::vector<std::uint8_t> Mesh) { Reply({ 200, "application/vnd.quantized-mesh", MoveTemp(Mesh) }); });
	});
	if (bStarted)
	{
		const FString Address = FString::Printf(TEXT("http://127.0.0.1:%d%s"), Server->GetPort(), UTF8_TO_TCHAR(Folder.c_str()));
		Url = Address + TEXT("layer.json");
		PhotoUrl = Address + TEXT("photo/{z}/{x}/{y}.tga");
		UE_LOG(LogZoomiesTerrain, Log, TEXT("The real ground is ready"));
	}
	else
	{
		Server.Reset();
		UE_LOG(LogZoomiesTerrain, Warning, TEXT("The real ground could not start. The globe will be smooth."));
	}
}

void UZoomiesTerrain::FetchHeights(int32 Zoom, int32 X, int32 Y, TFunction<void(std::vector<uint8>)> Done)
{
	std::shared_ptr<ZoomiesTerrain::FBareGround> Bare;
	{
		FScopeLock Hold(&HeightsLock);
		Bare = SharedHeights;
	}
	if (!Bare || Zoom < 0 || Zoom > 20 || X < 0 || Y < 0 || X >= 1 << Zoom || Y >= 1 << Zoom)
	{
		Done({});
		return;
	}
	Bare->Get({ Zoom, X, Y }, [Done = MoveTemp(Done)](ZoomiesTerrain::FPixels Pixels) { Done(MoveTemp(Pixels.Bytes)); });
}

void UZoomiesTerrain::Deinitialize()
{
	{
		FScopeLock Hold(&HeightsLock);
		SharedHeights.reset();
	}
	Url.Empty();
	PhotoUrl.Empty();
	Server.Reset();
	if (Water) Water->Stop();
	Water.reset();
	if (Photos) Photos->Stop();
	Photos.reset();
	if (Service) Service->Stop();
	Service.reset();
	if (Downloads) Downloads->Stop();
	Downloads.Reset();
	Super::Deinitialize();
}

void UZoomiesTerrain::FindHeight(double Lon, double Lat, TFunction<void(double)> Done) const
{
	if (!Service) return;
	const UZoomiesEarth* Earth = UZoomiesEarth::Get(this);
	const double Sea = Earth ? Earth->SeaLevelAt(Lon, Lat) : 0.0;
	Service->FindAltitude(Lat, Lon, [Sea, Done = MoveTemp(Done)](double Altitude)
	{
		AsyncTask(ENamedThreads::GameThread, [Height = Altitude + Sea, Done] { Done(Height); });
	});
}

FZoomiesWater UZoomiesTerrain::FindWater(double Lon, double Lat) const
{
	static_assert(static_cast<int>(EZoomiesWater::River) == static_cast<int>(ZoomiesTerrain::EWaterKind::River));
	FZoomiesWater Result;
	if (!Water) return Result;
	const ZoomiesTerrain::FWaterAnswer Answer = Water->Find(Lat, Lon);
	Result.bKnown = Answer.bKnown;
	Result.Kind = static_cast<EZoomiesWater>(Answer.Kind);
	Result.Shore = Answer.Shore;
	const UZoomiesEarth* Earth = Answer.bSurfaceKnown ? UZoomiesEarth::Get(this) : nullptr;
	if (Earth)
	{
		Result.bSurfaceKnown = true;
		Result.Surface = Answer.Altitude + Earth->SeaLevelAt(Lon, Lat);
	}
	return Result;
}

void UZoomiesTerrain::LookAhead(double Lon, double Lat, double Metres) const
{
	if (Water) Water->LookAhead(Lat, Lon, Metres);
}

void UZoomiesTerrain::MatchPhoto(const FIntPoint& Tile, TSharedRef<TArray<uint8>, ESPMode::ThreadSafe> Rgba, int32 Size, TFunction<void()> Done) const
{
	if (!Photos || Size < 32 || Rgba->Num() != Size * Size * 4)
	{
		Done();
		return;
	}
	// The pixels live as long as the one who calls back.
	Photos->Recolour({ Tile.X, Tile.Y, Size, 4, Rgba->GetData() }, [Rgba, Done = MoveTemp(Done)] { Done(); });
}
