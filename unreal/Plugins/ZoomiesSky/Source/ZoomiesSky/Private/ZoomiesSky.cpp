#include "ZoomiesSky.h"

#include "Camera/PlayerCameraManager.h"
#include "Components/DirectionalLightComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/VolumetricCloudComponent.h"
#include "Engine/HitResult.h"
#include "Engine/PostProcessVolume.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Modules/ModuleManager.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesStage.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, ZoomiesSky)

namespace ZoomiesSkyParts
{
	TAutoConsoleVariable<int32> Richness(TEXT("zoomies.Sky"), 2,
		TEXT("How rich the sky may be: 0 no clouds, 1 plain, 2 normal, 3 rich. ZoomiesPace sets it with every look."));

	/** What each step of zoomies.Sky buys. */
	struct FRich
	{
		float Steps;  // the most along a line of sight, times Unreal's own 96
		float Whole;  // kilometres through the clouds that get all of them. Shorter ways get fewer, but as close together
		float Taps;   // looks towards the sun from each step
		float Far;    // kilometres
		float Shadow; // sharpness of the shadows on the land, times 512 pixels
		bool bMirrored; // seen in windows and water
		bool bShafts;
	};
	constexpr FRich Riches[] =
	{
		{ 0.6f, 4.5f, 2.0f, 24.0f, 0.5f, false, false },
		{ 0.65f, 4.5f, 2.0f, 24.0f, 0.75f, false, false },
		{ 1.15f, 4.0f, 3.0f, 32.0f, 1.0f, true, false },
		{ 2.3f, 5.0f, 4.0f, 45.0f, 2.0f, true, true },
	};

	/** Metres after which the clouds' pictures begin again. The same number stands in zoomiessky_setup.py. */
	constexpr double Period = 208000.0;
	/** Metres above the ellipsoid between which the clouds go. Further up their pictures would be seen to repeat. */
	constexpr double FadeFrom = 22000.0, FadeTo = 50000.0;
	/** Metres a second, east and south. */
	const FVector2D Wind(7.0, 2.5);
	/** Where in the clouds' picture he lands, in metres: a wide gap, open to the afternoon sun in the west, with heaps around it. From Tools/gap.py. */
	const FVector2D Gap(166400.0, 156200.0);

	double Wrapped(double Value) { return Value - Period * FMath::FloorToDouble(Value / Period); }

	FAutoConsoleCommandWithWorldAndArgs Trying(TEXT("zoomies.SkyTry"), TEXT("Tries another number for the look of the sky: zoomies.SkyTry Share 0.5"),
		FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Words, UWorld* World)
		{
			if (!World) return;
			for (TActorIterator<AZoomiesSky> One(World); One; ++One)
				for (int32 At = 0; At + 1 < Words.Num(); At += 2) One->Try(Words[At], FCString::Atof(*Words[At + 1]));
		}));
}

using namespace ZoomiesSkyParts;

AZoomiesSky* AZoomiesSky::Make(UWorld* World, UDirectionalLightComponent* Sun, USkyLightComponent* Dome, USkyAtmosphereComponent* Air)
{
	if (!World || !Sun || !Dome || !Air || FParse::Param(FCommandLine::Get(), TEXT("NoSky"))) return nullptr;
	AZoomiesSky* Made = World->SpawnActor<AZoomiesSky>();
	if (!Made) return nullptr;
	Made->Sun = Sun;
	Made->Dome = Dome;
	Made->Air = Air;
	Made->Dress();
	return Made;
}

AZoomiesSky::AZoomiesSky()
{
	PrimaryActorTick.bCanEverTick = true;
	// After the camera has moved.
	PrimaryActorTick.TickGroup = TG_PostUpdateWork;
	SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Root")));

	Fill = CreateDefaultSubobject<UDirectionalLightComponent>(TEXT("Fill"));
	Fill->SetupAttachment(RootComponent);
	Fill->SetMobility(EComponentMobility::Movable);
	Fill->SetCastShadows(false);
	Fill->bAtmosphereSunLight = false;
	Fill->SpecularScale = 0.0f;
	Fill->Intensity = 0.0f;
	Fill->bAffectsWorld = true;
	Fill->ForwardShadingPriority = -1;

	Clouds = CreateDefaultSubobject<UVolumetricCloudComponent>(TEXT("Clouds"));
	Clouds->SetupAttachment(RootComponent);
	Clouds->SetVisibility(false);
}

