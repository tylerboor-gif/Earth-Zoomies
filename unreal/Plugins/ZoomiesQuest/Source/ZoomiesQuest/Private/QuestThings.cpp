#include "QuestThings.h"

#include "Camera/PlayerCameraManager.h"
#include "Components/PointLightComponent.h"
#include "Components/SceneComponent.h"
#include "Components/SphereComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "ProceduralMeshComponent.h"
#include "ZoomiesCoreLog.h"

namespace
{
	const FLinearColor Gold(1.0f, 0.46f, 0.05f);
	const FLinearColor Bronze(0.72f, 0.42f, 0.16f);
	const FLinearColor Red(1.0f, 0.06f, 0.02f);
	const FLinearColor Lightning(0.72f, 0.80f, 1.0f);
	constexpr double HoopModel = 10;     // metres; the rings are scaled from this radius
	constexpr double PrizeWall = 7;      // metres
	constexpr double BurstSeconds = 0.7;

	/** A shaft of light is for finding a place from afar: close by it would only be in the way. */
	float ShaftFrom(const FVector& Eye, const USceneComponent* Shaft)
	{
		return static_cast<float>(FMath::Clamp((FVector::Dist2D(Eye, Shaft->GetComponentLocation()) - 2500) / 8000, 0.0, 1.0));
	}

	UPointLightComponent* AddLight(AActor* To, USceneComponent* On, const FLinearColor& Color, float Candelas, float Reach)
	{
		UPointLightComponent* Light = NewObject<UPointLightComponent>(To);
		Light->SetMobility(EComponentMobility::Movable);
		Light->SetupAttachment(On);
		Light->SetIntensityUnits(ELightUnits::Candelas);
		Light->SetIntensity(Candelas);
		Light->SetLightColor(Color);
		Light->SetAttenuationRadius(Reach);
		Light->SetCastShadows(false);
		Light->RegisterComponent();
		return Light;
	}

	USceneComponent* AddRoot(AActor* To)
	{
		USceneComponent* Root = To->CreateDefaultSubobject<USceneComponent>(TEXT("Middle"));
		Root->SetMobility(EComponentMobility::Movable);
		return Root;
	}
}

void QuestLook::Fill(UProceduralMeshComponent* Mesh, const zquest::Mesh& Shape)
{
	const int32 Count = static_cast<int32>(Shape.at.size());
	TArray<FVector> Points, Normals;
	TArray<FVector2D> UVs;
	TArray<FLinearColor> Colors;
	Points.Reserve(Count);
	Normals.Reserve(Count);
	UVs.Reserve(Count);
	Colors.Reserve(Count);
	for (int32 Index = 0; Index < Count; ++Index)
	{
		Points.Add(Cm(Shape.at[Index]));
		Normals.Add(Way(Shape.normal[Index]));
		UVs.Emplace(Shape.u[Index], Shape.v[Index]);
		Colors.Emplace(Shape.shade[Index], Shape.shade[Index], Shape.shade[Index]);
	}
	TArray<int32> Corners(Shape.corners.data(), static_cast<int32>(Shape.corners.size()));
	Mesh->CreateMeshSection_LinearColor(0, Points, Corners, Normals, UVs, Colors, TArray<FProcMeshTangent>(), /*bCreateCollision=*/false, /*bSRGBConversion=*/false);
}

QuestLook::FPart QuestLook::Add(AActor* To, const zquest::Mesh& Shape, const TCHAR* Material, const FLinearColor& Color, float Strength, USceneComponent* On)
{
	FPart Part;
	Part.Mesh = NewObject<UProceduralMeshComponent>(To);
	Part.Mesh->SetMobility(EComponentMobility::Movable);
	Part.Mesh->SetupAttachment(On ? On : To->GetRootComponent());
	Part.Mesh->SetCollisionProfileName(UCollisionProfile::NoCollision_ProfileName);
	Part.Mesh->SetCanEverAffectNavigation(false);
	Part.Mesh->SetCastShadow(false);
	Part.Mesh->RegisterComponent();
	Fill(Part.Mesh, Shape);

	const FString Path = FString::Printf(TEXT("/ZoomiesQuest/Materials/M_Quest_%s.M_Quest_%s"), Material, Material);
	if (UMaterialInterface* Parent = LoadObject<UMaterialInterface>(nullptr, *Path))
	{
		Part.Look = UMaterialInstanceDynamic::Create(Parent, To);
		Part.Mesh->SetMaterial(0, Part.Look);
		Part.Shine(Strength, &Color);
	}
	else UE_LOG(LogZoomies, Warning, TEXT("Quest: %s is missing. Did zoomiesquest_setup.py run?"), *Path);
	return Part;
}

