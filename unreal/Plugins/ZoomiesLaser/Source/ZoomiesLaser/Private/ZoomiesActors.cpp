#include "ZoomiesActors.h"

#include "Components/BoxComponent.h"
#include "Components/DecalComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "HAL/PlatformTime.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInterface.h"
#include "ProceduralMeshComponent.h"
#include "Sound/SoundAttenuation.h"
#include "Sound/SoundBase.h"
#include "UObject/ConstructorHelpers.h"
#include "ZoomiesBreakable.h"
#include "ZoomiesMesh.h"

// ---------------------------------------------------------------- ruin

AZoomiesRuin::AZoomiesRuin()
{
	PrimaryActorTick.bCanEverTick = false;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	RootComponent->SetMobility(EComponentMobility::Movable);
	CreateDefaultSubobject<UZoomiesBreakableComponent>(TEXT("Breakable"));
}

UProceduralMeshComponent* AZoomiesRuin::Block(int32 Index)
{
	while (Blocks.Num() <= Index)
	{
		UProceduralMeshComponent* Mesh = NewObject<UProceduralMeshComponent>(this);
		Mesh->bUseAsyncCooking = true;
		Mesh->bUseComplexAsSimpleCollision = true;
		Mesh->SetCollisionProfileName(UCollisionProfile::BlockAll_ProfileName);
		Mesh->SetCollisionEnabled(bShown ? ECollisionEnabled::QueryAndPhysics : ECollisionEnabled::NoCollision);
		Mesh->SetVisibility(bShown);
		Mesh->ComponentTags.Add(UZoomiesBreakableComponent::Tag);
		Mesh->SetupAttachment(RootComponent);
		Mesh->RegisterComponent();
		Blocks.Add(Mesh);
	}
	return Blocks[Index];
}

void AZoomiesRuin::ShowRuin()
{
	bShown = true;
	for (UProceduralMeshComponent* Mesh : Blocks)
	{
		Mesh->SetVisibility(true);
		Mesh->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
	}
}

// ---------------------------------------------------------------- rubble

AZoomiesRubble::AZoomiesRubble()
{
	PrimaryActorTick.bCanEverTick = false;
	Body = CreateDefaultSubobject<UBoxComponent>(TEXT("Body"));
	RootComponent = Body;
	Body->SetMobility(EComponentMobility::Movable);
	Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Body->SetCanEverAffectNavigation(false);
	Slab = CreateDefaultSubobject<UProceduralMeshComponent>(TEXT("Slab"));
	Slab->SetupAttachment(Body);
	Slab->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Model = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Model"));
	Model->SetupAttachment(Body);
	Model->SetCollisionEnabled(ECollisionEnabled::NoCollision);
}

void AZoomiesRubble::SetBody(const FVector& HalfSize, float Kilograms)
{
	// A little smaller than the piece, so that neighbours don't start inside one another.
	Body->SetBoxExtent((HalfSize * 0.85).ComponentMax(FVector(3.0)), false);
	Body->SetCollisionProfileName(UCollisionProfile::PhysicsActor_ProfileName);
	// He would trip over crumbs.
	Body->SetCollisionResponseToChannel(ECC_Pawn, HalfSize.GetMax() > 25.0 ? ECR_Block : ECR_Ignore);
	Body->SetCollisionResponseToChannel(ECC_Camera, ECR_Ignore);
	Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Body->SetMassOverrideInKg(NAME_None, FMath::Clamp(Kilograms, 2.f, 20000.f), true);
	Phase = EPhase::Ready;
	Age = 0.f;
	Keep = 25.f;
	FallSpeed = 0.f;
	bLanded = false;
}

void AZoomiesRubble::Let(const FVector& Velocity, const FVector& Spin)
{
	SetActorHiddenInGame(false);
	Body->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
	Body->SetSimulatePhysics(true);
	Body->SetPhysicsLinearVelocity(Velocity);
	Body->SetPhysicsAngularVelocityInDegrees(Spin);
	Phase = EPhase::Loose;
}