void AZoomiesSky::Dress()
{
	Earth = UZoomiesEarth::Get(this);
	if (Earth) Earth->OnOriginMoved.AddUObject(this, &AZoomiesSky::FollowOrigin);

	Picture = GetWorld()->SpawnActor<APostProcessVolume>();
	Picture->bUnbound = true;

	if (UMaterialInterface* const Material = LoadObject<UMaterialInterface>(nullptr, TEXT("/ZoomiesSky/Clouds/M_Clouds.M_Clouds")))
	{
		Stuff = UMaterialInstanceDynamic::Create(Material, this);
		Clouds->SetMaterial(Stuff);
		// Measured from the eye, or the tops of clouds far away would be cut off.
		Clouds->TracingMaxDistanceMode = EVolumetricCloudTracingMaxDistanceMode::DistanceFromPointOfView;
		Clouds->TracingStartMaxDistance = 400.0f;
		Clouds->StopTracingTransmittanceThreshold = 0.02f;
	}
	else
	{
		UE_LOG(LogZoomies, Warning, TEXT("Sky: there is no material for the clouds. zoomiessky_setup.py makes it."));
	}
	Finish();
}

void AZoomiesSky::Finish()
{
	if (!Sun || !Dome || !Air || !Picture) return;

	Sun->SetLightColor(FLinearColor(Look.SunRed, Look.SunGreen, Look.SunBlue));
	Sun->SetCascadeDistributionExponent(3.0f);
	Sun->ContactShadowLength = 0.02f;
	Sun->ForwardShadingPriority = 1;
	Sun->CloudShadowStrength = Look.Shadow;
	Sun->CloudShadowOnSurfaceStrength = Shading;
	Sun->CloudShadowOnAtmosphereStrength = 0.0f;
	Sun->CloudShadowRaySampleCountScale = 0.6f;
	Sun->MarkRenderStateDirty();

	Dome->SetIntensity(bBounces ? Look.LumenSkyLight : Look.SkyLight);
	Dome->SetLightColor(FLinearColor(Look.SkyRed, Look.SkyGreen, Look.SkyBlue));
	// Not a share of the sky, but as bright as the real thing. A quarter, as it was once, is as good as black.
	const float Below = Look.Ground * (bBounces ? 0.35f : 1.0f);
	Dome->bLowerHemisphereIsBlack = true;
	Dome->SetLowerHemisphereColor(FLinearColor(Below, Below * 0.90f, Below * 0.74f));

	Fill->SetIntensity(bBounces || Rich <= 0 ? 0.0f : Look.Fill);
	Fill->SetLightColor(FLinearColor(1.0f, 0.90f, 0.76f));

	Air->SetMieScatteringScale(Look.Haze);
	Air->SetMieAnisotropy(Look.HazeAhead);
	Air->SetRayleighScatteringScale(Look.Blue);
	// The sky is blue whatever the sun's colour: what a warm sun would take from it is given back here.
	Air->SetSkyAndAerialPerspectiveLuminanceFactor(FLinearColor(1.0f / Look.SunRed, 1.0f / Look.SunGreen, 1.0f / Look.SunBlue));
	// Seen from space the air has too few samples for its thin edge, and shows rings of dots.
	Air->TraceSampleCountScale = 4.0f;
	Air->MarkRenderStateDirty();

	FPostProcessSettings& Set = Picture->Settings;
#define ZOOMIES_GIVE(Name, To) { Set.bOverride_##Name = true; Set.Name = To; }
	// The sun is as bright as the real one. Grass and asphalt in it want about 14; less, and land turns white.
	ZOOMIES_GIVE(AutoExposureMinBrightness, Look.Darkest)
	ZOOMIES_GIVE(AutoExposureMaxBrightness, Look.Brightest)
	ZOOMIES_GIVE(AutoExposureBias, Look.Bias)
	ZOOMIES_GIVE(LocalExposureHighlightContrastScale, Look.High)
	ZOOMIES_GIVE(LocalExposureShadowContrastScale, bBounces ? Look.LumenLow : Look.Low)
	ZOOMIES_GIVE(BloomIntensity, Look.Bloom)
	ZOOMIES_GIVE(LensFlareIntensity, 0.0f)
	ZOOMIES_GIVE(VignetteIntensity, Look.Vignette)
	ZOOMIES_GIVE(WhiteTemp, Look.Warmth)
	ZOOMIES_GIVE(ColorSaturation, FVector4(1.0, 1.0, 1.0, Look.Colour))
	ZOOMIES_GIVE(ColorContrast, FVector4(1.0, 1.0, 1.0, Look.Contrast))
	ZOOMIES_GIVE(FilmSlope, Look.Slope)
	ZOOMIES_GIVE(FilmToe, Look.Toe)
	ZOOMIES_GIVE(FilmShoulder, Look.Shoulder)
#undef ZOOMIES_GIVE

	if (Stuff)
	{
		Stuff->SetScalarParameterValue(TEXT("Share"), Look.Share);
		Stuff->SetScalarParameterValue(TEXT("Deep"), Look.Deep);
		Stuff->SetScalarParameterValue(TEXT("Bite"), Look.Bite);
		Stuff->SetScalarParameterValue(TEXT("Edge"), Look.Edge);
		Stuff->SetScalarParameterValue(TEXT("Thick"), Look.Thick);
		Stuff->SetScalarParameterValue(TEXT("Murk"), Look.Murk);
		Stuff->SetScalarParameterValue(TEXT("Frill"), Look.Frill);
		Stuff->SetScalarParameterValue(TEXT("Bright"), Look.Bright);
		Stuff->SetScalarParameterValue(TEXT("SkyShare"), Look.CloudSky);
		Stuff->SetVectorParameterValue(TEXT("GroundGlow"), FLinearColor(Look.CloudGround, Look.CloudGround * 0.90f, Look.CloudGround * 0.74f));
	}
	Clouds->SetLayerHeight(Look.Deep * 0.001f);
	Sees = 0.0;
	SetClouds();
}

