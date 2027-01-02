#include "ZoomiesWonder.h"

#include "Components/DirectionalLightComponent.h"
#include "Components/ExponentialHeightFogComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/PostProcessComponent.h"
#include "Components/SceneComponent.h"
#include "Components/SkyAtmosphereComponent.h"
#include "Components/SkyLightComponent.h"
#include "Components/SpotLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Components/VolumetricCloudComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/StaticMesh.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "ZoomiesWonderBook.h"
#include "ZoomiesWork.h"

namespace
{
	constexpr double Budget = 0.003;     // seconds of each frame for building
	constexpr int32 Handful = 250;       // places added at once
	constexpr float SmallestSolid = 40;  // cm; he flies through anything smaller
	constexpr float LandWide = 64000;    // metres, as wide as the sea
	constexpr float Sweep = 24;          // degrees a second

	// Light in the same units as on Earth (see FLook in ZoomiesSky.h), so that he, his laser and all that glows look the same in here.
	constexpr float SunLux = 111000;     // before the air
	constexpr float MoonLux = 9000;      // far more than the real one, for an eye that stays used to the day
	constexpr float CloudBase = 1.5f, CloudDeep = 0.95f, CloudFar = 24; // kilometres
}

AZoomiesWonder::AZoomiesWonder()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Middle"));
	RootComponent->SetMobility(EComponentMobility::Static);
}

void AZoomiesWonder::Build(UZoomiesWonderBook* InBook)
{
	Book = InBook;
	NumParts = Book ? Book->Parts.Num() : 0;
	NextPart = NextPlace = 0;
	if (!Book) return;
	AddWaterAndFire();
	AddAir();
}

float AZoomiesWonder::GetProgress() const
{
	return NumParts > 0 ? static_cast<float>(NextPart) / NumParts : 0.0f;
}

void AZoomiesWonder::Tick(float Seconds)
{
	Super::Tick(Seconds);
	const double Until = FPlatformTime::Seconds() + Budget;
	if (Book && NextPart < NumParts)
	{
		const FZoomiesWork Doing(TEXT("wonder: putting up its parts"));
		while (NextPart < NumParts && AddSome() && FPlatformTime::Seconds() < Until) {}
	}
	if (!bLit) return;
	for (USpotLightComponent* Beam : Beams) Beam->AddRelativeRotation(FRotator(0, Sweep * Seconds, 0));
}

/** Adds the next few places. The return value only keeps the loop above short. */
bool AZoomiesWonder::AddSome()
{
	const FZoomiesWonderPart& From = Book->Parts[NextPart];
	const int32 All = From.Places.Num();
	if (!From.Mesh || All == 0)
	{
		++NextPart;
		NextPlace = 0;
		return true;
	}

	const bool bTinted = From.Tints.Num() == All;
	if (NextPlace == 0)
	{
		float Largest = 0;
		for (const FTransform3f& Place : From.Places) Largest = FMath::Max(Largest, Place.GetScale3D().GetAbsMax());
		const bool bSolid = From.bSolid && From.Mesh->GetBounds().SphereRadius * Largest > SmallestSolid;

		Part = NewObject<UInstancedStaticMeshComponent>(this);
		Part->SetMobility(EComponentMobility::Static);
		Part->SetupAttachment(RootComponent);
		Part->SetStaticMesh(From.Mesh);
		Part->SetCollisionProfileName(bSolid ? UCollisionProfile::BlockAll_ProfileName : UCollisionProfile::NoCollision_ProfileName);
		Part->SetGenerateOverlapEvents(false);
		Part->SetCanEverAffectNavigation(false);
		if (bTinted) Part->SetNumCustomDataFloats(3);
		// Dunes of five metre triangles throw a shade with teeth on their own far side. They only turn dark there, as their light falls off.
		const UMaterialInterface* const Look = From.Mesh->GetMaterial(0);
		if (Look && Look->GetName().Contains(TEXT("_Ground"))) Part->SetCastShadow(false);
		Part->RegisterComponent();
	}

	const int32 Now = FMath::Min(Handful, All - NextPlace);
	TArray<FTransform> Places;
	Places.Reserve(Now);
	for (int32 Index = 0; Index < Now; ++Index) Places.Emplace(From.Places[NextPlace + Index]);
	Part->AddInstances(Places, false, false, false);
	if (bTinted)
	{
		for (int32 Index = NextPlace; Index < NextPlace + Now; ++Index)
		{
			const float Tint[3] = { From.Tints[Index].R, From.Tints[Index].G, From.Tints[Index].B };
			Part->SetCustomData(Index, MakeArrayView(Tint, 3), false);
		}
		Part->MarkRenderInstancesDirty();
	}
	NextPlace += Now;
	if (NextPlace >= All)
	{
		++NextPart;
		NextPlace = 0;
		Part = nullptr;
	}
	return true;
}