void AZoomiesRubble::Char()
{
	UMaterialInterface* Burnt = AZoomiesEffects::Material(TEXT("M_LaserChar"));
	for (int32 Slot = 0; Slot < Model->GetNumMaterials(); Slot++)
	{
		// An overlay knows nothing of the holes in the material below, so on leaves it would show whole dark cards.
		const UMaterialInterface* Paint = Model->GetMaterial(Slot);
		if (Burnt && Paint && Paint->GetBlendMode() == BLEND_Opaque)
		{
			Model->SetOverlayMaterial(Burnt, true, Slot);
		}
	}
}

bool AZoomiesRubble::Step(float DeltaTime)
{
	if (Phase == EPhase::Free || Phase == EPhase::Ready)
	{
		return false;
	}
	Age += DeltaTime;
	bool bThump = false;
	if (Phase == EPhase::Loose)
	{
		const FVector V = Body->GetPhysicsLinearVelocity();
		if (!bLanded && FallSpeed < -350.f && V.Z > FallSpeed * 0.4f)
		{
			bLanded = bThump = true;
		}
		FallSpeed = float(V.Z);
		if (Age > 1.5f && (!Body->IsAnyRigidBodyAwake() || (Age > 6.f && V.SizeSquared() < 900.0) || Age > 20.f))
		{
			// Lies still, but can still be stood on and burnt.
			Body->SetSimulatePhysics(false);
			Phase = EPhase::Settled;
			Age = 0.f;
		}
		else if (GetActorLocation().Z < -5000000.0)
		{
			Free();
		}
	}
	else if (Phase == EPhase::Settled && Age > Keep)
	{
		Phase = EPhase::Sinking;
		Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Age = 0.f;
	}
	else if (Phase == EPhase::Sinking)
	{
		AddActorWorldOffset(FVector(0.0, 0.0, -DeltaTime * 60.0));
		if (Age > 3.f)
		{
			Free();
		}
	}
	return bThump;
}

void AZoomiesRubble::Free()
{
	Body->SetSimulatePhysics(false);
	Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	SetActorHiddenInGame(true);
	Slab->ClearAllMeshSections();
	Model->SetStaticMesh(nullptr);
	Model->EmptyMaterialSlotsOverlayMaterial();
	// Burnt marks go with the piece they were on.
	TInlineComponentArray<UDecalComponent*> Marks(this);
	for (UDecalComponent* Mark : Marks)
	{
		Mark->DestroyComponent();
	}
	Model->SetRelativeTransform(FTransform::Identity);
	Phase = EPhase::Free;
}

// ---------------------------------------------------------------- effects

namespace
{
	const TCHAR* const MaterialNames[] = {TEXT("M_LaserCore"), TEXT("M_LaserHalo"), TEXT("M_LaserSpark"), TEXT("M_LaserShard"), TEXT("M_LaserSmoke"), TEXT("M_LaserFlame"), TEXT("M_LaserSteam"),
		TEXT("M_LaserScorch"), TEXT("M_LaserGlow"), TEXT("M_LaserRim"), TEXT("M_LaserRoom"), TEXT("M_LaserFloor"), TEXT("M_LaserChar")};
	const TCHAR* const SoundNames[] = {TEXT("On"), TEXT("Off"), TEXT("Hum"), TEXT("Sizzle"), TEXT("Break"), TEXT("Collapse"), TEXT("Glass"), TEXT("Blast"), TEXT("Ignite"), TEXT("Creak"), TEXT("Thump")};

