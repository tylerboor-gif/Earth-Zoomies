#include "ZoomiesActors.h"

#include "Components/BoxComponent.h"
#include "Components/DecalComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/StaticMesh.h"
#include "Engine/OverlapResult.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "Camera/PlayerCameraManager.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstance.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "ShaderCompiler.h"
#include "Sound/SoundAttenuation.h"
#include "Sound/SoundBase.h"
#include "UObject/ConstructorHelpers.h"
#include "ZoomiesBreakable.h"
#include "ZoomiesMesh.h"
#include "ZoomiesSettings.h"

// ---------------------------------------------------------------- shaking

namespace
{
	constexpr float RumbleSeconds = 1.4f;
}

void UZoomiesRumblePattern::GetShakePatternInfoImpl(FCameraShakeInfo& OutInfo) const
{
	OutInfo.Duration = FCameraShakeDuration::Custom(RumbleSeconds);
}

bool UZoomiesRumblePattern::IsFinishedImpl() const
{
	return Time >= RumbleSeconds;
}

void UZoomiesRumblePattern::UpdateShakePatternImpl(const FCameraShakePatternUpdateParams& Params, FCameraShakePatternUpdateResult& OutResult)
{
	Time += Params.DeltaTime;
	// Slow sines, not noise, so it looks the same at any frame rate.
	const float Left = FMath::Square(FMath::Max(0.f, 1.f - Time / RumbleSeconds)) * FMath::Min(1.f, Time * 20.f);
	OutResult.Location = FVector(0.0, 5.0 * FMath::Sin(Time * 41.f), 9.0 * FMath::Sin(Time * 53.f + 0.6f)) * Left;
	OutResult.Rotation = FRotator(0.9 * FMath::Sin(Time * 47.f + 1.f), 0.6 * FMath::Sin(Time * 37.f), 0.8 * FMath::Sin(Time * 29.f + 2.f)) * Left;
	OutResult.ApplyScale(Params.GetTotalScale());
}

UZoomiesRumble::UZoomiesRumble(const FObjectInitializer& Init)
	: Super(Init)
{
	bSingleInstance = false;
	SetRootShakePattern(CreateDefaultSubobject<UZoomiesRumblePattern>(TEXT("RootShakePattern")));
}

// ---------------------------------------------------------------- ruin

AZoomiesRuin::AZoomiesRuin()
{
	PrimaryActorTick.bCanEverTick = false;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	RootComponent->SetMobility(EComponentMobility::Movable);
	CreateDefaultSubobject<UZoomiesBreakableComponent>(TEXT("Breakable"));
}

