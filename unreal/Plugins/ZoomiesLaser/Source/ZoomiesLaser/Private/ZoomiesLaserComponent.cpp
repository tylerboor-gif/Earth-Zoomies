#include "ZoomiesLaserComponent.h"

#include "Components/AudioComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Core/Beam.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInterface.h"
#include "ZoomiesActors.h"
#include "ZoomiesDamage.h"
#include "ZoomiesMesh.h"
#include "ZoomiesSettings.h"
#include "ZoomiesStage.h"

namespace
{
	const FName LaserUsed(TEXT("LaserUsed"));
}

struct FZoomiesLaserMind
{
	zbeam::Brain Brain;
	std::vector<zbeam::Event> Events;
};

UZoomiesLaserComponent::UZoomiesLaserComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	// After he has moved and the camera has followed.
	PrimaryComponentTick.TickGroup = TG_PostUpdateWork;
}

void UZoomiesLaserComponent::BeginPlay()
{
	Super::BeginPlay();
	Mind = MakePimpl<FZoomiesLaserMind>();
	MakeParts();
}

void UZoomiesLaserComponent::EndPlay(const EEndPlayReason::Type Reason)
{
	if (Hum)
	{
		Hum->Stop();
	}
	if (Sizzle)
	{
		Sizzle->Stop();
	}
	Super::EndPlay(Reason);
}

void UZoomiesLaserComponent::MakeParts()
{
	AActor* Owner = GetOwner();
	USceneComponent* Root = Owner ? Owner->GetRootComponent() : nullptr;
	if (!Root)
	{
		return;
	}
	UStaticMesh* Tube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	UStaticMesh* Ball = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	const auto MakePart = [&](UStaticMesh* Shape, const TCHAR* Material)
	{
		UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(Owner);
		Part->SetStaticMesh(Shape);
		Part->SetMaterial(0, AZoomiesEffects::Material(Material));
		Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Part->SetCastShadow(false);
		Part->SetupAttachment(Root);
		Part->SetAbsolute(true, true, true);
		Part->RegisterComponent();
		Part->SetVisibility(false);
		return Part;
	};
	for (int32 Eye = 0; Eye < 2; Eye++)
	{
		Cores.Add(MakePart(Tube, TEXT("M_LaserCore")));
		Halos.Add(MakePart(Tube, TEXT("M_LaserHalo")));
	}
	Flare = MakePart(Ball, TEXT("M_LaserFlare"));
	const auto MakeLight = [&](float Radius)
	{
		UPointLightComponent* Light = NewObject<UPointLightComponent>(Owner);
		Light->SetMobility(EComponentMobility::Movable);
		Light->SetCastShadows(false);
		Light->SetAttenuationRadius(Radius);
		Light->SetLightColor(FLinearColor(1.f, 0.12f, 0.05f));
		// Candelas, against a real sun of a hundred thousand lux.
		Light->SetIntensityUnits(ELightUnits::Candelas);
		Light->SetIntensity(0.f);
		Light->SetupAttachment(Root);
		Light->SetAbsolute(true, true, true);
		Light->RegisterComponent();
		return Light;
	};
	ImpactLight = MakeLight(2500.f);
	// Reaches his cheeks and brows, but not the back of his head: hair lets light through and would glow like a cap.
	EyeLight = MakeLight(25.f);
	const auto MakeLoop = [&](const TCHAR* Name)
	{
		UAudioComponent* Loop = NewObject<UAudioComponent>(Owner);
		Loop->bAutoActivate = false;
		Loop->bAllowSpatialization = false;
		Loop->SetSound(AZoomiesEffects::Sound(Name));
		Loop->SetupAttachment(Root);
		Loop->RegisterComponent();
		return Loop;
	};
	Hum = MakeLoop(TEXT("Hum"));
	Sizzle = MakeLoop(TEXT("Sizzle"));
}

USkeletalMeshComponent* UZoomiesLaserComponent::FindFace() const
{
	static const FName LeftEye(TEXT("eye_l"));
	USkeletalMeshComponent* Any = nullptr;
	TInlineComponentArray<USkeletalMeshComponent*> Meshes(GetOwner());
	for (USkeletalMeshComponent* Mesh : Meshes)
	{
		if (Mesh->DoesSocketExist(LeftEye))
		{
			return Mesh;
		}
		Any = Any ? Any : Mesh;
	}
	return Any;
}