	// Asked for many times a second, so ask only now and then for what isn't there.
	template <typename AssetType>
	AssetType* FindAsset(const TCHAR* Folder, const TCHAR* Name)
	{
		struct FKnown
		{
			TWeakObjectPtr<AssetType> Asset;
			double NextTry = 0.0;
		};
		static TMap<FName, FKnown> Assets;
		FKnown& Known = Assets.FindOrAdd(FName(Name));
		if (!Known.Asset.IsValid() && FPlatformTime::Seconds() >= Known.NextTry)
		{
			Known.Asset = LoadObject<AssetType>(nullptr, *FString::Printf(TEXT("/ZoomiesLaser/%s/%s.%s"), Folder, Name, Name));
			Known.NextTry = FPlatformTime::Seconds() + 5.0;
		}
		return Known.Asset.Get();
	}
}

UMaterialInterface* AZoomiesEffects::Material(const TCHAR* Name)
{
	return FindAsset<UMaterialInterface>(TEXT("Materials"), Name);
}

USoundBase* AZoomiesEffects::Sound(const TCHAR* Name)
{
	return FindAsset<USoundBase>(TEXT("Sounds"), Name);
}

AZoomiesEffects::AZoomiesEffects()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	RootComponent->SetMobility(EComponentMobility::Movable);
}

void AZoomiesEffects::BeginPlay()
{
	Super::BeginPlay();
	// Loaded once and held, or the first explosion would wait for the disk.
	for (const TCHAR* Name : MaterialNames)
	{
		Held.Add(Material(Name));
	}
	for (const TCHAR* Name : SoundNames)
	{
		Held.Add(Sound(Name));
	}
	UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
	UStaticMesh* Ball = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	// In the order of zbeam::Bit.
	const TCHAR* Names[Kinds] = {TEXT("M_LaserSpark"), TEXT("M_LaserRim"), TEXT("M_LaserShard"), TEXT("M_LaserSmoke"), TEXT("M_LaserFlame"), TEXT("M_LaserSteam")};
	TArray<FTransform> Nothing;
	Nothing.Init(FTransform(FQuat::Identity, FVector::ZeroVector, FVector::ZeroVector), MostOfAKind);
	for (int32 I = 0; I < Kinds; I++)
	{
		UInstancedStaticMeshComponent* Cloud = NewObject<UInstancedStaticMeshComponent>(this);
		Cloud->SetStaticMesh(I < 3 ? Cube : Ball);
		Cloud->SetMaterial(0, Material(Names[I]));
		Cloud->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Cloud->SetCastShadow(false);
		Cloud->SetCanEverAffectNavigation(false);
		Cloud->SetupAttachment(RootComponent);
		Cloud->RegisterComponent();
		Cloud->AddInstances(Nothing, false, true);
		Clouds.Add(Cloud);
	}
	for (int32 I = 0; I < 2; I++)
	{
		UPointLightComponent* Light = NewObject<UPointLightComponent>(this);
		Light->SetMobility(EComponentMobility::Movable);
		Light->SetCastShadows(false);
		Light->SetAttenuationRadius(4000.f);
		Light->SetLightColor(FLinearColor(1.f, 0.5f, 0.15f));
		// Candelas, against a real sun of a hundred thousand lux.
		Light->SetIntensityUnits(ELightUnits::Candelas);
		Light->SetIntensity(0.f);
		Light->SetupAttachment(RootComponent);
		Light->RegisterComponent();
		Light->SetAbsolute(true, true, true);
		Lights.Add(Light);
	}
	Fading = NewObject<USoundAttenuation>(this);
	Fading->Attenuation.AttenuationShapeExtents = FVector(1000.f, 0.f, 0.f);
	Fading->Attenuation.FalloffDistance = 60000.f;
}

