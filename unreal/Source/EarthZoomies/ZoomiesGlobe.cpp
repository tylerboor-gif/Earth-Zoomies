#include "ZoomiesGlobe.h"

#include "Async/Async.h"
#include "Cesium3DTilesetLoadFailureDetails.h"
#include "CesiumCamera.h"
#include "CesiumCameraManager.h"
#include "CesiumCartographicPolygon.h"
#include "CesiumGeoreference.h"
#include "CesiumPolygonRasterOverlay.h"
#include "CesiumSampleHeightResult.h"
#include "CesiumSunSky.h"
#include "CesiumUrlTemplateRasterOverlay.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/HitResult.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/World.h"
#include "GoogleKey.h"
#include "Materials/MaterialInterface.h"
#include "Materials/MaterialParameterCollection.h"
#include "Materials/MaterialParameterCollectionInstance.h"
#include "TimerManager.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesGround.h"
#include "ZoomiesHoles.h"
#include "ZoomiesPlaces.h"
#include "ZoomiesSky.h"
#include "ZoomiesStage.h"
#include "ZoomiesTerrainSubsystem.h"
#include "ZoomiesWork.h"

#define LOCTEXT_NAMESPACE "ZoomiesGlobe"

namespace
{
	/** How far off the ground may be drawn, in pixels. 8 would draw three times as many tiles, and looks nearly the same. */
	constexpr double GroundError = 16.0;
	/** Seconds to wait for the homes at the landing spot before falling towards the bare ground. ZoomiesTrip gives up after 45. */
	constexpr double WaitForHomes = 40.0;
	/** Metres above the ground from where the next place is loaded ahead: where the first fall begins. */
	constexpr double PreviewHeight = 2400.0;
	/** Metres from the middle of a sharp tile to its north edge. Cesium's level 13 has 1,220, the next coarser one twice that. */
	constexpr double SharpTile = 1500.0;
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
	Sky->SolarTime = 16.5;
	Weather = AZoomiesSky::Make(GetWorld(), Sky->DirectionalLight, Sky->SkyLight, Sky->SkyAtmosphere);
	if (!Weather) LightPlainly();
	LightUp(Earth->GetOrigin().Lon, Earth->GetOrigin().Lat);

	FailureHandle = OnCesium3DTilesetLoadFailure.AddUObject(this, &AZoomiesGlobe::OnGroundFailed);
	Places = UZoomiesPlaces::Get(this);
	ReloadGround();
	if (UZoomiesStage* Stage = UZoomiesStage::Get(this))
	{
		Stage->OnClaims.AddUObject(this, &AZoomiesGlobe::CutSoon);
		Stage->OnStanding.AddUObject(this, &AZoomiesGlobe::CutSoon);
	}
	if (!Places) return;
	Places->OnTileReady.AddUObject(this, &AZoomiesGlobe::CutOut);
	Places->OnTileGone.AddUObject(this, &AZoomiesGlobe::FillIn);
	Places->OnBare.AddUObject(this, &AZoomiesGlobe::CutSoon);
	for (const FIntPoint& Tile : Places->GetReadyTiles()) CutOut(Tile, UZoomiesPlaces::CornersOf(Tile));
}

void AZoomiesGlobe::EndPlay(const EEndPlayReason::Type Reason)
{
	OnCesium3DTilesetLoadFailure.Remove(FailureHandle);
	if (Earth) Earth->OnOriginMoved.RemoveAll(this);
	if (UZoomiesStage* Stage = UZoomiesStage::Get(this))
	{
		Stage->OnClaims.RemoveAll(this);
		Stage->OnStanding.RemoveAll(this);
	}
	if (Places)
	{
		Places->OnTileReady.RemoveAll(this);
		Places->OnTileGone.RemoveAll(this);
		Places->OnBare.RemoveAll(this);
	}
	Super::EndPlay(Reason);
}

void AZoomiesGlobe::GoTo(double Lon, double Lat)
{
	Earth->MoveOrigin(Lon, Lat);
	LightUp(Lon, Lat);
	// Over the place, not over him: he circles kilometres beside it when the clouds come into sight, and would fall outside their gap.
	if (Weather) Weather->Gather(Lon, Lat);
}