UStaticMeshComponent* AZoomiesRuin::Block(int32 Index)
{
	while (Blocks.Num() <= Index)
	{
		UStaticMeshComponent* Mesh = NewObject<UStaticMeshComponent>(this);
		Mesh->SetMobility(EComponentMobility::Movable);
		Mesh->SetCanEverAffectNavigation(false);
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
	for (UStaticMeshComponent* Mesh : Blocks)
	{
		Mesh->SetVisibility(true);
		Mesh->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
	}
}

bool AZoomiesRuin::CanBeDrawn() const
{
	return !Blocks.ContainsByPredicate([](const UStaticMeshComponent* Mesh) { return Mesh->IsPSOPrecaching(); });
}

void AZoomiesRuin::Heat(const FVector& At, float Radius)
{
	static const FName Spots[4] = {TEXT("SpotA"), TEXT("SpotB"), TEXT("SpotC"), TEXT("SpotD")};
	if (Rim)
	{
		NextHot = (NextHot + 1) % 4;
		Hot[NextHot] = 1.2f;
		Rim->SetVectorParameterValue(Spots[NextHot], FLinearColor(float(At.X), float(At.Y), float(At.Z), Radius));
	}
}

void AZoomiesRuin::Blacken(const FVector& At, float Radius)
{
	Burnt[NextBurnt] = FVector4(At, Radius);
	BurntBy[NextBurnt] = 0.15f;
	NextBurnt = (NextBurnt + 1) % 4;
}

void AZoomiesRuin::Raise(int32 Index, float Height)
{
	Rising = Block(Index);
	Risen = 0.f;
	RiseFrom = -Height;
	Rising->SetRelativeLocation(FVector(0.0, 0.0, RiseFrom));
}

void AZoomiesRuin::Cool(float DeltaTime)
{
	if (Rising)
	{
		Risen = FMath::Min(1.f, Risen + DeltaTime / 0.9f);
		Rising->SetRelativeLocation(FVector(0.0, 0.0, RiseFrom * FMath::Square(1.f - Risen)));
		if (Risen >= 1.f)
		{
			Rising = nullptr;
		}
	}
	static const FName Chars[4] = {TEXT("CharA"), TEXT("CharB"), TEXT("CharC"), TEXT("CharD")};
	for (int32 I = 0; I < 4 && Rim; I++)
	{
		if (Burnt[I].W > 0.0 && BurntBy[I] < 1.f)
		{
			BurntBy[I] = FMath::Min(1.f, BurntBy[I] + DeltaTime / 14.f);
			Rim->SetVectorParameterValue(Chars[I], FLinearColor(float(Burnt[I].X), float(Burnt[I].Y), float(Burnt[I].Z), float(Burnt[I].W) * FMath::Sqrt(BurntBy[I])));
		}
	}
	static const FName Heat(TEXT("Heat"));
	if (!Rim || FMath::Max(FMath::Max(Hot[0], Hot[1]), FMath::Max(Hot[2], Hot[3])) <= 0.f)
	{
		return;
	}
	for (float& One : Hot)
	{
		One = FMath::Max(0.f, One * FMath::Exp(-0.55f * DeltaTime) - 0.05f * DeltaTime);
	}
	Rim->SetVectorParameterValue(Heat, FLinearColor(Hot[0], Hot[1], Hot[2], Hot[3]));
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
	Slab = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Slab"));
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
	// Neighbours do overlap, as boxes around slanting pieces. Pushed apart at full speed they would shoot into the sky.
	Body->BodyInstance.SetMaxDepenetrationVelocity(60.f);
	Body->SetMassOverrideInKg(NAME_None, FMath::Clamp(Kilograms, 2.f, 20000.f), true);
	Phase = EPhase::Ready;
	Age = 0.f;
	Keep = 25.f;
	FallSpeed = 0.f;
	bLanded = false;
	Pushes = 0;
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

bool AZoomiesRubble::HasSupport() const
{
	FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesRubble), false, this);
	return GetWorld()->OverlapBlockingTestByChannel(Body->GetComponentLocation() - FVector(0.0, 0.0, 15.0), Body->GetComponentQuat(), ECC_PhysicsBody, FCollisionShape::MakeBox(Body->GetScaledBoxExtent()), Params);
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
		FVector V = Body->GetPhysicsLinearVelocity();
		// Pieces that begin inside one another push each other apart, sometimes as if they had blown up.
		if (Age < 2.f && (V.Z > 250.0 || V.SizeSquared2D() > FMath::Square(750.0)))
		{
			V = V.GetClampedToMaxSize2D(750.0);
			V.Z = FMath::Min(V.Z, 250.0);
			Body->SetPhysicsLinearVelocity(V);
		}
		if (!bLanded && FallSpeed < -350.f && V.Z > FallSpeed * 0.4f)
		{
			bLanded = bThump = true;
		}
		FallSpeed = float(V.Z);
		// A sheet that comes to rest on its edge looks stuck in the ground. It gets a push until it lies.
		if (bLanded && Pushes < 8 && Age > 0.8f + 0.3f * Pushes && V.SizeSquared() < 6400.0)
		{
			const FVector Half = Body->GetUnscaledBoxExtent();
			const int32 Thin = Half.X < Half.Y ? (Half.X < Half.Z ? 0 : 2) : (Half.Y < Half.Z ? 1 : 2);
			FVector Flat = GetActorTransform().GetUnitAxis(Thin == 0 ? EAxis::X : Thin == 1 ? EAxis::Y : EAxis::Z);
			Flat *= Flat.Z < 0.0 ? -1.0 : 1.0;
			if (Flat.Z < 0.6 && Half[Thin] < Half.GetMax() * 0.5)
			{
				Body->WakeRigidBody();
				Body->SetPhysicsAngularVelocityInDegrees(FVector::CrossProduct(Flat, FVector::UpVector).GetSafeNormal(UE_SMALL_NUMBER, FVector::RightVector) * 80.0);
				Pushes++;
			}
		}
		const bool bAwake = Body->IsAnyRigidBodyAwake();
		if (Age > 1.5f && Age < 40.f && (!bAwake || (Age > 6.f && V.SizeSquared() < 900.0)) && !HasSupport())
		{
			// Physics can doze off when time stands nearly still, and nothing may hang in the air for that.
			if (!bAwake)
			{
				Body->WakeRigidBody();
			}
		}
		else if (Age > 1.5f && (!bAwake || (Age > 6.f && V.SizeSquared() < 900.0) || Age > 20.f))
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
	Slab->SetStaticMesh(nullptr);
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
	const TCHAR* const MaterialNames[] = {TEXT("M_LaserCore"), TEXT("M_LaserHalo"), TEXT("M_LaserFlare"), TEXT("M_LaserSpark"), TEXT("M_LaserShard"), TEXT("M_LaserPuff"), TEXT("M_LaserFire"), TEXT("M_LaserBlast"),
		TEXT("M_LaserGrit"), TEXT("M_LaserScorch"), TEXT("M_LaserGlow"), TEXT("M_LaserRim"), TEXT("M_LaserChar"), TEXT("M_LaserSettled")};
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
	// For the clouds: its picture is upright where X points right and Y down, and it faces along Z.
	zbreak::Soup Square;
	const auto Corner = [](float X, float Y)
	{
		zbreak::Vertex V;
		V.p = {X - 0.5f, 0.5f - Y, 0.f};
		V.n = {0.f, 0.f, 1.f};
		V.u = X;
		V.v = Y;
		return V;
	};
	Square.push_back({Corner(0.f, 1.f), Corner(1.f, 1.f), Corner(1.f, 0.f), 0});
	Square.push_back({Corner(0.f, 1.f), Corner(1.f, 0.f), Corner(0.f, 0.f), 0});
	Sheet = ZoomiesMesh::Finish(this, *ZoomiesMesh::Prepare(Square, false), {});
	const TCHAR* Names[Kinds] = {TEXT("M_LaserSpark"), TEXT("M_LaserGrit"), TEXT("M_LaserShard"), TEXT("M_LaserPuff"), TEXT("M_LaserFire"), TEXT("M_LaserBlast")};
	TArray<FTransform> Nothing;
	Nothing.Init(FTransform(FQuat::Identity, FVector::ZeroVector, FVector::ZeroVector), MostOfAKind);
	for (int32 I = 0; I < Kinds; I++)
	{
		UInstancedStaticMeshComponent* Cloud = NewObject<UInstancedStaticMeshComponent>(this);
		Cloud->SetStaticMesh(I < 3 ? Cube : Sheet.Get());
		Cloud->SetMaterial(0, Material(Names[I]));
		Cloud->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Cloud->SetCastShadow(false);
		Cloud->SetCanEverAffectNavigation(false);
		if (I >= 3)
		{
			Cloud->SetNumCustomDataFloats(4);
			// Fire shines through its own smoke.
			Cloud->SetTranslucentSortPriority(I - 3);
		}
		Cloud->SetupAttachment(RootComponent);
		Cloud->RegisterComponent();
		Cloud->AddInstances(Nothing, false, true);
		Clouds.Add(Cloud);
	}
	MakeSamples();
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
	for (int32 I = 0; I < 3; I++)
	{
		UPointLightComponent* Light = NewObject<UPointLightComponent>(this);
		Light->SetMobility(EComponentMobility::Movable);
		Light->SetCastShadows(false);
		Light->SetAttenuationRadius(2200.f);
		Light->SetSourceRadius(60.f);
		Light->SetLightColor(FLinearColor(1.f, 0.36f, 0.09f));
		Light->SetIntensityUnits(ELightUnits::Candelas);
		Light->SetIntensity(0.f);
		Light->SetupAttachment(RootComponent);
		Light->RegisterComponent();
		Light->SetAbsolute(true, true, true);
		FireLights.Add(Light);
	}
	Fading = NewObject<USoundAttenuation>(this);
	Fading->Attenuation.AttenuationShapeExtents = FVector(1000.f, 0.f, 0.f);
	Fading->Attenuation.FalloffDistance = 60000.f;
}