/** Everything about the clouds that follows from how rich they may be and whether they can be seen. */
void AZoomiesSky::SetClouds()
{
	const FRich& Now = Riches[FMath::Clamp(Rich, 0, 3)];
	const bool bThere = bShown && Stuff && Rich > 0 && Presence > 0.0f;
	if (Clouds->IsVisible() != bThere) Clouds->SetVisibility(bThere);
	Clouds->SetViewSampleCountScale(Now.Steps);
	if (IConsoleVariable* const Whole = IConsoleManager::Get().FindConsoleVariable(TEXT("r.VolumetricCloud.DistanceToSampleMaxCount"))) Whole->Set(Now.Whole, ECVF_SetByCode);
	// Where something near stands or stood in front of the clouds, Unreal takes one of its points for four, which shows as squares. Without this it blends.
	if (IConsoleVariable* const Squares = IConsoleManager::Get().FindConsoleVariable(TEXT("r.VolumetricRenderTarget.MinimumDistanceKmToDisableDisoclusion"))) Squares->Set(0.0f, ECVF_SetByCode);
	Clouds->SetVisibleInRealTimeSkyCaptures(Now.bMirrored);
	if (Stuff) Stuff->SetScalarParameterValue(TEXT("Taps"), Now.Taps);
	if (!Sun) return;
	if (Sun->bCastCloudShadows != bThere || Sun->CloudShadowMapResolutionScale != Now.Shadow || Sun->bEnableLightShaftBloom != Now.bShafts)
	{
		Sun->bCastCloudShadows = bThere;
		Sun->CloudShadowMapResolutionScale = Now.Shadow;
		Sun->bEnableLightShaftBloom = Now.bShafts;
		Sun->BloomScale = 0.06f;
		Sun->BloomThreshold = 0.0f;
		Sun->MarkRenderStateDirty();
	}
}

void AZoomiesSky::EndPlay(const EEndPlayReason::Type Reason)
{
	if (Earth) Earth->OnOriginMoved.RemoveAll(this);
	Super::EndPlay(Reason);
}

/**
 * Unreal draws every fourth point of the clouds in a frame and fills in the rest from the frames before. In a tumbling fall those don't fit:
 * whatever turns into view, or comes out from behind his arms, is in squares. While the view turns fast it does without them, and the clouds are soft.
 */
void AZoomiesSky::Whirl(float Seconds)
{
	const APlayerController* const Player = GetWorld()->GetFirstPlayerController();
	if (!Player || !Player->PlayerCameraManager || Seconds <= 0.0f) return;
	const FQuat Now = Player->PlayerCameraManager->GetCameraRotation().Quaternion();
	const double Turn = Now.AngularDistance(Looks) / Seconds; // radians a second
	Looks = Now;
	const UZoomiesStage* const Stage = UZoomiesStage::Get(this);
	const bool bFall = Stage && Stage->GetStage() == EZoomiesStage::Fall;
	// His hands right before the eye would get dark dashes from the fine shade where things touch.
	const float Touch = bFall ? 0.0f : 0.02f;
	if (Sun->ContactShadowLength != Touch)
	{
		Sun->ContactShadowLength = Touch;
		Sun->MarkRenderStateDirty();
	}
	// And each move of his arms would leave squares in the clouds behind them.
	Whirls = bFall || Turn > 0.6 ? 0.25f : Whirls - Seconds;
	const float Least = Whirls > 0.0f ? 100000.0f : 0.0f;
	static IConsoleVariable* const Before = IConsoleManager::Get().FindConsoleVariable(TEXT("r.VolumetricRenderTarget.MinimumDistanceKmToEnableReprojection"));
	if (Before && Before->GetFloat() != Least) Before->Set(Least, ECVF_SetByCode);
}

