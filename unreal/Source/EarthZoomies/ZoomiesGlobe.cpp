#include "ZoomiesGlobe.h"

#include "Async/Async.h"
#include "Cesium3DTileset.h"
#include "Cesium3DTilesetLoadFailureDetails.h"
#include "CesiumGeoreference.h"
#include "CesiumSampleHeightResult.h"
#include "CesiumSunSky.h"
#include "CesiumUrlTemplateRasterOverlay.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/World.h"
#include "GoogleKey.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"

#define LOCTEXT_NAMESPACE "ZoomiesGlobe"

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
}

void AZoomiesGlobe::EndPlay(const EEndPlayReason::Type Reason)
{
	OnCesium3DTilesetLoadFailure.Remove(FailureHandle);
	if (Earth) Earth->OnOriginMoved.RemoveAll(this);
	Super::EndPlay(Reason);
}

void AZoomiesGlobe::GoTo(double Lon, double Lat)
{
	Earth->MoveOrigin(Lon, Lat);
	Sky->EstimateTimeZoneForLongitude(Lon);
	// Photos depend on the country.
	if (!bGoogle) ReloadGround();
}

void AZoomiesGlobe::FollowOrigin(const FTransform&)
{
	const Zoomies::FGeo& Origin = Earth->GetOrigin();
	Georeference->SetOriginLongitudeLatitudeHeight(FVector(Origin.Lon, Origin.Lat, Origin.Height));
}

void AZoomiesGlobe::ReloadGround()
{
	if (Ground) Ground->Destroy();
	Trouble = FText::GetEmpty();

	const FString Key = GoogleKey::Load();
	bGoogle = !Key.IsEmpty();

	Ground = GetWorld()->SpawnActorDeferred<ACesium3DTileset>(ACesium3DTileset::StaticClass(), FTransform::Identity);
	Ground->SetGeoreference(Georeference.Get());
	Ground->SetMaximumScreenSpaceError(16.0);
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
	else
	{
		Ground->SetTilesetSource(ETilesetSource::FromEllipsoid);
	}
	Ground->FinishSpawning(FTransform::Identity);
	if (!bGoogle) AddPhotos();
}

void AZoomiesGlobe::FindHeight(double Lon, double Lat, TFunction<void(TOptional<double>)> Done)
{
	if (!bGoogle)
	{
		// The smooth globe is the ellipsoid itself.
		Done(0.0);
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
		Photos->Activate();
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

float AZoomiesGlobe::GetLoaded() const
{
	return Ground ? Ground->GetLoadProgress() : 0.0f;
}

void AZoomiesGlobe::OnGroundFailed(const FCesium3DTilesetLoadFailureDetails& Details)
{
	if (!bGoogle || Details.Tileset.Get() != Ground) return;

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
}

#undef LOCTEXT_NAMESPACE