void UZoomiesLaserComponent::FindEyes(const FVector& Forward, FVector& Left, FVector& Right) const
{
	static const FName LeftEye(TEXT("eye_l")), RightEye(TEXT("eye_r")), Head(TEXT("head"));
	const USkeletalMeshComponent* Face = FindFace();
	if (Face && Face->DoesSocketExist(LeftEye) && Face->DoesSocketExist(RightEye))
	{
		Left = Face->GetSocketLocation(LeftEye);
		Right = Face->GetSocketLocation(RightEye);
		return;
	}
	// Until the head has eye points: roughly where they would be.
	const FVector Middle = Face && Face->DoesSocketExist(Head)
		? Face->GetSocketLocation(Head) + Forward * 10.0 + FVector(0.0, 0.0, 6.0)
		: GetOwner()->GetActorLocation() + FVector(0.0, 0.0, 70.0) + Forward * 10.0;
	const FVector Side = FVector::CrossProduct(FVector::UpVector, Forward).GetSafeNormal(UE_SMALL_NUMBER, FVector::RightVector) * 3.2;
	Left = Middle - Side;
	Right = Middle + Side;
}

void UZoomiesLaserComponent::SetOn(bool bNowOn)
{
	if (bOn == bNowOn)
	{
		return;
	}
	bOn = bNowOn;
	if (bOn)
	{
		bHint = false;
		if (UZoomiesSettings* Settings = UZoomiesSettings::Get(this))
		{
			Settings->SetSeen(LaserUsed);
		}
	}
	if (USoundBase* Click = AZoomiesEffects::Sound(bOn ? TEXT("On") : TEXT("Off")))
	{
		UGameplayStatics::PlaySound2D(this, Click, 0.7f * AZoomiesEffects::Loudness(this));
	}
	if (Hum && !bPaused)
	{
		bOn ? Hum->FadeIn(0.15f, 0.55f) : Hum->FadeOut(0.2f, 0.f);
	}
	OnSwitched.Broadcast(bOn);
}

void UZoomiesLaserComponent::SetPaused(bool bNowPaused)
{
	if (bPaused == bNowPaused)
	{
		return;
	}
	bPaused = bNowPaused;
	if (bPaused)
	{
		if (Hum)
		{
			Hum->Stop();
		}
		if (Sizzle)
		{
			Sizzle->Stop();
		}
	}
	else if (Hum && bOn)
	{
		Hum->FadeIn(0.15f, 0.55f);
	}
	// The sizzle comes back by itself as soon as something burns again.
}

void UZoomiesLaserComponent::LookForHint(float DeltaTime)
{
	HintWait -= DeltaTime;
	if (HintWait > 0.f)
	{
		return;
	}
	HintWait = 0.25f;
	bHint = false;
	const UZoomiesSettings* Settings = UZoomiesSettings::Get(this);
	const UZoomiesStage* Stage = UZoomiesStage::Get(this);
	const UZoomiesDamage* Damage = UZoomiesDamage::Get(this);
	const APawn* Pawn = Cast<APawn>(GetOwner());
	const APlayerController* Player = Pawn ? Cast<APlayerController>(Pawn->GetController()) : nullptr;
	if (bOn || bPaused || !Player || !Damage || (Settings && Settings->HasSeen(LaserUsed)) || (Stage && Stage->GetStage() != EZoomiesStage::Free))
	{
		HintSeen = 0.f;
		return;
	}
	FVector Eye;
	FRotator Look;
	Player->GetPlayerViewPoint(Eye, Look);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesLaserHint), true, Pawn);
	Params.bReturnFaceIndex = true;
	FHitResult Hit;
	bool bSomething = false;
	if (GetWorld()->LineTraceSingleByChannel(Hit, Eye, Eye + Look.Vector() * 40000.0, ECC_Visibility, Params))
	{
		const EZoomiesKind Kind = Damage->Identify(Hit, Look.Vector()).Target.Kind;
		bSomething = Kind == EZoomiesKind::Building || Kind == EZoomiesKind::Car || Kind == EZoomiesKind::Tree;
	}
	// A glance to the side doesn't count, nor does it take the hint away at once.
	HintSeen = FMath::Clamp(HintSeen + (bSomething ? 0.25f : -0.125f), 0.f, 2.f);
	bHint = HintSeen >= 1.f;
}