void AZoomiesWonder::AddWaterAndFire()
{
	UStaticMesh* Plane = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
	for (const FZoomiesWonderWater& Water : Book->Waters)
	{
		UStaticMeshComponent* Sheet = NewObject<UStaticMeshComponent>(this);
		Sheet->SetMobility(EComponentMobility::Static);
		Sheet->SetupAttachment(RootComponent);
		Sheet->SetStaticMesh(Plane); // one metre across
		Sheet->SetMaterial(0, Water.Look);
		Sheet->SetRelativeLocation(Water.Middle);
		Sheet->SetRelativeScale3D(FVector(Water.Size.X, Water.Size.Y, 1));
		Sheet->SetCollisionProfileName(UCollisionProfile::BlockAll_ProfileName);
		Sheet->ComponentTags.Add(TEXT("Water")); // ZoomiesFlight hovers over what has this tag
		Sheet->SetCastShadow(false);
		Sheet->RegisterComponent();
	}

	// Without this, the empty air under the horizon shows as a dark blue stripe behind the last of the land.
	if (Book->Beyond)
	{
		UStaticMeshComponent* Land = NewObject<UStaticMeshComponent>(this);
		Land->SetMobility(EComponentMobility::Static);
		Land->SetupAttachment(RootComponent);
		Land->SetStaticMesh(Plane);
		Land->SetMaterial(0, Book->Beyond);
		Land->SetRelativeLocation(FVector(0, Book->BeyondFrom > 0 ? Book->BeyondFrom + LandWide * 50 : 0, Book->BeyondHeight));
		Land->SetRelativeScale3D(FVector(LandWide, LandWide, 1));
		Land->SetCollisionProfileName(UCollisionProfile::NoCollision_ProfileName);
		Land->SetCastShadow(false);
		Land->bAffectDistanceFieldLighting = false;
		Land->RegisterComponent();
	}

	if (Book->Fires.IsEmpty() || !Book->FlameMesh) return;
	UInstancedStaticMeshComponent* Flames = NewObject<UInstancedStaticMeshComponent>(this);
	Flames->SetMobility(EComponentMobility::Static);
	Flames->SetupAttachment(RootComponent);
	Flames->SetStaticMesh(Book->FlameMesh);
	if (Book->FlameLook) Flames->SetMaterial(0, Book->FlameLook);
	Flames->SetCollisionProfileName(UCollisionProfile::NoCollision_ProfileName);
	Flames->SetCastShadow(false);
	Flames->RegisterComponent();
	for (const FZoomiesWonderFire& Fire : Book->Fires)
	{
		// Turned by where it stands, so that no two in a row look the same.
		const double Turn = FMath::Fmod(FMath::Abs(Fire.Foot.X) * 0.37, 60.0);
		Flames->AddInstance(FTransform(FRotator(0, Turn, 0), Fire.Foot, FVector(Fire.Wide * 2, Fire.Wide * 2, Fire.Tall)));
	}
}