FVector AZoomiesSky::Eye() const
{
	const APlayerController* const Player = GetWorld()->GetFirstPlayerController();
	return Player && Player->PlayerCameraManager ? Player->PlayerCameraManager->GetCameraLocation() : FVector::ZeroVector;
}

void AZoomiesSky::FollowOrigin(const FTransform& OldToNew)
{
	// The same cloud must stay where the player sees it.
	const FVector Now = Eye(), Then = OldToNew.InverseTransformPosition(Now);
	Shift += FVector2D(Then - Now) * 0.01;
	Shift = FVector2D(Wrapped(Shift.X), Wrapped(Shift.Y));
}

void AZoomiesSky::Gather(double Lon, double Lat)
{
	Middle = FVector2D(Lon, Lat);
}

void AZoomiesSky::SetGround(double Height)
{
	Ground = Height;
	if (Presence <= 0.0f) Floor = Height;
}

void AZoomiesSky::SetShown(bool bShow)
{
	bShown = bShow;
	SetActorHiddenInGame(!bShow);
	if (Picture) Picture->bEnabled = bShow;
	SetClouds();
}

void AZoomiesSky::Try(const FString& Name, float Value)
{
	const TPair<const TCHAR*, float*> Names[] = {
#define ZOOMIES_NAME(One) { TEXT(#One), &Look.One }
		ZOOMIES_NAME(SunRed), ZOOMIES_NAME(SunGreen), ZOOMIES_NAME(SunBlue), ZOOMIES_NAME(SkyLight), ZOOMIES_NAME(LumenSkyLight), ZOOMIES_NAME(LumenLow), ZOOMIES_NAME(SkyRed), ZOOMIES_NAME(SkyGreen), ZOOMIES_NAME(SkyBlue),
		ZOOMIES_NAME(Ground), ZOOMIES_NAME(Fill), ZOOMIES_NAME(Haze), ZOOMIES_NAME(HazeAhead), ZOOMIES_NAME(Blue),
		ZOOMIES_NAME(Share), ZOOMIES_NAME(Base), ZOOMIES_NAME(Deep), ZOOMIES_NAME(Bite), ZOOMIES_NAME(Edge), ZOOMIES_NAME(Thick), ZOOMIES_NAME(Murk), ZOOMIES_NAME(Frill), ZOOMIES_NAME(Bright),
		ZOOMIES_NAME(CloudSky), ZOOMIES_NAME(CloudGround), ZOOMIES_NAME(Shadow), ZOOMIES_NAME(Shade), ZOOMIES_NAME(Darkest), ZOOMIES_NAME(Brightest), ZOOMIES_NAME(Bias),
		ZOOMIES_NAME(Bloom), ZOOMIES_NAME(Vignette), ZOOMIES_NAME(Warmth), ZOOMIES_NAME(Colour), ZOOMIES_NAME(Contrast), ZOOMIES_NAME(Shoulder), ZOOMIES_NAME(Toe),
		ZOOMIES_NAME(Slope), ZOOMIES_NAME(High), ZOOMIES_NAME(Low),
#undef ZOOMIES_NAME
	};
	if (Name == TEXT("Again")) // back to how it was made
	{
		Look = FLook();
		Finish();
		return;
	}
	FString All;
	for (const TPair<const TCHAR*, float*>& One : Names)
	{
		if (Name == One.Key)
		{
			*One.Value = Value;
			Finish();
			return;
		}
		All += FString::Printf(TEXT(" %s=%g"), One.Key, *One.Value);
	}
	UE_LOG(LogZoomies, Warning, TEXT("Sky: no %s, only%s"), *Name, *All);
}