void AZoomiesGlobe::LightPlainly()
{
	// Only for a start without ZoomiesSky: a sun, a sky and a picture that is neither black nor white.
	Sky->SkyLight->SetLightColor(FLinearColor(1.0f, 0.93f, 0.84f));
	Sky->SkyLight->bLowerHemisphereIsBlack = true;
	Sky->SkyLight->SetLowerHemisphereColor(FLinearColor(3300.0f, 2970.0f, 2440.0f)); // candelas a square metre
	Sky->SkyAtmosphere->TraceSampleCountScale = 4.0f;
	Sky->SkyAtmosphere->MarkRenderStateDirty();
	Sky->DirectionalLight->SetCascadeDistributionExponent(3.0f);

	Picture = GetWorld()->SpawnActor<APostProcessVolume>();
	Picture->bUnbound = true;
	FPostProcessSettings& Look = Picture->Settings;
	Look.bOverride_AutoExposureMinBrightness = true;
	Look.AutoExposureMinBrightness = 13.0f;
	Look.bOverride_AutoExposureMaxBrightness = true;
	Look.AutoExposureMaxBrightness = 14.5f;
	Look.bOverride_AutoExposureBias = true;
	Look.AutoExposureBias = 0.0f; // Unreal adds one stop of its own
}

void AZoomiesGlobe::LightUp(double Lon, double Lat)
{
	if (!Sky) return;
	// Midsummer on either side of the equator, and in between the days between.
	const FDateTime Day = FDateTime(2025, 6, 21) + FTimespan::FromDays(FMath::RoundToDouble(183.0 * FMath::SmoothStep(-8.0, 8.0, -Lat)));
	Sky->Month = Day.GetMonth();
	Sky->Day = Day.GetDay();
	Sky->EstimateTimeZoneForLongitude(Lon);
}

void AZoomiesGlobe::PrepareFor(double Lon, double Lat)
{
	StopPreparing();
	Preview = FVector2D(Lon, Lat);
	PlacePreview();
}

bool AZoomiesGlobe::IsNearSharp()
{
	if (bNearSharp || !Preview || !Ground) return bNearSharp;
	// Before the origin has moved there, the boxes around the tiles stand askew and say little.
	const Zoomies::FGeo& Origin = Earth->GetOrigin();
	const FVector2D Middle(Earth->GeoToWorld(Preview->X, Preview->Y, Origin.Height));
	if (Middle.Size() > 1000000.0) return false;
	TArray<FVector2D> Spots{ Middle };
	for (int32 Way = 0; Way < 8; ++Way) Spots.Add(Middle + FVector2D(FMath::Cos(Way * UE_DOUBLE_PI / 4.0), FMath::Sin(Way * UE_DOUBLE_PI / 4.0)) * 250000.0);
	if (OwnHoles) Spots.RemoveAll([this](const FVector2D& Spot) { return OwnHoles->Covers(Spot); });
	const double Fine = SharpTile * 100.0 * FMath::Max(1.0, Coarseness);
	Ground->ForEachComponent<UStaticMeshComponent>(false, [&Spots, Fine](const UStaticMeshComponent* Tile)
	{
		const FBox Box = Tile->Bounds.GetBox();
		if (!Tile->IsVisible() || Box.GetExtent().Y > Fine || FMath::Abs(Box.GetCenter().Z) > 2000000.0) return;
		Spots.RemoveAll([&Box](const FVector2D& Spot) { return Spot.X >= Box.Min.X && Spot.X <= Box.Max.X && Spot.Y >= Box.Min.Y && Spot.Y <= Box.Max.Y; });
	});
	if (!Spots.IsEmpty()) return false;
	bNearSharp = true;
	PlacePreview();
	return true;
}

void AZoomiesGlobe::StopPreparing()
{
	Preview.Reset();
	bNearSharp = false;
	ACesiumCameraManager* Cameras = PreviewCameras.IsEmpty() ? nullptr : ACesiumCameraManager::GetDefaultCameraManager(this);
	if (Cameras) for (const int32 One : PreviewCameras) Cameras->RemoveCamera(One);
	PreviewCameras.Reset();
}