void AZoomiesWonder::AddAir()
{
	const auto Add = [this]<typename T>(T* Thing)
	{
		Thing->SetMobility(EComponentMobility::Movable);
		Thing->SetupAttachment(RootComponent);
		Thing->SetVisibility(false);
		Thing->RegisterComponent();
		Air.Add(Thing);
		return Thing;
	};

	// The planet's surface is here, not at the world's origin.
	USkyAtmosphereComponent* Sky = NewObject<USkyAtmosphereComponent>(this);
	Sky->TransformMode = ESkyAtmosphereTransformMode::PlanetTopAtComponentTransform;
	Add(Sky);

	// At night this is the moon. It lights the sky as the sun would.
	const bool bNight = Book->bNight;
	const float Lux = bNight ? MoonLux : SunLux;
	// The books count light in units of their own. This makes lux, candelas and brightnesses of them.
	const float Real = Lux / FMath::Max(Book->Lux, 0.01f);
	const float Height = FMath::Max(0.05f, static_cast<float>(-Book->Sun.Vector().Z)); // of the sun: 1 overhead
	// The air reddens a low sun by itself, so the lower it stands, the whiter it is before the air. Otherwise marble looks like butter.
	const float Low = bNight ? 0 : FMath::Clamp((0.6f - Height) / 0.4f, 0.0f, 1.0f);
	const FLinearColor Golden = FMath::Lerp(FLinearColor(1, 0.93f, 0.84f), FLinearColor(0.90f, 0.95f, 1), Low);
	UDirectionalLightComponent* Sun = NewObject<UDirectionalLightComponent>(this);
	Sun->SetRelativeRotation(Book->Sun);
	Sun->SetIntensity(Lux);
	Sun->SetLightColor(bNight ? Book->SunTint : FMath::Lerp(Golden, Book->SunTint, 0.12f * (1 - Low)));
	Sun->bAtmosphereSunLight = true;
	Sun->LightSourceAngle = 0.6f;
	Sun->ContactShadowLength = 0.02f;
	Add(Sun);

	// Lumen brings the light from the ground near by; the lower half stands for the land beyond.
	const float Below = 1150 * Lux / SunLux * Height / 0.6f;
	USkyLightComponent* Ambient = NewObject<USkyLightComponent>(this);
	Ambient->bRealTimeCapture = true;
	Ambient->SetIntensity(1.25f);
	Ambient->SetLightColor(FLinearColor(1, 0.95f, 0.88f));
	Ambient->bLowerHemisphereIsBlack = true;
	Ambient->SetLowerHemisphereColor(FLinearColor(Below, Below * 0.90f, Below * 0.74f));
	Add(Ambient);

	UExponentialHeightFogComponent* Fog = NewObject<UExponentialHeightFogComponent>(this);
	Fog->FogDensity = Book->HazeDensity;
	Fog->FogHeightFalloff = 0.06f;
	Fog->FogInscatteringLuminance = Book->Haze * Real;
	Fog->bEnableVolumetricFog = bNight || Book->Lamps.ContainsByPredicate([](const FZoomiesWonderLamp& Lamp) { return Lamp.bSweeps; }); // for beams of light
	Add(Fog);

	// The Earth's own clouds, from the plugin ZoomiesSky. Without it the sky is clear.
	if (UMaterialInterface* const Material = LoadObject<UMaterialInterface>(nullptr, TEXT("/ZoomiesSky/Clouds/M_Clouds.M_Clouds"), nullptr, LOAD_NoWarn | LOAD_Quiet))
	{
		UMaterialInstanceDynamic* const Stuff = UMaterialInstanceDynamic::Create(Material, this);
		const TPair<const TCHAR*, float> Numbers[] = { { TEXT("Share"), 0.3f }, { TEXT("Deep"), CloudDeep * 1000 }, { TEXT("Bite"), 1.1f }, { TEXT("Edge"), 3.0f }, { TEXT("Thick"), 0.022f },
			{ TEXT("Murk"), 2.0f }, { TEXT("Frill"), 0.28f }, { TEXT("Bright"), 1.0f }, { TEXT("SkyShare"), 1.0f }, { TEXT("Taps"), 2.0f }, { TEXT("Presence"), 1.0f }, { TEXT("Far"), CloudFar * 1000 } };
		for (const TPair<const TCHAR*, float>& Number : Numbers) Stuff->SetScalarParameterValue(Number.Key, Number.Value);
		const float Glow = Below * 2.6f;
		Stuff->SetVectorParameterValue(TEXT("GroundGlow"), FLinearColor(Glow, Glow * 0.90f, Glow * 0.74f));
		// The same gap in them that he falls through on Earth, so that the sun comes through.
		Stuff->SetVectorParameterValue(TEXT("Shift"), FLinearColor(166400, 156200, 0, 0));
		Clouds = NewObject<UVolumetricCloudComponent>(this);
		Clouds->SetMaterial(Stuff);
		Clouds->TracingMaxDistanceMode = EVolumetricCloudTracingMaxDistanceMode::DistanceFromPointOfView;
		Clouds->TracingStartMaxDistance = 400;
		Clouds->TracingMaxDistance = CloudFar;
		Clouds->StopTracingTransmittanceThreshold = 0.02f;
		Clouds->LayerBottomAltitude = CloudBase;
		Clouds->LayerHeight = CloudDeep;
		Clouds->ViewSampleCountScale = 0.9f;
		Clouds->SetVisibility(false);
		Clouds->SetupAttachment(RootComponent);
		Clouds->RegisterComponent();
	}

	for (const FZoomiesWonderLamp& Lamp : Book->Lamps)
	{
		UPointLightComponent* Light = Lamp.bSweeps ? NewObject<USpotLightComponent>(this) : NewObject<UPointLightComponent>(this);
		Light->SetIntensityUnits(ELightUnits::Candelas);
		Light->SetIntensity(Lamp.Candelas * Real);
		Light->SetLightColor(Lamp.Color);
		Light->SetAttenuationRadius(Lamp.Reach);
		Light->SetCastShadows(Lamp.bShadows);
		Light->SetRelativeLocation(Lamp.At);
		if (USpotLightComponent* Beam = Cast<USpotLightComponent>(Light))
		{
			Beam->SetRelativeRotation(FRotator(-3, 0, 0));
			Beam->SetInnerConeAngle(2.5f);
			Beam->SetOuterConeAngle(5);
			Beam->VolumetricScatteringIntensity = 6;
			Beams.Add(Beam);
		}
		Add(Light);
		if (Lamp.bSweeps && Book->BeamMesh)
		{
			UStaticMeshComponent* Shaft = NewObject<UStaticMeshComponent>(this);
			Shaft->SetMobility(EComponentMobility::Movable);
			Shaft->SetupAttachment(Light);
			Shaft->SetRelativeRotation(FRotator(0, -90, 0)); // it lies along Y, light shines along X
			Shaft->SetStaticMesh(Book->BeamMesh);
			if (Book->BeamLook) Shaft->SetMaterial(0, Book->BeamLook);
			Shaft->SetCollisionProfileName(UCollisionProfile::NoCollision_ProfileName);
			Shaft->SetCastShadow(false);
			Shaft->RegisterComponent();
		}
	}

	Picture = NewObject<UPostProcessComponent>(this);
	Picture->SetupAttachment(RootComponent);
	Picture->bUnbound = true;
	Picture->bEnabled = false;
	Picture->Priority = 10; // over the Earth's own
	// As outdoors on Earth; a low sun gives less light, which the eye gets used to.
	const float Dimmer = bNight ? 0 : FMath::Clamp(FMath::Log2(Height / 0.6f), -2.5f, 0.0f);
	FPostProcessSettings& Look = Picture->Settings;
#define ZOOMIES_GIVE(Name, To) { Look.bOverride_##Name = true; Look.Name = To; }
	ZOOMIES_GIVE(AutoExposureMinBrightness, bNight ? 11.6f : 13.2f + Dimmer)
	ZOOMIES_GIVE(AutoExposureMaxBrightness, bNight ? 12.6f : 13.9f + Dimmer * 0.5f)
	ZOOMIES_GIVE(AutoExposureBias, 0.1f)
	ZOOMIES_GIVE(LocalExposureHighlightContrastScale, 0.8f)
	ZOOMIES_GIVE(LocalExposureShadowContrastScale, 0.55f)
	ZOOMIES_GIVE(BloomIntensity, 0.5f)
	ZOOMIES_GIVE(LensFlareIntensity, 0.0f)
	ZOOMIES_GIVE(VignetteIntensity, 0.3f)
	ZOOMIES_GIVE(WhiteTemp, 6800.0f - 900 * Low)
	ZOOMIES_GIVE(ColorSaturation, FVector4(1, 1, 1, 1.0))
	ZOOMIES_GIVE(ColorContrast, FVector4(1, 1, 1, 1.07))
	ZOOMIES_GIVE(FilmSlope, 0.88f)
	ZOOMIES_GIVE(FilmToe, 0.55f)
	ZOOMIES_GIVE(FilmShoulder, 0.26f)
#undef ZOOMIES_GIVE
	Picture->RegisterComponent();
}

void AZoomiesWonder::SetLit(bool bOn)
{
	bLit = bOn;
	for (USceneComponent* Thing : Air) Thing->SetVisibility(bOn);
	if (Picture) Picture->bEnabled = bOn;
	static const IConsoleVariable* const Rich = IConsoleManager::Get().FindConsoleVariable(TEXT("zoomies.Sky"));
	if (Clouds) Clouds->SetVisibility(bOn && (!Rich || Rich->GetInt() > 0));
}