void QuestLook::FPart::Shine(float Strength, const FLinearColor* Color) const
{
	if (!Look) return;
	Look->SetScalarParameterValue(TEXT("Strength"), Strength);
	if (Color) Look->SetVectorParameterValue(TEXT("Color"), *Color);
}

// ---- the rings

AZoomiesQuestRings::AZoomiesQuestRings()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = AddRoot(this);
}

void AZoomiesQuestRings::Show(const std::vector<zquest::Ring>& Rings, int32 InNext)
{
	Next = InNext;
	if (Rings.empty()) return; // the last one bursts and fades by itself
	const int32 Count = static_cast<int32>(Rings.size());
	while (Hoops.Num() < Count)
	{
		FRing Ring;
		Ring.Hoop = QuestLook::Add(this, zquest::ringShape(HoopModel, 0.55), TEXT("Light"), Gold, 1.8f);
		Ring.Veil = QuestLook::Add(this, zquest::discShape(HoopModel), TEXT("Veil"), Gold, 0.5f);
		Hoops.Add(Ring);
	}
	for (int32 Index = 0; Index < Count; ++Index)
	{
		FRing& Ring = Hoops[Index];
		const zquest::Ring& From = Rings[Index];
		Ring.Size = From.radius / HoopModel;
		if (Index >= Next) Ring.Gone = -1;
		const FVector At = QuestLook::Cm(From.at);
		const FQuat Way = FRotationMatrix::MakeFromX(QuestLook::Way(From.way)).ToQuat();
		for (UProceduralMeshComponent* Mesh : { Ring.Hoop.Mesh, Ring.Veil.Mesh })
		{
			if (!Mesh->GetComponentLocation().Equals(At, 1.0) || !Mesh->GetComponentQuat().Equals(Way, 1e-4)) Mesh->SetWorldLocationAndRotation(At, Way);
		}
	}
}

void AZoomiesQuestRings::Burst(int32 Index)
{
	if (Hoops.IsValidIndex(Index)) Hoops[Index].Gone = 0;
}

void AZoomiesQuestRings::Tick(float Seconds)
{
	Super::Tick(Seconds);
	Clock += Seconds;
	for (int32 Index = 0; Index < Hoops.Num(); ++Index)
	{
		FRing& Ring = Hoops[Index];
		if (Ring.Gone >= 0) Ring.Gone += Seconds;
		const bool bGone = Ring.Gone > BurstSeconds;
		const double Leaving = FMath::Clamp(Ring.Gone / BurstSeconds, 0.0, 1.0);
		const bool bNext = Index == Next;
		const double Pulse = bNext ? 1 + 0.03 * FMath::Sin(Clock * 5) : 1.0;
		const FVector Scale(Ring.Size * Pulse * (1 + 1.4 * Leaving));
		const float Bright = static_cast<float>((bNext ? 2.0 + 0.6 * FMath::Sin(Clock * 5) : 0.9) * (1 - Leaving));
		Ring.Hoop.Mesh->SetVisibility(!bGone);
		Ring.Veil.Mesh->SetVisibility(!bGone);
		if (bGone) continue;
		Ring.Hoop.Mesh->SetWorldScale3D(Scale);
		Ring.Veil.Mesh->SetWorldScale3D(Scale);
		Ring.Hoop.Shine(Bright + static_cast<float>(4 * Leaving * (1 - Leaving)));
		Ring.Veil.Shine(Ring.Gone >= 0 ? static_cast<float>(3 * (1 - Leaving)) : bNext ? 0.7f : 0.25f);
	}
}

// ---- the lock

AZoomiesQuestLock::AZoomiesQuestLock()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = AddRoot(this);
}

