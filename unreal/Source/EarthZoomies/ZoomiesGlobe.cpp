#include "ZoomiesGlobe.h"

#include "Async/Async.h"
#include "Cesium3DTilesetLoadFailureDetails.h"
#include "CesiumCartographicPolygon.h"
#include "CesiumGeoreference.h"
#include "CesiumPolygonRasterOverlay.h"
#include "CesiumSampleHeightResult.h"
#include "CesiumSunSky.h"
#include "CesiumUrlTemplateRasterOverlay.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "GoogleKey.h"
#include "TimerManager.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesGround.h"
#include "ZoomiesPlaces.h"
#include "ZoomiesTerrainSubsystem.h"
#include "ZoomiesWork.h"

#define LOCTEXT_NAMESPACE "ZoomiesGlobe"

namespace
{
	/** How far off the ground may be drawn, in pixels. The free ground has light tiles, and needs more of them to look like mountains. */
	constexpr double GoogleError = 16.0;
	constexpr double TerrainError = 8.0;
	/** Seconds to wait for the homes at the landing spot before falling towards the bare ground. ZoomiesPlayer gives up after 25. */
	constexpr double WaitForHomes = 20.0;
	/**
	 * Degrees, about 5 cm, that a hole reaches further. The homes' tiles have edges in common with Cesium's, and Cesium
	 * only takes a tile away that lies wholly inside. Without this, half of them stay: unseen, but solid.
	 */
	constexpr double Margin = 5e-7;
}

void AZoomiesGlobe::BeginPlay()
{
	Super::BeginPlay();

	Earth = UZoomiesEarth::Get(this);
	Earth->OnOriginMoved.AddUObject(this, &AZoomiesGlobe::FollowOrigin);
	Georeference = ACesiumGeoreference::GetDefaultGeoreference(this);
	FollowOrigin(FTransform::Identity);

	Sky = GetWorld()->SpawnActor<ACesiumSunSky>();
	Sky->UseDaylightSavingTime = false;
	Sky->Month = 6;
	Sky->SolarTime = 16.5;

	APostProcessVolume* Picture = GetWorld()->SpawnActor<APostProcessVolume>();
	Picture->bUnbound = true;
	FPostProcessSettings& Look = Picture->Settings;
	// The sky's sun is as bright as the real one. Let the eye adapt within daylight only.
	Look.bOverride_AutoExposureMinBrightness = true;
	Look.AutoExposureMinBrightness = 10.0f;
	Look.bOverride_AutoExposureMaxBrightness = true;
	Look.AutoExposureMaxBrightness = 15.0f;

	FailureHandle = OnCesium3DTilesetLoadFailure.AddUObject(this, &AZoomiesGlobe::OnGroundFailed);
	ReloadGround();

	Places = UZoomiesPlaces::Get(this);
	if (!Places) return;
	Places->OnTileReady.AddUObject(this, &AZoomiesGlobe::CutOut);
	Places->OnTileGone.AddUObject(this, &AZoomiesGlobe::FillIn);
	for (const FIntPoint& Tile : Places->GetReadyTiles()) CutOut(Tile, UZoomiesPlaces::CornersOf(Tile));
}

void AZoomiesGlobe::EndPlay(const EEndPlayReason::Type Reason)
{
	OnCesium3DTilesetLoadFailure.Remove(FailureHandle);
	if (Earth) Earth->OnOriginMoved.RemoveAll(this);
	if (Places)
	{
		Places->OnTileReady.RemoveAll(this);
		Places->OnTileGone.RemoveAll(this);
	}
	Super::EndPlay(Reason);
}

void AZoomiesGlobe::GoTo(double Lon, double Lat)
{
	Earth->MoveOrigin(Lon, Lat);
	Sky->EstimateTimeZoneForLongitude(Lon);
	// Photos depend on the country.
	if (!bGoogle) LoadGround();
}