void UZoomiesLaserComponent::DrawBeam(int32 Eye, const FVector& From, const FVector& To, float Time)
{
	const FVector Way = To - From;
	const double Length = Way.Size();
	const bool bShow = Glow > 0.02f && Length > 1.0;
	Cores[Eye]->SetVisibility(bShow);
	Halos[Eye]->SetVisibility(bShow);
	if (!bShow)
	{
		return;
	}
	const FQuat Turn = FRotationMatrix::MakeFromZ(Way).ToQuat();
	// A quick flutter, different for each eye.
	const double Flutter = 1.0 + 0.12 * FMath::Sin(Time * 71.0 + Eye * 2.0) + 0.08 * FMath::Sin(Time * 173.0 + Eye);
	// The engine's cylinder is one metre long and wide. Its material stretches it, and makes it equally thin on the screen near and far.
	for (UStaticMeshComponent* Part : {Cores[Eye].Get(), Halos[Eye].Get()})
	{
		Part->SetWorldTransform(FTransform(Turn, From + Way * (50.0 / Length)));
		Part->SetBoundsScale(float(FMath::Max(1.0, Length * 0.025)));
		Part->SetCustomPrimitiveDataFloat(0, float(Glow * Flutter));
		Part->SetCustomPrimitiveDataFloat(1, float(Length));
	}
}

void UZoomiesLaserComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	LookForHint(DeltaTime);
	UZoomiesDamage* Damage = UZoomiesDamage::Get(this);
	AActor* Owner = GetOwner();
	if (!Mind || !Damage || !Owner || Cores.Num() < 2)
	{
		return;
	}
	const float Before = Glow;
	Glow = FMath::FInterpConstantTo(Glow, bOn ? 1.f : 0.f, DeltaTime, bOn ? 9.f : 6.f);
	if (Glow <= 0.f && Before <= 0.f)
	{
		return;
	}
	if (Glow != Before)
	{
		// He is made of several meshes, all with eye points; only one has the eyes' material.
		TInlineComponentArray<USkeletalMeshComponent*> Meshes(Owner);
		for (USkeletalMeshComponent* Mesh : Meshes)
		{
			Mesh->SetScalarParameterValueOnMaterials(TEXT("LaserGlow"), Glow);
		}
	}

	FVector Eye = Owner->GetActorLocation();
	FRotator Look = Owner->GetActorRotation();
	const APawn* Pawn = Cast<APawn>(Owner);
	if (const APlayerController* Player = Pawn ? Cast<APlayerController>(Pawn->GetController()) : nullptr)
	{
		// While something else is watched, such as a camera beside him, he goes on looking where he looked.
		if (Player->GetViewTarget() == Owner)
		{
			Player->GetPlayerViewPoint(Eye, Look);
			LastLook = Look;
			LastEye = Eye - Owner->GetActorLocation();
		}
		else if (!LastEye.IsZero())
		{
			Look = LastLook;
			Eye += LastEye;
		}
	}
	const FVector Forward = Look.Vector();
	FVector Left, Right;
	FindEyes(Forward, Left, Right);
	const FVector Face = (Left + Right) * 0.5;

	// First what the player looks at, starting beside him so that nothing behind him counts;
	// then whether his eyes can see it.
	FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesLaser), true, Owner);
	Params.bReturnFaceIndex = true;
	const UWorld* World = GetWorld();
	const FVector Start = Eye + Forward * FMath::Max(0.0, FVector::DotProduct(Face - Eye, Forward));
	FVector Aim = Start + Forward * Reach;
	FHitResult Hit;
	if (World->LineTraceSingleByChannel(Hit, Start, Aim, ECC_Visibility, Params))
	{
		Aim = Hit.ImpactPoint;
	}
	const FVector Way = (Aim - Face).GetSafeNormal(UE_SMALL_NUMBER, Forward);
	FVector End = Aim;
	const bool bHit = World->LineTraceSingleByChannel(Hit, Face, Aim + Way * 50.0, ECC_Visibility, Params);
	if (bHit)
	{
		End = Hit.ImpactPoint;
	}
	const float Time = float(World->GetTimeSeconds());
	DrawBeam(0, Left, End, Time);
	DrawBeam(1, Right, End, Time);
	const bool bFlare = bHit && Glow > 0.02f;
	Flare->SetVisibility(bFlare);
	if (bFlare)
	{
		// As big on the screen from half a kilometre as from across the street.
		const double Wide = (18.0 + FVector::Dist(Eye, End) * 0.02) * Glow * (1.0 + 0.15 * FMath::Sin(Time * 61.0) + 0.1 * FMath::Sin(Time * 147.0));
		Flare->SetWorldTransform(FTransform(FQuat::Identity, End - Way * 10.0, FVector(Wide * 0.02)));
	}
	EyeLight->SetWorldLocation(Face + Way * 12.0);
	EyeLight->SetIntensity(800.f * Glow);
	ImpactLight->SetWorldLocation(End - Way * 40.0);
	ImpactLight->SetIntensity(bHit ? 100000.f * Glow * (0.8f + 0.2f * FMath::Sin(Time * 57.f)) : 0.f);

	const bool bBurning = bOn && bHit && !bPaused;
	if (const float Now = AZoomiesEffects::Loudness(this); Now != Loud)
	{
		// The setting may change while they sound.
		Loud = Now;
		for (UAudioComponent* Loop : {Hum.Get(), Sizzle.Get()})
		{
			if (Loop)
			{
				Loop->SetVolumeMultiplier(FMath::Max(Loud, 0.001f));
			}
		}
	}
	if (Sizzle && Sizzle->Sound && bBurning != Sizzle->IsPlaying())
	{
		bBurning ? Sizzle->FadeIn(0.05f, 0.5f) : Sizzle->Stop();
	}

	if (bPaused)
	{
		// What was heating up keeps its heat.
		return;
	}

	zbeam::Contact Contact;
	FZoomiesFound Found;
	if (bBurning)
	{
		Found = Damage->Identify(Hit, Way);
		Contact.on = true;
		Contact.key = Found.Target.Key;
		switch (Found.Target.Kind)
		{
		case EZoomiesKind::Ground: Contact.kind = zbeam::Kind::Ground; break;
		case EZoomiesKind::Building: Contact.kind = zbeam::Kind::Building; break;
		case EZoomiesKind::Car: Contact.kind = zbeam::Kind::Car; break;
		case EZoomiesKind::Tree: Contact.kind = zbeam::Kind::Tree; break;
		case EZoomiesKind::Prop: Contact.kind = zbeam::Kind::Prop; break;
		case EZoomiesKind::Water: Contact.kind = zbeam::Kind::Water; break;
		}
		Contact.at = ZoomiesMesh::ToCore(Hit.ImpactPoint);
		Contact.normal = ZoomiesMesh::ToCoreDirection(Hit.ImpactNormal);
		Contact.distance = float((Hit.ImpactPoint - Face).Size() * 0.01);
	}
	Mind->Events.clear();
	Mind->Brain.step(DeltaTime, Contact, Mind->Events);
	for (const zbeam::Event& Event : Mind->Events)
	{
		const float Size = Event.size * 100.f;
		switch (Event.what)
		{
		case zbeam::What::Scorch: Damage->Scorch(Found, Size); break;
		case zbeam::What::Burst: Damage->Break(Found, Size, true); break;
		case zbeam::What::Ignite: Damage->Ignite(Found); break;
		case zbeam::What::Topple: Damage->Topple(Found); break;
		case zbeam::What::Explode: Damage->Explode(Found); break;
		case zbeam::What::Shove: Damage->Shove(Found, 500.f); break;
		case zbeam::What::Crater: Damage->Crater(Found); break;
		case zbeam::What::Steam: Damage->Steam(Found); break;
		}
	}
	if (bBurning && Contact.kind != zbeam::Kind::Water)
	{
		Damage->Sparks(Hit.ImpactPoint, Hit.ImpactNormal, DeltaTime);
	}
}