void AZoomiesQuestLock::Build(const zquest::Quest& Quest)
{
	for (const zquest::Sign& From : Quest.signs)
	{
		FSign Sign;
		Sign.Color = QuestLook::Color(From.color);
		Sign.Size = From.size;
		const FVector Foot = QuestLook::Cm(From.foot);
		const double Bowl = zquest::bowlOf(From);

		const QuestLook::FPart Stand = QuestLook::Add(this, zquest::bowlShape(), TEXT("Metal"), Bronze, 0.0f);
		Stand.Mesh->SetRelativeLocation(Foot);
		Stand.Mesh->SetRelativeScale3D(FVector(Bowl));
		Stand.Mesh->SetCastShadow(true);

		// A cut stone, set in bronze.
		const double Thick = From.size * 0.16;
		Sign.Plate = QuestLook::Add(this, zquest::signShape(From.shape, From.size, Thick), TEXT("Stone"), Sign.Color, 0.5f);
		Sign.Plate.Mesh->SetRelativeLocation(QuestLook::Cm(zquest::middleOf(From)));
		Sign.Plate.Mesh->SetCastShadow(true);
		Sign.Frame = QuestLook::Add(this, zquest::frameShape(From.shape, From.size, Thick), TEXT("Metal"), Bronze, 0.04f, Sign.Plate.Mesh);

		Sign.Halo = QuestLook::Add(this, zquest::discShape(From.size * 1.1), TEXT("Glow"), Sign.Color, 0.0f, Sign.Plate.Mesh);
		Sign.Halo.Mesh->SetRelativeLocation(FVector(-From.size * 5, 0, 0));

		Sign.Fire = QuestLook::Add(this, zquest::flameShape(), TEXT("Fire"), Sign.Color, 0.0f);
		Sign.Fire.Mesh->SetRelativeLocation(Foot + FVector(0, 0, 230 * Bowl));
		Sign.Fire.Mesh->SetVisibility(false);

		Sign.Shaft = QuestLook::Add(this, zquest::shaftShape(From.size * 0.7, 240), TEXT("Shaft"), Sign.Color, 0.25f);
		Sign.Shaft.Mesh->SetRelativeLocation(Foot);

		Sign.Light = AddLight(this, Sign.Plate.Mesh, Sign.Color, 0, static_cast<float>(From.size * 600));
		Signs.Add(Sign);
	}

	Prize = NewObject<USceneComponent>(this);
	Prize->SetMobility(EComponentMobility::Movable);
	Prize->SetupAttachment(RootComponent);
	Prize->SetRelativeLocation(QuestLook::Cm(Quest.prize));
	Prize->RegisterComponent();
	const FLinearColor Fire[3] = { FLinearColor(1.0f, 0.13f, 0.005f), FLinearColor(1.0f, 0.32f, 0.02f), FLinearColor(1.0f, 0.60f, 0.12f) };
	for (int32 Index = 0; Index < 3; ++Index)
	{
		const double Size = zquest::FlameSizes[Index];
		Flames[Index] = QuestLook::Add(this, zquest::flameShape(0.62), TEXT("Fire"), Fire[Index], 1.0f, Prize);
		Flames[Index].Mesh->SetRelativeLocation(FVector(0, 0, -260 + Index * 20));
		Flames[Index].Mesh->SetRelativeScale3D(FVector(Size));
	}
	Heart = QuestLook::Add(this, zquest::ballShape(0.55), TEXT("Light"), FLinearColor(1.0f, 0.8f, 0.45f), 2.5f, Prize);
	Heart.Mesh->SetRelativeLocation(FVector(0, 0, -140));
	Beam = QuestLook::Add(this, zquest::shaftShape(7, 320), TEXT("Shaft"), Fire[1], 0.6f, Prize);
	Halo = QuestLook::Add(this, zquest::discShape(13), TEXT("Glow"), Fire[1], 1.0f, Prize);
	Glow = AddLight(this, Prize, FLinearColor(1.0f, 0.6f, 0.25f), 4000, 12000);

	// One hoop for each sign, the last one innermost.
	const int32 Count = Signs.Num();
	for (int32 Index = 0; Index < Count; ++Index)
	{
		FHoop Hoop;
		const double Radius = PrizeWall - 0.3 - Index * 0.75;
		Hoop.Part = QuestLook::Add(this, zquest::ringShape(Radius, 0.2, 64, 8), TEXT("Metal"), Bronze, 0.0f, Prize);
		Hoop.Axis = FVector(FMath::Sin(Index * 2.4 + 0.5), FMath::Cos(Index * 1.7), 0.35).GetSafeNormal();
		Hoops.Add(Hoop);
	}

	// Until it opens, he bumps against it.
	Wall = NewObject<USphereComponent>(this);
	Wall->SetMobility(EComponentMobility::Movable);
	Wall->SetupAttachment(Prize);
	Wall->SetSphereRadius(static_cast<float>(PrizeWall * 100));
	Wall->SetCollisionEnabled(ECollisionEnabled::NoCollision); // see Tick
	Wall->SetCollisionObjectType(ECC_WorldDynamic);
	Wall->SetCollisionResponseToAllChannels(ECR_Ignore);
	Wall->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
	Wall->SetGenerateOverlapEvents(false);
	Wall->SetCanEverAffectNavigation(false);
	Wall->RegisterComponent();
}