void AZoomiesGlobe::PlacePreview()
{
	ACesiumCameraManager* Cameras = Preview ? ACesiumCameraManager::GetDefaultCameraManager(this) : nullptr;
	if (!Cameras) return;
	const double Lon = Preview->X, Lat = Preview->Y, Height = PreviewHeight + (Question.Bare ? *Question.Bare : 0.0);
	const FVector At = Earth->GeoToWorld(Lon, Lat, Height), Up = Earth->UpAt(At);
	const FVector Ahead = (Earth->GeoToWorld(Lon, Lat + (Lat > 0.0 ? -0.01 : 0.01), Height) - At).GetSafeNormal();
	// Almost straight down. Quite straight down has no right and left.
	// Just fine enough to pass IsNearSharp at first. As fine as he will see it is three times as many tiles.
	const double Pixels = bNearSharp ? 1700.0 : 900.0;
	TArray<FCesiumCamera> Eyes{ FCesiumCamera(FVector2D(Pixels, Pixels), At, FRotationMatrix::MakeFromXZ(Ahead * 0.05 - Up, Ahead).Rotator(), 110.0) };
	for (int32 Side = 0; bNearSharp && Side < 4; ++Side)
	{
		const FVector Way = Ahead.RotateAngleAxis(90.0 * Side, Up);
		Eyes.Emplace(FVector2D(960.0, 600.0), At, FRotationMatrix::MakeFromXZ(Way - Up * 0.45, Up).Rotator(), 95.0);
	}
	for (int32 Index = 0; Index < Eyes.Num(); ++Index)
	{
		if (Index >= PreviewCameras.Num()) PreviewCameras.Add(Cameras->AddCamera(Eyes[Index]));
		else Cameras->UpdateCamera(PreviewCameras[Index], Eyes[Index]);
	}
}

void AZoomiesGlobe::FollowOrigin(const FTransform&)
{
	const Zoomies::FGeo& Origin = Earth->GetOrigin();
	Georeference->SetOriginLongitudeLatitudeHeight(FVector(Origin.Lon, Origin.Lat, Origin.Height));
	PlacePreview();
	PlaceEarth();
	if (OwnHoles) Cut();
}

void AZoomiesGlobe::PlaceEarth()
{
	// The clouds on the globe and the stars around it are found by the Earth's own axes, which turn with every new origin.
	UMaterialParameterCollection* Space = LoadObject<UMaterialParameterCollection>(nullptr, TEXT("/ZoomiesTerrain/Materials/MPC_Space.MPC_Space"), nullptr, LOAD_Quiet | LOAD_NoWarn);
	UMaterialParameterCollectionInstance* Numbers = Space ? GetWorld()->GetParameterCollectionInstance(Space) : nullptr;
	if (!Numbers) return;
	const Zoomies::FFrame Frame(Earth->GetOrigin());
	const auto Tell = [Numbers](const TCHAR* Name, const Zoomies::FVec3& Value) { Numbers->SetVectorParameterValue(Name, FLinearColor(float(Value.X), float(Value.Y), float(Value.Z), 0.0f)); };
	Tell(TEXT("AxisX"), Frame.DirectionToWorld({ 1.0, 0.0, 0.0 }));
	Tell(TEXT("AxisY"), Frame.DirectionToWorld({ 0.0, 1.0, 0.0 }));
	Tell(TEXT("AxisZ"), Frame.DirectionToWorld({ 0.0, 0.0, 1.0 }));
	Tell(TEXT("Middle"), Frame.EcefToWorld({ 0.0, 0.0, 0.0 }));
}