void AZoomiesGlobe::FollowOrigin(const FTransform&)
{
	const Zoomies::FGeo& Origin = Earth->GetOrigin();
	Georeference->SetOriginLongitudeLatitudeHeight(FVector(Origin.Lon, Origin.Lat, Origin.Height));
}

void AZoomiesGlobe::ReloadGround()
{
	Trouble = FText::GetEmpty();
	bGoogleFailed = false;
	LoadGround();
}

void AZoomiesGlobe::LoadGround()
{
	if (Ground) Ground->Destroy();

	const FString Key = bGoogleFailed ? FString() : GoogleKey::Load();
	bGoogle = !Key.IsEmpty();

	Ground = GetWorld()->SpawnActorDeferred<AZoomiesGround>(AZoomiesGround::StaticClass(), FTransform::Identity);
	Ground->SetGeoreference(Georeference.Get());
	SetCoarseness(Coarseness);
	SetHurry(bHurrying);
	Ground->SetCreatePhysicsMeshes(true);
	Ground->BodyInstance.SetCollisionProfileName(TEXT("BlockAll"));
	if (bGoogle)
	{
		Ground->SetTilesetSource(ETilesetSource::FromUrl);
		Ground->SetUrl(TEXT("https://tile.googleapis.com/v1/3dtiles/root.json"));
		// In a header, not in the address: Cesium writes addresses to the log when they fail.
		Ground->SetRequestHeaders({ { TEXT("X-Goog-Api-Key"), Key } });
		// Google asks for its name and its sources to be on screen.
		Ground->ShowCreditsOnScreen = true;
		Ground->MaximumCachedBytes = 1024LL * 1024 * 1024;
	}
	else if (const UZoomiesTerrain* Terrain = UZoomiesTerrain::Get(this); Terrain && !Terrain->GetUrl().IsEmpty() && !bSmooth)
	{
		Ground->SetTilesetSource(ETilesetSource::FromUrl);
		Ground->SetUrl(Terrain->GetUrl());
	}
	else
	{
		Ground->SetTilesetSource(ETilesetSource::FromEllipsoid);
	}
	Ground->FinishSpawning(FTransform::Identity);
	if (!bGoogle) AddPhotos();
	Cutter = nullptr;
	Cut();

	GetWorldTimerManager().SetTimer(Telling, FTimerDelegate::CreateWeakLambda(this, [this]
	{
		UE_LOG(LogZoomies, Log, TEXT("The ground after 20 seconds: %s, %.0f%% loaded"),
			bGoogle ? TEXT("Google") : Ground && Ground->GetTilesetSource() == ETilesetSource::FromUrl ? TEXT("real hills") : TEXT("smooth globe"), GetLoaded());
	}), 20.0f, false);
}

void AZoomiesGlobe::FindHeight(double Lon, double Lat, TFunction<void(TOptional<double>)> Done)
{
	if (!bGoogle)
	{
		const TSharedRef<TOptional<double>> Bare = MakeShared<TOptional<double>>();
		if (const UZoomiesTerrain* Terrain = UZoomiesTerrain::Get(this)) Terrain->FindHeight(Lon, Lat, [Bare](double Height) { *Bare = Height; });
		WaitForGround(Lon, Lat, GetWorld()->GetRealTimeSeconds() + WaitForHomes, Bare, MoveTemp(Done));
		return;
	}
	Ground->SampleHeightMostDetailed({ FVector(Lon, Lat, 0.0) }, FCesiumSampleHeightMostDetailedCallback::CreateLambda(
		[Done](ACesium3DTileset*, const TArray<FCesiumSampleHeightResult>& Results, const TArray<FString>&)
		{
			TOptional<double> Height;
			if (!Results.IsEmpty() && Results[0].SampleSuccess) Height = Results[0].LongitudeLatitudeHeight.Z;
			// Cesium does not promise which thread this is.
			AsyncTask(ENamedThreads::GameThread, [Done, Height] { Done(Height); });
		}));
}