void AZoomiesEffects::Throw(zbeam::Bit Bit, int32 Count, const FVector& At, const FVector& Along, float Force, float Scale)
{
	// The ground below decides where grit bounces and dust rolls. One trace a burst is enough.
	float Floor = -1e9f;
	if (!zbeam::soft(Bit) || Bit == zbeam::Bit::Dust)
	{
		FHitResult Hit;
		FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesFloor), true);
		if (GetWorld()->LineTraceSingleByChannel(Hit, At + Along * 30.0, At - FVector(0.0, 0.0, 6000.0), ECC_Visibility, Params))
		{
			Floor = float(Hit.ImpactPoint.Z * 0.01) + 0.02f;
		}
	}
	Motes.burst(Bit, Count, ZoomiesMesh::ToCore(At), ZoomiesMesh::ToCoreDirection(Along), Force, Floor, Dice, Scale);
}

void AZoomiesEffects::Explode(const FVector& At, float Scale)
{
	float Floor = float(At.Z * 0.01) - 3.f;
	FHitResult Hit;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesFloor), true);
	if (GetWorld()->LineTraceSingleByChannel(Hit, At + FVector(0.0, 0.0, 60.0), At - FVector(0.0, 0.0, 6000.0), ECC_Visibility, Params))
	{
		Floor = float(Hit.ImpactPoint.Z * 0.01) + 0.02f;
	}
	Motes.explode(ZoomiesMesh::ToCore(At), Floor, Dice, Scale);
}