void AZoomiesSky::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if (!Earth || !Sun || !bShown) return;

	static const IConsoleVariable* const Lumen = IConsoleManager::Get().FindConsoleVariable(TEXT("r.Lumen.DiffuseIndirect.Allow"));
	const int32 Wanted = FMath::Clamp(Richness.GetValueOnGameThread(), 0, 3);
	const bool bBounce = Lumen && Lumen->GetInt() != 0;
	if (Wanted != Rich || bBounce != bBounces)
	{
		Rich = Wanted;
		bBounces = bBounce;
		Finish();
	}

	Whirl(Seconds);
	const FVector At = Eye();
	const double Height = Earth->WorldToGeo(At).Height;
	const float Before = Presence;
	Presence = 1.0f - static_cast<float>(FMath::SmoothStep(FadeFrom, FadeTo, Height));
	if (Presence <= 0.0f)
	{
		// Nobody sees them now, so they can gather anew around the place where he will land.
		const FVector Spot = Earth->GeoToWorld(Middle.X, Middle.Y, 0.0) * 0.01;
		Shift = FVector2D(Wrapped(Gap.X - Spot.X), Wrapped(Gap.Y - Spot.Y));
		Floor = Ground;
	}
	else
	{
		Shift = FVector2D(Wrapped(Shift.X - Wind.X * Seconds), Wrapped(Shift.Y - Wind.Y * Seconds));
		// Their insides boil slowly upwards. The number repeats with the finest picture.
		Rising = FMath::Fmod(Rising + 1.5 * Seconds, 2600.0);
		// On a long flight the land rises and falls, and the clouds follow it so slowly that nobody sees it.
		if ((Looked += Seconds) > 2.0)
		{
			Looked = 0.0;
			FHitResult Hit;
			if (Height < 8000.0 && Earth->FindGround(At, Hit)) Ground = FMath::Max(0.0, Earth->WorldToGeo(Hit.ImpactPoint).Height);
			Floor = FMath::FInterpConstantTo(Floor, Ground, 2.0, 6.0);
		}
	}
	if ((Before > 0.0f) != (Presence > 0.0f)) SetClouds();

	// Under a cloud it would look like dusk, but from high up only the full shade still draws the clouds on the land.
	// In steps, because Unreal makes the sun's object anew each time.
	const float Aloft = static_cast<float>(FMath::SmoothStep(200.0, 1200.0, Height - Ground));
	const float Full = FMath::Lerp(Look.Shade, 1.0f, Aloft);
	Shading = FMath::FInterpConstantTo(Shading, Full, static_cast<float>(Seconds), 0.25f);
	const float Off = FMath::Abs(Shading - Sun->CloudShadowOnSurfaceStrength);
	const bool bSettled = Shading == Full && (Aloft <= 0.0f || Aloft >= 1.0f);
	if (Off >= 0.05f || (bSettled && Off > 0.0f))
	{
		Sun->CloudShadowOnSurfaceStrength = Shading;
		Sun->MarkRenderStateDirty();
	}
	if (Rich > 0 && Stuff && Presence > 0.0f)
	{
		Stuff->SetVectorParameterValue(TEXT("Shift"), FLinearColor(static_cast<float>(Shift.X), static_cast<float>(Shift.Y), static_cast<float>(Rising), 0.0f));
		Stuff->SetScalarParameterValue(TEXT("Presence"), Presence);
		// From high up they are all far away. In steps, because Unreal makes the clouds' object anew each time.
		const double Far = FMath::Pow(1.2, FMath::RoundToDouble(FMath::LogX(1.2, Riches[Rich].Far + 5.0 * FMath::Max(0.0, Height - 3000.0) * 0.001)));
		if (!FMath::IsNearlyEqual(Far, Sees, 0.01))
		{
			Sees = Far;
			Clouds->SetTracingMaxDistance(static_cast<float>(Far));
			Stuff->SetScalarParameterValue(TEXT("Far"), static_cast<float>(Far * 1000.0));
			// Near the ground the shadows on it are seen from close by, from high up they have to reach further.
			Sun->CloudShadowExtent = static_cast<float>(FMath::Max(10.0, Far * 0.6 - 9.0));
			Sun->MarkRenderStateDirty();
		}
		const float Bottom = static_cast<float>((Floor + Look.Base) * 0.001);
		if (!FMath::IsNearlyEqual(Clouds->LayerBottomAltitude, Bottom, 0.004f)) Clouds->SetLayerBottomAltitude(Bottom);
	}

	// Sunlit walls and ground throw their light back towards the sun, a little upwards.
	const FVector Up = Earth->UpAt(At), Falls = Sun->GetForwardVector();
	const FVector Back = (-FVector::VectorPlaneProject(Falls, Up).GetSafeNormal() + Up * 0.25).GetSafeNormal();
	if (!Back.IsNearlyZero() && FVector::DotProduct(Back, Fill->GetForwardVector()) < 0.99999) Fill->SetWorldRotation(Back.Rotation());
}