void AZoomiesGlobe::WaitForGround(double Lon, double Lat, double Until, TSharedRef<TOptional<double>> Bare, TFunction<void(TOptional<double>)> Done)
{
	const TWeakObjectPtr<AZoomiesGlobe> Weak(this);
	FTimerHandle Next;
	GetWorldTimerManager().SetTimer(Next, FTimerDelegate::CreateLambda([Weak, Lon, Lat, Until, Bare, Done]
	{
		if (!Weak.IsValid()) return;
		FHitResult Hit;
		const UZoomiesEarth* On = Weak->Earth;
		if (Weak->Places && Weak->Places->GetReadiness(Lon, Lat) >= 1.0f && On->FindGround(On->GeoToWorld(Lon, Lat, 10000.0), Hit))
		{
			Done(On->WorldToGeo(Hit.ImpactPoint).Height);
			return;
		}
		if (Bare->IsSet() && Weak->GetWorld()->GetRealTimeSeconds() > Until)
		{
			Done(*Bare);
			return;
		}
		Weak->WaitForGround(Lon, Lat, Until, Bare, Done);
	}), 0.25f, false);
}

void AZoomiesGlobe::AddPhotos()
{
	const auto Add = [this](const TCHAR* Name, const TCHAR* Layer, const TCHAR* Url, ECesiumUrlTemplateRasterOverlayProjection Projection, int32 Deepest)
	{
		UCesiumUrlTemplateRasterOverlay* Photos = NewObject<UCesiumUrlTemplateRasterOverlay>(Ground, Name);
		Photos->MaterialLayerKey = Layer;
		Photos->TemplateUrl = Url;
		Photos->Projection = Projection;
		Photos->MaximumLevel = Deepest;
		Photos->RegisterComponent();
		Photos->Activate(false);
		Photos->AddToTileset();
	};
	// Cesium counts rows from the south; both services count from the north, hence reverseY.
	Add(TEXT("World"), TEXT("Overlay0"), TEXT("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025/default/WGS84/{z}/{reverseY}/{x}.jpg"),
		ECesiumUrlTemplateRasterOverlayProjection::Geographic, 13);

	const Zoomies::FGeo& At = Earth->GetOrigin();
	if (At.Lat > 24.5 && At.Lat < 49.0 && At.Lon > -124.8 && At.Lon < -66.9)
	{
		Add(TEXT("America"), TEXT("Overlay1"), TEXT("https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{reverseY}/{x}"),
			ECesiumUrlTemplateRasterOverlayProjection::WebMercator, 16);
	}
}

void AZoomiesGlobe::CutOut(FIntPoint Tile, const TArray<FVector2D>& Corners)
{
	if (Cuts.Contains(Tile) || Corners.Num() != 4) return;
	Cuts.Add(Tile, Corners);
	CutSoon();
}

void AZoomiesGlobe::FillIn(FIntPoint Tile)
{
	if (Cuts.Remove(Tile)) CutSoon();
}

/** Every cut makes Cesium prepare its ground again, so tiles that come together share one. */
void AZoomiesGlobe::CutSoon()
{
	FTimerManager& Timers = GetWorldTimerManager();
	if (!Timers.IsTimerActive(Cutting)) Timers.SetTimer(Cutting, this, &AZoomiesGlobe::Cut, 0.5f, false);
}