void AZoomiesEffects::Throw(zbeam::Bit Bit, int32 Count, const FVector& At, const FVector& Along, float Force)
{
	// The ground below decides where grit bounces. One trace a burst is enough.
	float Floor = -1e9f;
	if (Bit == zbeam::Bit::Grit || Bit == zbeam::Bit::Glass || Bit == zbeam::Bit::Spark)
	{
		FHitResult Hit;
		FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesFloor), true);
		if (GetWorld()->LineTraceSingleByChannel(Hit, At + Along * 30.0, At - FVector(0.0, 0.0, 6000.0), ECC_Visibility, Params))
		{
			Floor = float(Hit.ImpactPoint.Z * 0.01) + 0.02f;
		}
	}
	Motes.burst(Bit, Count, ZoomiesMesh::ToCore(At), ZoomiesMesh::ToCoreDirection(Along), Force, Floor, Dice);
}

void AZoomiesEffects::Burn(const FVector& At, USceneComponent* On, float Size, float Seconds)
{
	if (Fires.Num() >= MostFires)
	{
		Fires.RemoveAt(0);
	}
	FFire& Fire = Fires.AddDefaulted_GetRef();
	Fire.On = On;
	Fire.bAttached = On != nullptr;
	Fire.At = On ? On->GetComponentTransform().InverseTransformPosition(At) : At;
	Fire.Size = Size;
	Fire.Left = Seconds;
}

void AZoomiesEffects::Mark(const FVector& At, const FVector& Normal, USceneComponent* On, float Size, bool bHot)
{
	UMaterialInterface* Burnt = Material(bHot ? TEXT("M_LaserGlow") : TEXT("M_LaserScorch"));
	if (!Burnt)
	{
		return;
	}
	if (Marks.Num() < MostMarks)
	{
		Marks.SetNum(MostMarks);
	}
	NextMark = (NextMark + 1) % MostMarks;
	// It may have gone with the piece it was on.
	if (IsValid(Marks[NextMark]))
	{
		Marks[NextMark]->DestroyComponent();
	}
	FRotator Turn = FRotationMatrix::MakeFromX(-Normal).Rotator();
	Turn.Roll = Dice.in(0.f, 360.f);
	const FVector Extent(40.0, Size, Size);
	// Only what can move takes its marks along. The ground's tiles come and go, and are scaled, which marks would take on.
	const bool bLoose = On && (On->IsSimulatingPhysics() || Cast<AZoomiesRubble>(On->GetOwner()));
	UDecalComponent* Decal = bLoose
		? UGameplayStatics::SpawnDecalAttached(Burnt, Extent, On, NAME_None, At, Turn, EAttachLocation::KeepWorldPosition)
		: UGameplayStatics::SpawnDecalAtLocation(this, Burnt, Extent, At, Turn);
	if (Decal)
	{
		if (bLoose)
		{
			Decal->SetUsingAbsoluteScale(true);
			Decal->SetWorldLocationAndRotation(At, Turn);
		}
		Decal->SetFadeScreenSize(0.002f);
		if (bHot)
		{
			Decal->SetFadeOut(0.4f, 2.2f, false);
		}
	}
	Marks[NextMark] = Decal;
}

void AZoomiesEffects::Flash(const FVector& At, float Strength)
{
	if (Lights.IsEmpty())
	{
		return;
	}
	NextLight = (NextLight + 1) % Lights.Num();
	Lights[NextLight]->SetWorldLocation(At);
	Lights[NextLight]->SetIntensity(400000.f * Strength);
}

void AZoomiesEffects::Play(FName Name, const FVector& At, float Volume)
{
	// Forty pieces landing at once are one sound.
	const double Now = GetWorld()->GetTimeSeconds();
	double& Last = LastPlayed.FindOrAdd(Name, -1.0);
	if (Now - Last < 0.07)
	{
		return;
	}
	Last = Now;
	if (USoundBase* Noise = Sound(*Name.ToString()))
	{
		UGameplayStatics::PlaySoundAtLocation(this, Noise, At, Volume, Dice.in(0.88f, 1.12f), 0.f, Fading);
	}
}