void AZoomiesQuestLock::Refuse(int32 Sign)
{
	if (Signs.IsValidIndex(Sign)) Signs[Sign].Wrong = 1.2;
}

void AZoomiesQuestLock::Tick(float Seconds)
{
	Super::Tick(Seconds);
	Clock += Seconds;
	const APlayerController* Player = GetWorld()->GetFirstPlayerController();
	const FVector Eye = Player && Player->PlayerCameraManager ? Player->PlayerCameraManager->GetCameraLocation() : GetActorLocation();
	const APawn* Him = Player ? Player->GetPawn() : nullptr;

	for (int32 Index = 0; Index < Signs.Num(); ++Index)
	{
		FSign& Sign = Signs[Index];
		Sign.Burning = FMath::FInterpTo(Sign.Burning, Index < Lit ? 1.0 : 0.0, static_cast<double>(Seconds), 7.0);
		Sign.Wrong = FMath::Max(0.0, Sign.Wrong - Seconds);
		// Always turned to him, so that it can be read from everywhere.
		const FVector To = Eye - Sign.Plate.Mesh->GetComponentLocation();
		Sign.Plate.Mesh->SetWorldRotation(FRotator(0, FMath::RadiansToDegrees(FMath::Atan2(To.Y, To.X)), 0));
		// He may fly through it and stop there: then it must not stand between him and the camera. Only then: a camera far from him, for pictures, sees them all.
		const FVector Line = Him ? Him->GetActorLocation() - Eye : FVector::ZeroVector, Mid = -To;
		const double Share = Him ? (Mid | Line) / FMath::Max(1.0, Line.SizeSquared()) : -1;
		Sign.Plate.Mesh->SetVisibility(Share < 0 || Share > 1 || Line.Size() > 4000 || (Mid - Line * Share).Size() > Sign.Size * 60);
		const float Flicker = static_cast<float>(1 + 0.12 * FMath::Sin(Clock * 11 + Index * 2) + 0.08 * FMath::Sin(Clock * 23 + Index));
		const FLinearColor Now = Sign.Wrong > 0 ? Red : Sign.Color;
		const float Burning = static_cast<float>(Sign.Burning);
		Sign.Plate.Shine(Sign.Wrong > 0 ? 2.5f : FMath::Lerp(0.5f, 1.5f * Flicker, Burning), &Now);
		Sign.Frame.Shine(FMath::Lerp(0.04f, 0.5f * Flicker, Burning));
		Sign.Halo.Shine(FMath::Lerp(0.22f, 1.1f * Flicker, Burning), &Now);
		Sign.Shaft.Shine(FMath::Lerp(0.4f, 1.0f, Burning) * ShaftFrom(Eye, Sign.Shaft.Mesh), &Now);
		Sign.Fire.Mesh->SetVisibility(Burning > 0.02f);
		Sign.Fire.Shine(1.6f * Burning * Flicker);
		Sign.Fire.Mesh->SetRelativeScale3D(FVector(0.34, 0.34, 0.42 * (0.2 + 0.8 * Burning)) * Sign.Size);
		Sign.Light->SetIntensity(1500.0f * Burning * Flicker);
	}

	for (int32 Index = 0; Index < Hoops.Num(); ++Index)
	{
		FHoop& Hoop = Hoops[Index];
		Hoop.Shut = FMath::FInterpConstantTo(Hoop.Shut, Index < Lit ? 0.0 : 1.0, static_cast<double>(Seconds), 1.1);
		const bool bThere = Hoop.Shut > 0.01;
		Hoop.Part.Mesh->SetVisibility(bThere);
		if (!bThere) continue;
		// It whirls faster as it goes, and shrinks into the flame.
		const double Speed = 0.35 + 0.12 * Index + 9 * (1 - Hoop.Shut);
		Hoop.Part.Mesh->AddLocalRotation(FQuat(Hoop.Axis, Speed * Seconds));
		Hoop.Part.Mesh->SetRelativeScale3D(FVector(FMath::SmoothStep(0.0, 1.0, Hoop.Shut)));
		Hoop.Part.Shine(static_cast<float>(0.12 + 3 * (1 - Hoop.Shut)));
	}
	const bool bOpen = Lit >= Hoops.Num();
	// Whoever takes up the quest in the middle of the lock must not be shut in.
	bOutside |= Him && FVector::Dist(Him->GetActorLocation(), Prize->GetComponentLocation()) > (PrizeWall + 2) * 100;
	const ECollisionEnabled::Type Solid = bOpen || !bOutside ? ECollisionEnabled::NoCollision : ECollisionEnabled::QueryOnly;
	if (Wall->GetCollisionEnabled() != Solid) Wall->SetCollisionEnabled(Solid);

	if (Prize->GetVisibleFlag() == bTaken) Prize->SetVisibility(!bTaken, true);
	if (bTaken) return;
	Prize->SetRelativeRotation(FRotator(0, Clock * 14, 0));
	const float Beat = static_cast<float>(1 + 0.1 * FMath::Sin(Clock * 9) + 0.07 * FMath::Sin(Clock * 17));
	for (const QuestLook::FPart& Flame : Flames) Flame.Shine((bOpen ? 1.7f : 1.1f) * Beat);
	const FVector To = Eye - Prize->GetComponentLocation();
	Halo.Mesh->SetWorldRotation(FRotationMatrix::MakeFromX(To).ToQuat());
	Halo.Shine((bOpen ? 1.0f : 0.6f) * Beat);
	Beam.Shine((bOpen ? 1.2f : 0.6f) * ShaftFrom(Eye, Beam.Mesh));
	Glow->SetIntensity((bOpen ? 9000.0f : 4000.0f) * Beat);
}