void AZoomiesEffects::Settle(const FVector& At, const FVector2D& Size)
{
	UMaterialInterface* Pale = Material(TEXT("M_LaserSettled"));
	if (!Pale)
	{
		return;
	}
	if (Dusty.Num() >= 12)
	{
		if (IsValid(Dusty[0]))
		{
			Dusty[0]->DestroyComponent();
		}
		Dusty.RemoveAt(0);
	}
	if (UDecalComponent* Decal = UGameplayStatics::SpawnDecalAtLocation(this, Pale, FVector(170.0, Size.Y, Size.X), At, FRotator(-90.0, 0.0, 0.0)))
	{
		Decal->SetFadeScreenSize(0.001f);
		Decal->SetFadeIn(0.8f, 7.f);
		Dusty.Add(Decal);
	}
}

void AZoomiesEffects::Burn(const FVector& At, USceneComponent* On, float Size, float Seconds, uint64 Key)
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
	Fire.Key = Key;
}

void AZoomiesEffects::Douse(uint64 Key)
{
	Fires.RemoveAll([Key](const FFire& Fire) { return Fire.Key == Key; });
}

void AZoomiesEffects::Rumble(const FVector& At, float Strength)
{
	APlayerController* Player = GetWorld()->GetFirstPlayerController();
	const UZoomiesSettings* Settings = UZoomiesSettings::Get(this);
	if (!Player || !Player->PlayerCameraManager)
	{
		return;
	}
	const float Away = float(FVector::Dist(At, Player->PlayerCameraManager->GetCameraLocation()));
	const float Felt = Strength / (1.f + FMath::Square(Away / 3500.f)) * float(Settings ? Settings->GetValue(ZoomiesSettings::CameraShake) : 1.0);
	if (Felt > 0.04f)
	{
		Player->PlayerCameraManager->StartCameraShake(UZoomiesRumble::StaticClass(), FMath::Min(Felt, 2.5f));
	}
}