void AZoomiesGlobe::ShowStars(bool bShow)
{
	if (!Stars)
	{
		if (!bShow) return;
		UStaticMesh* Ball = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere"));
		UMaterialInterface* Light = LoadObject<UMaterialInterface>(nullptr, TEXT("/ZoomiesTerrain/Materials/M_Stars.M_Stars"), nullptr, LOAD_Quiet | LOAD_NoWarn);
		if (!Ball || !Light) return;
		// A million kilometres wide. How far doesn't matter, as long as the Earth fits in: only the direction counts.
		Stars = GetWorld()->SpawnActor<AStaticMeshActor>(FVector::ZeroVector, FRotator::ZeroRotator);
		if (!Stars) return;
		UStaticMeshComponent* Shape = Stars->GetStaticMeshComponent();
		Shape->SetMobility(EComponentMobility::Movable);
		// The mesh brings its own collision along, and the first fall ended on the stars.
		Shape->bUseDefaultCollision = false;
		Shape->SetCollisionProfileName(UCollisionProfile::NoCollision_ProfileName);
		Stars->SetActorEnableCollision(false);
		Shape->SetStaticMesh(Ball);
		Shape->SetMaterial(0, Light);
		Shape->SetCastShadow(false);
		Shape->bVisibleInRayTracing = false;
		Shape->SetWorldScale3D(FVector(1e9));
	}
	Stars->SetActorHiddenInGame(!bShow || !bShown);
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
	// They went with the ground.
	Cutter = nullptr;
	OwnHoles = nullptr;

	const FString Key = bGoogleFailed ? FString() : GoogleKey::Load();
	bGoogle = !Key.IsEmpty();

	Ground = GetWorld()->SpawnActorDeferred<AZoomiesGround>(AZoomiesGround::StaticClass(), FTransform::Identity);
	Ground->SetGeoreference(Georeference.Get());
	SetCoarseness(Coarseness);
	SetHurry(bHurrying);
	Ground->SetCreatePhysicsMeshes(true);
	Ground->BodyInstance.SetCollisionProfileName(TEXT("BlockAll"));
	const UZoomiesTerrain* Terrain = UZoomiesTerrain::Get(this);
	const bool bReal = !bGoogle && !bSmooth && Terrain && !Terrain->GetUrl().IsEmpty();
	// Its photos carry the water in a fourth channel, which only this material understands.
	UMaterialInterface* Skin = bReal ? LoadObject<UMaterialInterface>(nullptr, TEXT("/ZoomiesTerrain/Materials/M_RealGround.M_RealGround"), nullptr, LOAD_Quiet | LOAD_NoWarn) : nullptr;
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
		// Small tiles from this computer: more at once, and none that nobody looks at.
		Ground->PreloadSiblings = false;
		// Where the fine ground has not come yet, or he has just turned round, the coarse one stays. Without this one sees through the Earth.
		Ground->ForbidHoles = true;
		Ground->MaximumSimultaneousTileLoads = 40;
		Ground->MaximumCachedBytes = 512LL * 1024 * 1024;
		Ground->SetTilesetSource(bReal ? ETilesetSource::FromUrl : ETilesetSource::FromEllipsoid);
		if (bReal) Ground->SetUrl(Terrain->GetUrl());
		if (Skin)
		{
			Ground->SetMaterial(Skin);
			OwnHoles = NewObject<UZoomiesHoles>(Ground);
			OwnHoles->RegisterComponent();
		}
	}
	Ground->FinishSpawning(FTransform::Identity);
	if (Skin) AddPhoto(Terrain->GetPhotoUrl(), 15);
	// Cesium counts rows from the south, this service from the north.
	else if (!bGoogle) AddPhoto(TEXT("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025/default/WGS84/{z}/{reverseY}/{x}.jpg"), 13);
	SetShown(bShown);
	ChooseHomes();
	Cut();
	// Whoever waits for a height asked the ground that has just gone.
	if (Question.Done) AskHeight();

	GetWorldTimerManager().SetTimer(Telling, FTimerDelegate::CreateWeakLambda(this, [this]
	{
		UE_LOG(LogZoomies, Log, TEXT("The ground after 20 seconds: %s, %.0f%% loaded"),
			bGoogle ? TEXT("Google") : Ground && Ground->GetTilesetSource() == ETilesetSource::FromUrl ? TEXT("real hills") : TEXT("smooth globe"), GetLoaded());
	}), 20.0f, false);
}

void AZoomiesGlobe::SetOwnHomes(bool bOwn)
{
	if (bOwnHomes == bOwn) return;
	bOwnHomes = bOwn;
	ChooseHomes();
}