// ---- lightning

AZoomiesQuestStrike::AZoomiesQuestStrike()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = AddRoot(this);
	InitialLifeSpan = 0.6f;
}

void AZoomiesQuestStrike::Build(const FVector& From, const FVector& To, uint32 Seed)
{
	SetActorLocation(To);
	const std::vector<zquest::Stroke> Path = zquest::boltPath(QuestLook::Metres(From - To), {}, 0.16, Seed);
	Bolt = QuestLook::Add(this, zquest::boltShape(Path), TEXT("Light"), Lightning, 14.0f);
	Halo = QuestLook::Add(this, zquest::boltShape(Path, 14, true), TEXT("Glow"), Lightning, 1.2f);
	Flash = AddLight(this, RootComponent, Lightning, 60000, 30000);
	Flash->SetRelativeLocation((From - To).GetSafeNormal() * 1500);
}

void AZoomiesQuestStrike::Tick(float Seconds)
{
	Super::Tick(Seconds);
	Age += Seconds;
	// Flash, dark, flash, gone: real lightning runs down the same way more than once.
	const double Bright = FMath::Max(FMath::Exp(-Age * 14), Age > 0.16 ? 0.8 * FMath::Exp(-(Age - 0.16) * 9) : 0.0);
	for (const QuestLook::FPart* Part : { &Bolt, &Halo }) if (Part->Mesh) Part->Mesh->SetVisibility(Bright > 0.08);
	Bolt.Shine(static_cast<float>(14 * Bright));
	Halo.Shine(static_cast<float>(1.2 * Bright));
	if (Flash) Flash->SetIntensity(static_cast<float>(60000 * Bright));
}
