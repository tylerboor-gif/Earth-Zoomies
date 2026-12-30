#include "ZoomiesTerrainSubsystem.h"

#include <cstdio>
#include <string>

#include "Async/Async.h"
#include "../Core/LoopbackServer.h"
#include "../Core/TerrainService.h"
#include "ElevationPictures.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Guid.h"
#include "Misc/Paths.h"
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
	return Type == EWorldType::Game || Type == EWorldType::PIE;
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

	Pictures = MakeShared<FElevationPictures, ESPMode::ThreadSafe>();
	ZoomiesTerrain::FHelpers Helpers;
	Helpers.Fetch = [Pictures = Pictures](const ZoomiesTerrain::FPictureKey& Key, std::function<void(ZoomiesTerrain::FPixels)> Done) { Pictures->Fetch(Key, MoveTemp(Done)); };
	Helpers.Work = [](std::function<void()> Do) { Async(EAsyncExecution::ThreadPool, [Do = MoveTemp(Do)] { Do(); }); };
	Helpers.SeaLevel = [Geoid, bGeoid](double Lat, double Lon) { return (bGeoid ? Zoomies::SeaLevel(Geoid->GetData(), Lat, Lon) : 0.0) - Sunk; };
	Service = std::make_shared<ZoomiesTerrain::FTerrainService>(MoveTemp(Helpers), MoveTemp(Seas));
	Async(EAsyncExecution::ThreadPool, [Pictures = Pictures] { Pictures->Tidy(); });

	// Other programs on this computer could ask too, and web pages as well. They don't know this word.
	const std::string Folder = std::string("/") + TCHAR_TO_UTF8(*FGuid::NewGuid().ToString(EGuidFormats::Digits)) + "/";
	Server = MakeShared<ZoomiesTerrain::FLoopbackServer>();
	const bool bStarted = Server->Start([Service = Service, Folder](const std::string& Path, ZoomiesTerrain::FReply Reply)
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
		if (std::sscanf(Name.c_str(), "%d/%d/%d.terrain", &Tile.Level, &Tile.X, &Tile.Y) != 3 || !Tile.IsOnEarth()) { Reply({}); return; }
		Service->MakeTile(Tile, [Reply](std::vector<std::uint8_t> Mesh) { Reply({ 200, "application/vnd.quantized-mesh", MoveTemp(Mesh) }); });
	});
	if (bStarted)
	{
		Url = FString::Printf(TEXT("http://127.0.0.1:%d%slayer.json"), Server->GetPort(), UTF8_TO_TCHAR(Folder.c_str()));
		UE_LOG(LogZoomiesTerrain, Log, TEXT("The real ground is ready"));
	}
	else
	{
		Server.Reset();
		UE_LOG(LogZoomiesTerrain, Warning, TEXT("The real ground could not start. The globe will be smooth."));
	}
}

void UZoomiesTerrain::Deinitialize()
{
	Url.Empty();
	Server.Reset();
	if (Service) Service->Stop();
	Service.reset();
	if (Pictures) Pictures->Stop();
	Pictures.Reset();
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