void AZoomiesGlobe::ChooseHomes()
{
	if (Places) Places->SetWanted(HasOwnHomes());
}

void AZoomiesGlobe::FindHeight(double Lon, double Lat, TFunction<void(TOptional<double>)> Done)
{
	Question = { Lon, Lat, MoveTemp(Done) };
	AskHeight();
}

void AZoomiesGlobe::AskHeight()
{
	const int32 This = ++Asked;
	Question.Bare.Reset();
	Question.Until = GetWorld()->GetRealTimeSeconds() + (HasOwnHomes() ? WaitForHomes : 15.0);
	const TWeakObjectPtr<AZoomiesGlobe> Weak(this);
	if (const UZoomiesTerrain* Terrain = UZoomiesTerrain::Get(this))
	{
		Terrain->FindHeight(Question.Lon, Question.Lat, [Weak, This](double Height)
		{
			if (!Weak.IsValid() || Weak->Asked != This) return;
			Weak->Question.Bare = Height;
			Weak->PlacePreview();
		});
	}
	if (!HasOwnHomes()) AskGoogle();
	GetWorldTimerManager().SetTimer(Looking, this, &AZoomiesGlobe::LookForHomes, 0.25f, true);
}

void AZoomiesGlobe::AskGoogle()
{
	Ground->SampleHeightMostDetailed({ FVector(Question.Lon, Question.Lat, 0.0) }, FCesiumSampleHeightMostDetailedCallback::CreateLambda(
		[Weak = TWeakObjectPtr<AZoomiesGlobe>(this), This = Asked](ACesium3DTileset*, const TArray<FCesiumSampleHeightResult>& Results, const TArray<FString>&)
		{
			if (Results.IsEmpty() || !Results[0].SampleSuccess) return;
			// Cesium does not promise which thread this is.
			AsyncTask(ENamedThreads::GameThread, [Weak, This, Height = Results[0].LongitudeLatitudeHeight.Z]
			{
				if (Weak.IsValid() && Weak->Asked == This) Weak->AnswerHeight(Height);
			});
		}));
}

void AZoomiesGlobe::LookForHomes()
{
	FHitResult Hit;
	if (HasOwnHomes() && Places && Places->GetReadiness(Question.Lon, Question.Lat) >= 1.0f && Earth->FindGround(Earth->GeoToWorld(Question.Lon, Question.Lat, 10000.0), Hit))
	{
		AnswerHeight(Earth->WorldToGeo(Hit.ImpactPoint).Height);
	}
	else if (Question.Bare && GetWorld()->GetRealTimeSeconds() > Question.Until)
	{
		AnswerHeight(Question.Bare);
	}
}

void AZoomiesGlobe::AnswerHeight(TOptional<double> Height)
{
	++Asked;
	GetWorldTimerManager().ClearTimer(Looking);
	const TFunction<void(TOptional<double>)> Done = MoveTemp(Question.Done);
	Question.Done = nullptr;
	if (Weather && Height) Weather->SetGround(*Height);
	if (Done) Done(Height);
}

double AZoomiesGlobe::GuessHeight(const FVector& World) const
{
	FHitResult Hit;
	if (Earth->FindGround(World, Hit)) return Earth->WorldToGeo(Hit.ImpactPoint).Height;
	const Zoomies::FGeo At = Earth->WorldToGeo(World);
	return Earth->SeaLevelAt(At.Lon, At.Lat);
}

