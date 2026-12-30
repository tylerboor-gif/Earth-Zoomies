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
#include "Engine/CollisionProfile.h"
#include "Engine/StaticMesh.h"
#include "HAL/PlatformTime.h"
#include "Materials/MaterialInterface.h"
#include "ZoomiesWonderBook.h"

namespace
{
	constexpr double Budget = 0.003;     // seconds of each frame for building
	constexpr int32 Handful = 250;       // places added at once
	constexpr float SmallestSolid = 40;  // cm; he flies through anything smaller
	constexpr float Sweep = 24;          // degrees a second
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
	while (Book && NextPart < NumParts && AddSome() && FPlatformTime::Seconds() < Until) {}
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

	// At night this is the moon. It lights the sky as the sun would, and the picture settings below make that dark.
	UDirectionalLightComponent* Sun = NewObject<UDirectionalLightComponent>(this);
	Sun->SetRelativeRotation(Book->Sun);
	Sun->SetIntensity(Book->Lux);
	Sun->SetLightColor(Book->SunTint);
	Sun->bAtmosphereSunLight = true;
	Sun->LightSourceAngle = 0.6f;
	Add(Sun);

	USkyLightComponent* Ambient = NewObject<USkyLightComponent>(this);
	Ambient->bRealTimeCapture = true;
	Add(Ambient);

	UExponentialHeightFogComponent* Fog = NewObject<UExponentialHeightFogComponent>(this);
	Fog->FogDensity = Book->HazeDensity;
	Fog->FogHeightFalloff = 0.06f;
	Fog->FogInscatteringLuminance = Book->Haze;
	Fog->bEnableVolumetricFog = true;
	Add(Fog);

	for (const FZoomiesWonderLamp& Lamp : Book->Lamps)
	{
		UPointLightComponent* Light = Lamp.bSweeps ? NewObject<USpotLightComponent>(this) : NewObject<UPointLightComponent>(this);
		Light->SetIntensityUnits(ELightUnits::Candelas);
		Light->SetIntensity(Lamp.Candelas);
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
	}

	Picture = NewObject<UPostProcessComponent>(this);
	Picture->SetupAttachment(RootComponent);
	Picture->bUnbound = true;
	Picture->bEnabled = false;
	Picture->Priority = 10; // over the Earth's own
	FPostProcessSettings& Look = Picture->Settings;
	Look.bOverride_AutoExposureMinBrightness = Look.bOverride_AutoExposureMaxBrightness = Look.bOverride_AutoExposureBias = Look.bOverride_BloomIntensity = true;
	Look.AutoExposureMinBrightness = Book->bNight ? -1.0f : 1.0f;
	Look.AutoExposureMaxBrightness = Book->bNight ? 2.0f : 5.0f;
	Look.AutoExposureBias = Book->bNight ? -1.3f : 0.3f;
	Look.BloomIntensity = 0.6f;
	Picture->RegisterComponent();
}

void AZoomiesWonder::SetLit(bool bOn)
{
	bLit = bOn;
	for (USceneComponent* Thing : Air) Thing->SetVisibility(bOn);
	if (Picture) Picture->bEnabled = bOn;
}