void AZoomiesGlobe::Cut()
{
	if (!Ground || (Cuts.IsEmpty() && !Cutter)) return;
	FZoomiesWork Doing(TEXT("cutting the globe"));
	const bool bNew = !Cutter;
	// Without a name: the last one may still be on its way out, and two of the same name stop Unreal.
	if (bNew) Cutter = NewObject<UCesiumPolygonRasterOverlay>(Ground);
	Cutter->Polygons.Reset();
	for (ACesiumCartographicPolygon* Hole : Holes) if (IsValid(Hole)) Hole->Destroy();
	Holes.Reset();
	if (Cuts.IsEmpty())
	{
		Cutter->DestroyComponent();
		Cutter = nullptr;
		return;
	}

	// Tiles in a column share one hole, because Cesium's tiles lie across the borders between them. Corners go
	// north-west, north-east, south-east, south-west.
	for (const auto& [First, Top] : Cuts)
	{
		if (Cuts.Contains(First - FIntPoint(0, 1))) continue;
		FIntPoint Last = First;
		while (Cuts.Contains(Last + FIntPoint(0, 1))) ++Last.Y;
		const TArray<FVector2D>& Bottom = Cuts[Last];
		const double West = Top[0].X - Margin, East = Top[1].X + Margin, North = Top[0].Y + Margin, South = Bottom[2].Y - Margin;
		ACesiumCartographicPolygon* Hole = GetWorld()->SpawnActor<ACesiumCartographicPolygon>();
		if (!Hole) continue;
		Hole->SetPolygonPoints(ECesiumCoordinateReferenceSystem::LongitudeLatitudeHeight,
			{ FVector(West, North, 0.0), FVector(East, North, 0.0), FVector(East, South, 0.0), FVector(West, South, 0.0) });
		Holes.Add(Hole);
		Cutter->Polygons.Add(Hole);
	}
	if (bNew)
	{
		Cutter->RegisterComponent();
		Cutter->Activate(false);
	}
	Cutter->Refresh();
}

void AZoomiesGlobe::SetShown(bool bShow)
{
	if (Sky) Sky->SetActorHiddenInGame(!bShow);
	if (!Ground) return;
	Ground->SetActorHiddenInGame(!bShow);
	Ground->SuspendUpdate = !bShow;
}

void AZoomiesGlobe::SetCoarseness(double Times)
{
	Coarseness = Times;
	if (Ground) Ground->SetMaximumScreenSpaceError((bGoogle ? GoogleError : TerrainError) * Times);
}

void AZoomiesGlobe::SetHurry(bool bHurry)
{
	bHurrying = bHurry;
	if (Ground) Ground->Allowed = bHurry ? 5.0 : 2.0;
}

float AZoomiesGlobe::GetLoaded() const
{
	return Ground ? Ground->GetLoadProgress() : 0.0f;
}

void AZoomiesGlobe::OnGroundFailed(const FCesium3DTilesetLoadFailureDetails& Details)
{
	if (Details.Tileset.Get() != Ground) return;
	if (!bGoogle)
	{
		// Single photos may fail. Without the ground itself, a smooth globe is better than none.
		if (Details.Type != ECesium3DTilesetLoadType::TilesetJson || bSmooth) return;
		bSmooth = true;
		UE_LOG(LogZoomies, Warning, TEXT("The real ground did not load. The globe is smooth."));
		GetWorldTimerManager().SetTimerForNextTick(this, &AZoomiesGlobe::LoadGround);
		return;
	}

	// The service's own message stays out of the log: it is not ours to vouch for what is in it.
	UE_LOG(LogZoomies, Warning, TEXT("Google's ground failed to load, HTTP %d"), Details.HttpStatusCode);
	switch (Details.HttpStatusCode)
	{
	case 400:
	case 401:
		Trouble = LOCTEXT("BadKey", "Google did not accept the key. Check it for missing letters.");
		break;
	case 403:
		Trouble = LOCTEXT("NotAllowed", "Google refused. In the Google Cloud console, turn on the Map Tiles API and billing for this key.");
		break;
	case 429:
		Trouble = LOCTEXT("Quota", "Today's Google limit is used up. It starts again tomorrow.");
		break;
	default:
		Trouble = LOCTEXT("Offline", "Google's 3D world did not load. Check the internet connection.");
	}
	// Without its root there is no ground at all. The free ground is better than falling through nothing.
	if (Details.Type != ECesium3DTilesetLoadType::TilesetJson) return;
	bGoogleFailed = true;
	GetWorldTimerManager().SetTimerForNextTick(this, &AZoomiesGlobe::LoadGround);
}

#undef LOCTEXT_NAMESPACE