float AZoomiesEffects::Loudness(const UObject* WorldContext)
{
	const UZoomiesSettings* Settings = UZoomiesSettings::Get(WorldContext);
	return Settings ? float(Settings->GetValue(ZoomiesSettings::LaserVolume) * 2.0) : 1.f;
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
	Volume *= Loudness(this);
	USoundBase* Noise = Volume > 0.f ? Sound(*Name.ToString()) : nullptr;
	if (Noise)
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
		Fire.Age += DeltaTime;
		Fire.Wait -= DeltaTime;
		Fire.SmokeWait -= DeltaTime;
		const FVector At = Fire.bAttached ? Fire.On->GetComponentTransform().TransformPosition(Fire.At) : Fire.At;
		// Catches, burns, and dies down towards the end.
		const float Size = Fire.Size * FMath::Clamp(Fire.Left * 0.12f, 0.3f, 1.f) * FMath::Clamp(0.45f + Fire.Age * 0.3f, 0.f, 1.f);
		if (Fire.Wait <= 0.f)
		{
			// Many tongues of all sizes, deep between the rubble, instead of one torch on top.
			Fire.Wait = Dice.in(0.06f, 0.15f);
			const float Turn = Dice.in(0.f, UE_TWO_PI), Far = Dice.in(0.f, 1.f);
			const FVector Spot = At + FVector(FMath::Cos(Turn), FMath::Sin(Turn), 0.0) * Far * 115.0 * Size - FVector(0.0, 0.0, 35.0 * Size);
			Throw(zbeam::Bit::Flame, 1, Spot, FVector::UpVector, 1.5f, Size * Dice.in(0.35f, 1.05f) * (1.f - 0.45f * Far));
			if (Dice.in(0.f, 1.f) < 0.3f)
			{
				Throw(zbeam::Bit::Ember, 1, Spot + FVector(0.0, 0.0, 80.0 * Size), FVector::UpVector, 5.f);
			}
		}
		if (Fire.SmokeWait <= 0.f)
		{
			// Close enough together to read as one column.
			Fire.SmokeWait = Dice.in(0.22f, 0.34f) * FMath::Max(1.f, Fires.Num() / 7.f);
			Throw(zbeam::Bit::Column, 1, At + FVector(Dice.in(-70.f, 70.f), Dice.in(-70.f, 70.f), 120.0 * Size), FVector::UpVector, 3.5f, FMath::Max(0.45f, Size));
		}
	}
	// The three fires nearest to the camera light what is around them.
	{
		const APlayerController* Player = GetWorld()->GetFirstPlayerController();
		const FVector Eye = Player && Player->PlayerCameraManager ? Player->PlayerCameraManager->GetCameraLocation() : FVector::ZeroVector;
		TArray<TPair<double, const FFire*>> Near;
		for (const FFire& Fire : Fires)
		{
			const FVector At = Fire.bAttached && Fire.On.IsValid() ? Fire.On->GetComponentTransform().TransformPosition(Fire.At) : Fire.At;
			Near.Emplace(FVector::DistSquared(At, Eye), &Fire);
		}
		Near.Sort([](const TPair<double, const FFire*>& A, const TPair<double, const FFire*>& B) { return A.Key < B.Key; });
		const double Now = GetWorld()->GetTimeSeconds();
		for (int32 I = 0; I < FireLights.Num(); I++)
		{
			if (I >= Near.Num() || Near[I].Key > FMath::Square(25000.0))
			{
				FireLights[I]->SetIntensity(0.f);
				continue;
			}
			const FFire& Fire = *Near[I].Value;
			const FVector At = Fire.bAttached && Fire.On.IsValid() ? Fire.On->GetComponentTransform().TransformPosition(Fire.At) : Fire.At;
			const float Flicker = 0.75f + 0.25f * float(FMath::PerlinNoise1D(float(Now * 7.0) + I * 31.f)) + 0.15f * float(FMath::PerlinNoise1D(float(Now * 19.0) + I * 17.f));
			FireLights[I]->SetWorldLocation(At + FVector(0.0, 0.0, 130.0 * Fire.Size));
			FireLights[I]->SetIntensity(42000.f * Fire.Size * Flicker * FMath::Clamp(Fire.Left * 0.3f, 0.f, 1.f));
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
	ShowSamples(DeltaTime);
}

// Unreal makes a material ready only once something is drawn with it, and shows a grey grid until then. What has no size is not drawn.
// So a speck of everything, a tenth of a millimetre wide, floats ahead of the camera for the first while.
void AZoomiesEffects::MakeSamples()
{
	constexpr double Speck = 0.0001;
	UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
	UStaticMesh* Tube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	const auto Add = [this](USceneComponent* Sample)
	{
		Sample->SetMobility(EComponentMobility::Movable);
		Sample->SetupAttachment(RootComponent);
		Sample->SetAbsolute(true, true, true);
		if (UPrimitiveComponent* Drawn = Cast<UPrimitiveComponent>(Sample))
		{
			Drawn->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Drawn->SetCanEverAffectNavigation(false);
			Drawn->SetCastShadow(false);
			Drawn->SetWorldScale3D(FVector(Speck));
		}
		Sample->RegisterComponent();
		Samples.Add(Sample);
	};
	// The same meshes as the clouds have, which are copies: Unreal makes other shaders for those.
	for (const UInstancedStaticMeshComponent* Cloud : Clouds)
	{
		UInstancedStaticMeshComponent* Sample = NewObject<UInstancedStaticMeshComponent>(this);
		Sample->SetStaticMesh(Cloud->GetStaticMesh());
		Sample->SetMaterial(0, Cloud->GetMaterial(0));
		Sample->SetNumCustomDataFloats(Cloud->NumCustomDataFloats);
		Sample->AddInstance(FTransform::Identity);
		Add(Sample);
	}
	const auto AddPlain = [&](UStaticMesh* Mesh, const TCHAR* Name, const TCHAR* Over = nullptr)
	{
		UStaticMeshComponent* Sample = NewObject<UStaticMeshComponent>(this);
		Sample->SetStaticMesh(Mesh);
		Sample->SetMaterial(0, Material(Name));
		if (Over)
		{
			Sample->SetOverlayMaterial(Material(Over));
		}
		Add(Sample);
	};
	AddPlain(Tube, TEXT("M_LaserCore"));
	AddPlain(Tube, TEXT("M_LaserHalo"));
	AddPlain(Cube, TEXT("M_LaserFlare"));
	AddPlain(Cube, TEXT("M_LaserRim"));
	AddPlain(Cube, TEXT("M_LaserGrit"), TEXT("M_LaserChar"));
	for (const TCHAR* Name : {TEXT("M_LaserScorch"), TEXT("M_LaserGlow"), TEXT("M_LaserSettled")})
	{
		UDecalComponent* Sample = NewObject<UDecalComponent>(this);
		Sample->SetDecalMaterial(Material(Name));
		Sample->DecalSize = FVector(0.1);
		// However small, it is drawn.
		Sample->SetFadeScreenSize(0.f);
		Add(Sample);
	}
}

void AZoomiesEffects::ShowSamples(float DeltaTime)
{
	const APlayerController* Player = GetWorld()->GetFirstPlayerController();
	if (!Player || !Player->PlayerCameraManager)
	{
		return;
	}
	// Where the camera will be when this frame is drawn. After a jump to another place the next frame is right again.
	const FVector Eye = Player->PlayerCameraManager->GetCameraLocation();
	const FVector Spot = Eye + (Eye - LastEye).GetClampedToMaxSize(10000.0) + Player->PlayerCameraManager->GetCameraRotation().Vector() * 5000.0;
	LastEye = Eye;
	// Close to the camera, where no wall or hill can hide it.
	WarmHouses(Spot - Player->PlayerCameraManager->GetCameraRotation().Vector() * 4850.0, DeltaTime);
	if (Samples.IsEmpty())
	{
		return;
	}
	if (SampleSeconds > 60.f)
	{
		for (USceneComponent* Sample : Samples)
		{
			Sample->DestroyComponent();
		}
		Samples.Reset();
		return;
	}
	for (USceneComponent* Sample : Samples)
	{
		Sample->SetWorldLocation(Spot);
	}
	if (const UPrimitiveComponent* First = Cast<UPrimitiveComponent>(Samples[0]); First && First->WasRecentlyRendered())
	{
		SampleSeconds += DeltaTime;
	}
}

namespace
{
	TAutoConsoleVariable<int32> WarmAhead(TEXT("zoomies.LaserWarm"), 1, TEXT("0 makes materials of houses ready only when one is hit, to test that nothing unready shows"));

	bool IsCompilingShaders()
	{
		return GShaderCompilingManager && GShaderCompilingManager->GetNumRemainingJobs() + GShaderCompilingManager->GetNumPendingJobs() > 0;
	}
}

bool AZoomiesEffects::IsWarming() const
{
	for (const TPair<TObjectPtr<UStaticMeshComponent>, float>& One : HouseSamples)
	{
		if (One.Value < 1.f)
		{
			return true;
		}
	}
	return !HouseSamples.IsEmpty() && IsCompilingShaders();
}

// A whole house of the test area is drawn by Nanite, a broken one is not, and for that its materials need other shaders.
// So each material of the houses near him is drawn once the other way before the laser can get there.
void AZoomiesEffects::WarmHouses(const FVector& Spot, float DeltaTime)
{
	constexpr float Reach = 12000.f, Every = 1.f, Long = 20.f; // centimetres, seconds
	for (auto It = HouseSamples.CreateIterator(); It; ++It)
	{
		UStaticMeshComponent* Sample = It.Key();
		if (!Sample || (It.Value() > Long && !IsCompilingShaders()))
		{
			if (Sample)
			{
				Sample->DestroyComponent();
			}
			It.RemoveCurrent();
			continue;
		}
		Sample->SetWorldLocation(Spot);
		if (Sample->WasRecentlyRendered())
		{
			It.Value() += DeltaTime;
		}
	}
	NextWarm -= DeltaTime;
	if (NextWarm > 0.f || !WarmAhead.GetValueOnGameThread())
	{
		return;
	}
	NextWarm = Every;
	WarmAround(LastEye, Reach);
}

void AZoomiesEffects::WarmAround(const FVector& At, float Reach)
{
	TArray<FOverlapResult> Near;
	GetWorld()->OverlapMultiByObjectType(Near, At, FQuat::Identity, FCollisionObjectQueryParams(FCollisionObjectQueryParams::AllObjects), FCollisionShape::MakeSphere(Reach));
	UStaticMesh* Cube = nullptr;
	for (const FOverlapResult& One : Near)
	{
		const UStaticMeshComponent* House = Cast<UStaticMeshComponent>(One.GetComponent());
		if (!House || !House->ComponentHasTag(UZoomiesBreakableComponent::Tag) || !House->GetStaticMesh() || !House->GetStaticMesh()->HasValidNaniteData())
		{
			continue;
		}
		for (int32 I = 0; I < House->GetNumMaterials(); ++I)
		{
			// Those that differ only in numbers and pictures share their shaders.
			UMaterialInterface* Skin = House->GetMaterial(I);
			while (const UMaterialInstance* Copy = Cast<UMaterialInstance>(Skin))
			{
				if (Copy->bHasStaticPermutationResource || !Copy->Parent)
				{
					break;
				}
				Skin = Copy->Parent;
			}
			bool bKnown = !Skin;
			if (Skin)
			{
				Warm.Add(Skin, &bKnown);
			}
			if (bKnown)
			{
				continue;
			}
			Cube = Cube ? Cube : LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
			UStaticMeshComponent* Sample = NewObject<UStaticMeshComponent>(this);
			Sample->SetStaticMesh(Cube);
			Sample->SetMaterial(0, Skin);
			Sample->SetMobility(EComponentMobility::Movable);
			Sample->SetupAttachment(RootComponent);
			Sample->SetAbsolute(true, true, true);
			Sample->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Sample->SetCanEverAffectNavigation(false);
			Sample->SetCastShadow(false);
			Sample->SetWorldScale3D(FVector(0.0001));
			Sample->SetWorldLocation(LastEye);
			Sample->RegisterComponent();
			HouseSamples.Add(Sample, 0.f);
			UE_LOG(LogTemp, Display, TEXT("Laser: makes %s ready."), *Skin->GetName());
		}
	}
}

void AZoomiesEffects::DrawMotes()
{
	struct FOne
	{
		FTransform Place;
		double Away = 0.0;
		FVector4f Paint = FVector4f(0.f, 0.f, 0.f, 0.f); // picture, strength, and what else the material asks for
	};
	const FTransform Gone(FQuat::Identity, GetActorLocation(), FVector::ZeroVector);
	FVector Eye = GetActorLocation();
	FVector Up = FVector::UpVector;
	if (const APlayerController* Player = GetWorld()->GetFirstPlayerController(); Player && Player->PlayerCameraManager)
	{
		Eye = Player->PlayerCameraManager->GetCameraLocation();
		Up = Player->PlayerCameraManager->GetCameraRotation().RotateVector(FVector::UpVector);
	}
	TArray<FOne> Lists[Kinds];
	for (const zbeam::Mote& M : Motes.all())
	{
		if (M.age < 0.f)
		{
			continue;
		}
		const int32 Kind = M.bit == zbeam::Bit::Flame ? 4 : M.bit == zbeam::Bit::Blast ? 5 : M.bit == zbeam::Bit::Ember ? 0 : FMath::Min(int32(M.bit), 3);
		TArray<FOne>& List = Lists[Kind];
		const float Age = M.age / M.life;
		FVector At = ZoomiesMesh::FromCore(M.at);
		if (!zbeam::soft(M.bit))
		{
			const FVector Speed = ZoomiesMesh::FromCoreDirection(M.speed);
			FQuat Turn(FVector(0.57735, 0.57735, 0.57735), M.age * 9.0 + M.life * 40.0);
			FVector Size = FVector(M.size, M.size, M.bit == zbeam::Bit::Glass ? M.size * 0.1 : M.size * 0.7) * FMath::Min(1.f, (1.f - Age) * 5.f);
			if (M.bit == zbeam::Bit::Ember)
			{
				// Glows up and down.
				Size *= 0.6 + 0.4 * FMath::Sin(M.age * 23.0 + M.turn * 9.0);
			}
			if (M.bit == zbeam::Bit::Spark)
			{
				Turn = FRotationMatrix::MakeFromX(Speed).ToQuat();
				Size = FVector(M.size * 0.5 + Speed.Size() * 0.03, M.size * 0.5, M.size * 0.5) * (1.0 - Age);
			}
			// The engine's basic shapes are one metre wide.
			List.Add({FTransform(Turn, At, Size)});
			continue;
		}

		float Size = M.size, Roll = M.turn;
		FVector4f Paint(FMath::Min(Age * 63.f, 62.99f), 1.f, 0.f, 0.f);
		switch (M.bit)
		{
		case zbeam::Bit::Flame:
			// One picture after another out of an endless fire, beginning anywhere.
			Paint.X = FMath::Fmod((M.turn + UE_PI) * 10.f + M.age * 26.f, 63.99f);
			Paint.Y = FMath::Min(1.f, FMath::Min(M.age * 6.f, (M.life - M.age) * 3.f));
			Paint.Z = 1.6f;
			Roll *= 0.05f;
			At.Z += Size * 32.0;
			break;
		case zbeam::Bit::Blast:
			// Fast at first.
			Paint.X = FMath::Min(FMath::Pow(Age, 0.75f) * 63.f, 62.99f);
			Paint.Z = 2.6f;
			Roll *= 0.08f;
			break;
		default:
			Size *= (0.6f + 0.5f * FMath::Sqrt(Age)) * (1.f + (M.grow - 1.f) * FMath::Pow(Age, 0.7f));
			Paint.Y = FMath::Min(1.f, M.age * 6.f) * FMath::Min(1.f, (1.f - Age) * 2.5f);
			// How light, and how brown.
			Paint.Z = M.bit == zbeam::Bit::Column ? 0.045f + 0.2f * Age : M.bit == zbeam::Bit::Smoke ? 0.07f : M.bit == zbeam::Bit::Steam ? 0.85f : 0.27f;
			Paint.W = M.bit == zbeam::Bit::Dust || M.bit == zbeam::Bit::Billow ? 1.f : 0.f;
			if (M.bit == zbeam::Bit::Column)
			{
				Paint.X = 5.f + Age * 57.9f;
				Paint.Y = FMath::Min(1.f, M.age * 1.6f) * FMath::Pow(1.f - Age, 0.8f) * 0.8f;
				Paint.W = 0.7f * (1.f - Age); // brownish while it is thick
			}
			if (M.bit == zbeam::Bit::Billow)
			{
				Paint.X = 7.f + Age * 55.9f;
				Paint.Y = FMath::Min(1.f, M.age * 2.2f) * FMath::Min(1.f, (1.f - Age) * 1.5f) * 0.9f;
			}
			if (M.bit == zbeam::Bit::Dust)
			{
				// Spread out from the start.
				Paint.X = 9.f + Age * 53.9f;
				Paint.Y *= 0.85f;
			}
			if (M.bit == zbeam::Bit::Steam)
			{
				Paint.Y *= 0.6f;
			}
			break;
		}
		const FVector Way = Eye - At;
		const double Away = Way.Size();
		// A cloud he flies through would be a grey wall right before his eyes.
		Paint.Y *= float(FMath::Clamp((Away - Size * 20.0) / (Size * 45.0), 0.0, 1.0));
		if (Paint.Y < 0.01f || Away < 1.0)
		{
			continue;
		}
		const FVector Face = Way / Away;
		const FVector Right = FVector::CrossProduct(Face, Up).GetSafeNormal(UE_SMALL_NUMBER, FVector::RightVector);
		const FVector Down = FVector::CrossProduct(Face, Right);
		const double C = FMath::Cos(Roll), S = FMath::Sin(Roll);
		const FQuat Turn(FMatrix(Right * C + Down * S, Down * C - Right * S, Face, FVector::ZeroVector));
		List.Add({FTransform(Turn, At, FVector(Size)), Away, Paint});
	}
	for (int32 I = 0; I < Kinds; I++)
	{
		TArray<FOne>& List = Lists[I];
		if (I >= 3)
		{
			// Unreal keeps the order of copies that let light through, so the farthest come first.
			List.Sort([](const FOne& A, const FOne& B) { return A.Away > B.Away; });
			if (List.Num() > MostOfAKind)
			{
				List.RemoveAt(0, List.Num() - MostOfAKind);
			}
		}
		const int32 Now = FMath::Min(List.Num(), MostOfAKind), All = FMath::Max(Now, Shown[I]);
		if (All == 0)
		{
			continue;
		}
		TArray<FTransform> Places;
		TArray<float> Paints;
		for (int32 K = 0; K < All; K++)
		{
			Places.Add(K < Now ? List[K].Place : Gone);
			if (I >= 3)
			{
				const FVector4f Paint = K < Now ? List[K].Paint : FVector4f(0.f, 0.f, 0.f, 0.f);
				Paints.Append({Paint.X, Paint.Y, Paint.Z, Paint.W});
			}
		}
		if (I >= 3)
		{
			Clouds[I]->SetCustomData(0, All - 1, Paints, false);
		}
		Clouds[I]->BatchUpdateInstancesTransforms(0, Places, true, true, true);
		Shown[I] = Now;
	}
}