void AZoomiesGlobe::AddPhoto(const FString& Url, int32 Deepest)
{
	UCesiumUrlTemplateRasterOverlay* Photos = NewObject<UCesiumUrlTemplateRasterOverlay>(Ground, TEXT("World"));
	Photos->MaterialLayerKey = TEXT("Overlay0");
	Photos->TemplateUrl = Url;
	Photos->Projection = ECesiumUrlTemplateRasterOverlayProjection::Geographic;
	Photos->MaximumLevel = Deepest;
	Photos->RegisterComponent();
	Photos->Activate(false);
	Photos->AddToTileset();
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

/** In Cesium's way every cut makes it prepare its ground again, so tiles that come together share one. */
void AZoomiesGlobe::CutSoon()
{
	if (OwnHoles) { Cut(); return; }
	FTimerManager& Timers = GetWorldTimerManager();
	if (!Timers.IsTimerActive(Cutting)) Timers.SetTimer(Cutting, this, &AZoomiesGlobe::Cut, 0.5f, false);
}

void AZoomiesGlobe::Cut()
{
	TArray<TArray<FVector2D>> Wanted, Kept;
	if (const UZoomiesStage* Stage = UZoomiesStage::Get(this))
	{
		for (const FZoomiesClaim& Claim : Stage->GetClaims()) if (Claim.bGround && Claim.Corners.Num() > 2) (Claim.bStands ? Wanted : Kept).Add(Claim.Corners);
	}
	if (Places) Kept.Append(Places->GetBare());
	if (!Ground || (Cuts.IsEmpty() && Wanted.IsEmpty() && !Cutter && !OwnHoles)) return;
	FZoomiesWork Doing(TEXT("cutting the globe"));

	// Tiles in a column share one hole, because Cesium's tiles lie across the borders between them. Corners go
	// north-west, north-east, south-east, south-west.
	for (const auto& [First, Top] : Cuts)
	{
		if (Cuts.Contains(First - FIntPoint(0, 1))) continue;
		FIntPoint Last = First;
		while (Cuts.Contains(Last + FIntPoint(0, 1))) ++Last.Y;
		const TArray<FVector2D>& Bottom = Cuts[Last];
		const double West = Top[0].X - Margin, East = Top[1].X + Margin, North = Top[0].Y + Margin, South = Bottom[2].Y - Margin;
		Wanted.Add({ { West, North }, { East, North }, { East, South }, { West, South } });
	}
	if (OwnHoles)
	{
		OwnHoles->Set(Wanted, Kept, *Earth);
		return;
	}

	const bool bNew = !Cutter;
	// Without a name: the last one may still be on its way out, and two of the same name stop Unreal.
	if (bNew) Cutter = NewObject<UCesiumPolygonRasterOverlay>(Ground);
	Cutter->Polygons.Reset();
	for (ACesiumCartographicPolygon* Hole : Holes) if (IsValid(Hole)) Hole->Destroy();
	Holes.Reset();
	if (Wanted.IsEmpty())
	{
		Cutter->DestroyComponent();
		Cutter = nullptr;
		return;
	}
	for (const TArray<FVector2D>& Corners : Wanted)
	{
		ACesiumCartographicPolygon* Hole = GetWorld()->SpawnActor<ACesiumCartographicPolygon>();
		if (!Hole) continue;
		TArray<FVector> Points;
		for (const FVector2D& Corner : Corners) Points.Emplace(Corner, 0.0);
		Hole->SetPolygonPoints(ECesiumCoordinateReferenceSystem::LongitudeLatitudeHeight, Points);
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
	bShown = bShow;
	if (Sky) Sky->SetActorHiddenInGame(!bShow);
	// A wonder brings its own picture.
	if (Weather) Weather->SetShown(bShow);
	if (Picture) Picture->bEnabled = bShow;
	if (!Ground) return;
	Ground->SetActorHiddenInGame(!bShow);
	Ground->SuspendUpdate = !bShow;
}

void AZoomiesGlobe::SetCoarseness(double Times)
{
	Coarseness = Times;
	if (Ground) Ground->SetMaximumScreenSpaceError(GroundError * Times);
}

void AZoomiesGlobe::SetHurry(bool bHurry)
{
	bHurrying = bHurry;
	if (!Ground) return;
	Ground->Allowed = bHurry ? 5.0 : 2.0;
	Ground->Share = bHurry ? 0.35 : 0.0;
	// Until the near land is sharp: straight to its fine tiles, where Cesium would first finish every coarser step around
	// them, and few at once, because new tiles stand in line behind all that are on their way already.
	Ground->MaximumSimultaneousTileLoads = Preview && !bNearSharp ? 10 : 40;
	Ground->LoadingDescendantLimit = Preview && !bNearSharp ? 10000 : 20;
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