void AZoomiesEffects::Clear()
{
	Motes = zbeam::Motes(Motes.limit);
	Fires.Reset();
	for (TObjectPtr<UDecalComponent>& Decal : Marks)
	{
		if (IsValid(Decal))
		{
			Decal->DestroyComponent();
		}
		Decal = nullptr;
	}
}

void AZoomiesEffects::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	for (int32 I = Fires.Num() - 1; I >= 0; I--)
	{
		FFire& Fire = Fires[I];
		Fire.Left -= DeltaTime;
		if (Fire.Left <= 0.f || (Fire.bAttached && !Fire.On.IsValid()))
		{
			Fires.RemoveAt(I);
			continue;
		}
		Fire.Wait -= DeltaTime;
		if (Fire.Wait > 0.f)
		{
			continue;
		}
		Fire.Wait = 0.09f;
		const FVector At = Fire.bAttached ? Fire.On->GetComponentTransform().TransformPosition(Fire.At) : Fire.At;
		// Dies down towards the end.
		const float Force = 2.f * Fire.Size * FMath::Min(1.f, Fire.Left * 0.4f);
		Throw(zbeam::Bit::Flame, 1, At, FVector::UpVector, Force);
		if (Dice.in(0.f, 1.f) < 0.35f)
		{
			Throw(zbeam::Bit::Smoke, 1, At + FVector(0.0, 0.0, 80.0 * Fire.Size), FVector::UpVector, 3.f);
		}
	}
	for (UPointLightComponent* Light : Lights)
	{
		if (Light->Intensity > 0.f)
		{
			Light->SetIntensity(Light->Intensity < 2000.f ? 0.f : Light->Intensity * FMath::Exp(-7.f * DeltaTime));
		}
	}
	Motes.step(DeltaTime);
	DrawMotes();
}

void AZoomiesEffects::DrawMotes()
{
	const FTransform Gone(FQuat::Identity, GetActorLocation(), FVector::ZeroVector);
	TArray<FTransform> Places[Kinds];
	for (const zbeam::Mote& M : Motes.all())
	{
		TArray<FTransform>& List = Places[int32(M.bit)];
		if (List.Num() >= MostOfAKind)
		{
			continue;
		}
		const float Age = M.age / M.life;
		const FVector Speed = ZoomiesMesh::FromCoreDirection(M.speed);
		FVector Size(M.size);
		FQuat Turn = FQuat::Identity;
		switch (M.bit)
		{
		case zbeam::Bit::Spark:
			Turn = FRotationMatrix::MakeFromX(Speed).ToQuat();
			Size = FVector(M.size * 0.5 + Speed.Size() * 0.03, M.size * 0.5, M.size * 0.5) * (1.0 - Age);
			break;
		case zbeam::Bit::Grit:
		case zbeam::Bit::Glass:
			Turn = FQuat(FVector(0.57735, 0.57735, 0.57735), M.age * 9.0 + M.life * 40.0);
			Size = FVector(M.size, M.size, M.bit == zbeam::Bit::Glass ? M.size * 0.1 : M.size * 0.7) * FMath::Min(1.f, (1.f - Age) * 5.f);
			break;
		default:
			// Puffs swell, then thin out by shrinking: there is no fading per piece.
			Size *= M.bit == zbeam::Bit::Flame ? (1.f - Age) * 1.2f : FMath::Sin(FMath::Sqrt(Age) * UE_PI) * 2.6f;
			break;
		}
		// The engine's basic shapes are one metre wide.
		List.Emplace(Turn, ZoomiesMesh::FromCore(M.at), Size);
	}
	for (int32 I = 0; I < Kinds; I++)
	{
		const int32 Now = Places[I].Num(), Before = Shown[I];
		if (Now == 0 && Before == 0)
		{
			continue;
		}
		while (Places[I].Num() < Before)
		{
			Places[I].Add(Gone);
		}
		Clouds[I]->BatchUpdateInstancesTransforms(0, Places[I], true, true, true);
		Shown[I] = Now;
	}
}
