#include "ZoomiesCharacterComponent.h"

#include "../Core/FlyerMoves.h"
#include "Animation/AnimSequence.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "GameFramework/Actor.h"
#include "ZoomiesCharacterAnim.h"
#include "ZoomiesChaseCameraComponent.h"
#include "ZoomiesChuteComponent.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesHairComponent.h"
#include "ZoomiesPantsComponent.h"

DEFINE_LOG_CATEGORY_STATIC(LogZoomiesCharacter, Log, All);

namespace
{
	template <typename T>
	T* FindArt(const FString& Folder, const FString& Name)
	{
		const FString Path = FString::Printf(TEXT("/ZoomiesFlyer/Flyer/%s/%s.%s"), *Folder, *Name, *Name);
		T* Found = LoadObject<T>(nullptr, *Path, nullptr, LOAD_NoWarn | LOAD_Quiet);
		// Unreal itself stops the whole game when it shows a mesh that has lost its skeleton.
		const bool bWhole = Found && Found->GetSkeleton();
		if (!bWhole) UE_LOG(LogZoomiesCharacter, Error, TEXT("%s %s."), *Name, Found ? TEXT("has no skeleton") : TEXT("is missing"));
		return bWhole ? Found : nullptr;
	}

	flyermodel::Doing ToDoing(EZoomiesMove Move)
	{
		switch (Move)
		{
		case EZoomiesMove::Ground: return flyermodel::Doing::Ground;
		case EZoomiesMove::Fall: return flyermodel::Doing::Fall;
		case EZoomiesMove::Parachute: return flyermodel::Doing::Parachute;
		case EZoomiesMove::HeroLanding: return flyermodel::Doing::HeroLanding;
		case EZoomiesMove::Knockback: return flyermodel::Doing::Knockback;
		case EZoomiesMove::Skipping: return flyermodel::Doing::Skipping;
		case EZoomiesMove::Underwater: return flyermodel::Doing::Underwater;
		// The flight's ninth move, swimming at the surface.
		default: return Move > EZoomiesMove::Underwater ? flyermodel::Doing::Swimming : flyermodel::Doing::Flight;
		}
	}
}

struct UZoomiesCharacterComponent::FImpl
{
	flyermodel::Moves Moves;
	double Clock = 0.0;
	double NextBlink = 2.0;
	double Alarm = 0.0;
	double Strain = 0.0;
	double Fist = 0.0;
};

UZoomiesCharacterComponent::UZoomiesCharacterComponent() : Impl(MakePimpl<FImpl>())
{
	PrimaryComponentTick.bCanEverTick = true;
}

void UZoomiesCharacterComponent::BeginPlay()
{
	Super::BeginPlay();
	AActor* Owner = GetOwner();
	Flight = Owner->FindComponentByClass<UZoomiesFlightComponent>();

	USkeletalMesh* FigureMesh = FindArt<USkeletalMesh>(TEXT("Meshes"), TEXT("SK_Flyer_Body"));
	USkeletalMesh* ClothesMesh = FindArt<USkeletalMesh>(TEXT("Meshes"), TEXT("SK_Flyer_Clothes"));
	USkeletalMesh* HairMesh = FindArt<USkeletalMesh>(TEXT("Meshes"), TEXT("SK_Flyer_Hair"));
	USkeletalMesh* PantsMesh = FindArt<USkeletalMesh>(TEXT("Meshes"), TEXT("SK_Flyer_Pants"));
	TArray<TObjectPtr<UAnimSequence>> Sequences;
	for (const char* Name : flyermodel::ClipNames)
		if (UAnimSequence* Sequence = FindArt<UAnimSequence>(TEXT("Animations"), FString(TEXT("A_Flyer_")) + ANSI_TO_TCHAR(Name)))
			Sequences.Add(Sequence);
	if (!Flight || !FigureMesh || !ClothesMesh || !HairMesh || !PantsMesh || Sequences.Num() != flyermodel::ClipCount)
	{
		UE_LOG(LogZoomiesCharacter, Warning, TEXT("The flyer is not shown: %s. Moves found: %d of %d."),
			Flight ? TEXT("run zoomiesflyer_setup.py to make his assets") : TEXT("his pawn has no flight component"),
			Sequences.Num(), static_cast<int32>(flyermodel::ClipCount));
		SetComponentTickEnabled(false);
		return;
	}

	Camera = Owner->FindComponentByClass<UZoomiesChaseCameraComponent>();

	// The clothes come first and the rest hangs from them: he then casts one sharp shadow of his own, not one for each
	// part. They are also the part that is always in the picture.
	const auto Dress = [this, Owner](USkinnedMeshComponent* Part)
	{
		Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Part->SetVisibility(IsVisible());
		Owner->AddInstanceComponent(Part);
		// His head and hair leave their shadow behind when the camera is at his eyes.
		Part->bCastHiddenShadow = true;
		if (Clothes != Part)
		{
			Part->SetupAttachment(Clothes);
			Part->bUseAttachParentBound = true;
			Part->RegisterComponent();
			return;
		}
		Part->SetupAttachment(this);
		// The files stand on the ground and face Y. The pawn's middle is 92 cm up and it faces X.
		Part->SetRelativeLocationAndRotation(FVector(0.0, 0.0, -92.0), FRotator(0.0, -90.0, 0.0));
		Part->bLightAttachmentsAsGroup = true;
		Part->bCastInsetShadow = true;
		// Otherwise they take the box of the body's collision shapes, and vanish when that is off screen.
		Part->bComponentUseFixedSkelBounds = true;
		Part->SetBoundsScale(2.4f);
		Part->RegisterComponent();
	};

	Clothes = NewObject<USkeletalMeshComponent>(Owner, TEXT("FlyerClothes"));
	Clothes->SetSkeletalMesh(ClothesMesh);
	Dress(Clothes);

	Figure = NewObject<USkeletalMeshComponent>(Owner, TEXT("FlyerFigure"));
	Figure->SetSkeletalMesh(FigureMesh);
	Figure->SetAnimInstanceClass(UZoomiesCharacterAnim::StaticClass());
	// His eyes and hair are needed even when the camera looks away.
	Figure->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
	Dress(Figure);
	Clothes->SetLeaderPoseComponent(Figure);
	// The clothes take his pose, so they move after him. Hanging from them had asked for the opposite as well, and Unreal
	// said so in the log in every frame.
	Figure->RemoveTickPrerequisiteComponent(Clothes);

	UZoomiesHairComponent* NewHair = NewObject<UZoomiesHairComponent>(Owner, TEXT("FlyerHair"));
	NewHair->SetSkinnedAssetAndUpdate(HairMesh);
	// The sun's short shadows, found in the picture, took each lock for a step and drew black grooves and specks.
	NewHair->bCastContactShadow = false;
	Dress(NewHair);
	if (!NewHair->Follow(Figure)) UE_LOG(LogZoomiesCharacter, Warning, TEXT("His hair has no bones to swing."));

	UZoomiesPantsComponent* NewPants = NewObject<UZoomiesPantsComponent>(Owner, TEXT("FlyerPants"));
	NewPants->SetSkinnedAssetAndUpdate(PantsMesh);
	Dress(NewPants);
	if (!NewPants->Follow(Figure)) UE_LOG(LogZoomiesCharacter, Warning, TEXT("His pants do not fit the bones: they will not move."));
	Pants = NewPants;
	Hair = NewHair;

	for (int32 Index = 0; Index < Sequences.Num(); Index++) Impl->Moves.length[Index] = Sequences[Index]->GetPlayLength();
	if (UZoomiesCharacterAnim* Anim = Cast<UZoomiesCharacterAnim>(Figure->GetAnimInstance())) Anim->Sequences = Sequences;

	// Flight first, then the choice of move, then his pose, then his hair and pants.
	AddTickPrerequisiteActor(Owner);
	AddTickPrerequisiteComponent(Flight);
	Figure->AddTickPrerequisiteComponent(this);

	UZoomiesChuteComponent* Chute = NewObject<UZoomiesChuteComponent>(Owner, TEXT("FlyerParachute"));
	Chute->SetupAttachment(this);
	Chute->SetVisibility(IsVisible());
	Owner->AddInstanceComponent(Chute);
	Chute->RegisterComponent();
	Chute->Follow(Figure, Flight);
}

void UZoomiesCharacterComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!Hair || !IsVisible()) return;
	UZoomiesCharacterAnim* Anim = Cast<UZoomiesCharacterAnim>(Figure->GetAnimInstance());
	if (!Anim || Anim->Sequences.Num() != flyermodel::ClipCount) return;

	const FZoomiesFlightState& State = Flight->GetState();
	FVector Location, Velocity;
	Flight->GetTravelForecast(Location, Velocity);
	const FVector Up = GetOwner()->GetActorUpVector();

	flyermodel::Now Now;
	Now.doing = ToDoing(State.Move);
	Now.speed = State.Speed;
	Now.climbing = FVector::DotProduct(Velocity, Up) * 0.01;
	Now.clearance = State.Clearance;
	Now.clumsy = State.Clumsy;
	Now.progress = State.Progress;
	Now.boosting = State.bBoosting;
	Now.openingFall = State.bOpeningFall;
	Now.ownEyes = Camera && Camera->IsFirstPerson();
	// Carried to another place he goes straight up and straight down: headfirst both ways. In between, high above the
	// Earth, his height hardly changes for its size, and he flies flat, seen whole from above.
	Now.diving = State.bDiving || (State.bCarried && FMath::Abs(Now.climbing) > FMath::Max(0.7 * Now.speed, 0.35 * State.Clearance));
	Now.feetDown = State.bFeetDown;
	Impl->Moves.update(DeltaTime, Now);
	SeeThroughHisEyes(Now.ownEyes, State.bOpeningFall);

	Anim->Shares.Reset();
	for (int32 Index = 0; Index < flyermodel::ClipCount; Index++)
	{
		const double Weight = Impl->Moves.weight(Index);
		if (Weight > 0.0) Anim->Shares.Add({Anim->Sequences[Index], Impl->Moves.time(Index), static_cast<float>(Weight)});
	}

	LookAhead(DeltaTime, *Anim);

	Hair->Velocity = Velocity;
	Hair->Up = Up;
	Hair->bAfoot = State.Move == EZoomiesMove::Ground;
	Pants->Velocity = Velocity;
	Pants->Up = Up;
	// At the surface his head is out of the water.
	const double Soaking = 1.0 - FMath::Exp(-4.0 * DeltaTime);
	const bool bUnder = Now.doing == flyermodel::Doing::Underwater, bInWater = bUnder || Now.doing == flyermodel::Doing::Swimming;
	// The clearance ends at the water, and he hangs through it: as a floor it pushed his pants up to the surface.
	Pants->Clearance = bInWater ? 1000.0 : State.Clearance;
	Hair->Wet += ((bUnder ? 1.0 : 0.0) - Hair->Wet) * Soaking;
	Pants->Wet += ((bInWater ? 1.0 : 0.0) - Pants->Wet) * Soaking;
	ShowFace(DeltaTime);
}

/** Hides his head and hair and keeps their shadow. In the first fall two locks still blow into the picture. */
void UZoomiesCharacterComponent::SeeThroughHisEyes(bool bOn, bool bLocks)
{
	bLocks = bLocks && bOn;
	if (bOn != bOwnEyes) Figure->SetHiddenInGame(bOn);
	if (Hair->bHiddenInGame != (bOn && !bLocks)) Hair->SetHiddenInGame(bOn && !bLocks);
	if (Hair->bLoose != bLocks)
	{
		Hair->bLoose = bLocks;
		Hair->SetCastShadow(!bLocks);
	}
	bOwnEyes = bOn;
}

/** His head turns first to where he is going, and his body comes after it. */
void UZoomiesCharacterComponent::LookAhead(double Seconds, UZoomiesCharacterAnim& Anim) const
{
	const FZoomiesFlightState& State = Flight->GetState();
	const FTransform& Mesh = Figure->GetComponentTransform();
	const FVector Target = Mesh.InverseTransformVectorNoScale(Flight->GetAim()).GetSafeNormal();
	const bool bQuiet = bOwnEyes || State.bOpeningFall || State.bCarried || State.bDiving;
	const bool bFlies = State.Move == EZoomiesMove::Flight, bStands = State.Move == EZoomiesMove::Ground;
	UZoomiesCharacterAnim::FLook& Look = Anim.Look;
	Look.Front = Mesh.InverseTransformVectorNoScale(GetForwardVector()).GetSafeNormal();
	const double Settle = flyermodel::closing(3.0, Seconds), Turn = flyermodel::closing(7.0, Seconds);
	Look.FromHead += ((!bQuiet && bFlies ? 0.85 : 0.0) - Look.FromHead) * Settle;
	Look.FromBody += ((!bQuiet && bStands ? 0.7 : 0.0) - Look.FromBody) * Settle;
	if (!Target.IsZero()) Look.Target = FMath::Lerp(Look.Target, Target, Turn).GetSafeNormal(UE_SMALL_NUMBER, Target);
}

/** Blinks, and shows on his face and hands how it is going. */
void UZoomiesCharacterComponent::ShowFace(double Seconds)
{
	const FZoomiesFlightState& State = Flight->GetState();
	const auto Ease = [Seconds](double& Value, double Goal) { Value += (Goal - Value) * flyermodel::closing(5.0, Seconds); };
	const bool bFalling = State.Move == EZoomiesMove::Knockback || State.bOpeningFall;
	Ease(Impl->Alarm, bFalling ? 0.8 : 0.0);
	Ease(Impl->Strain, State.bBoosting ? 0.8 : FMath::Clamp((State.Load - 2.0) / 5.0, 0.0, 0.8));
	Impl->Fist = Impl->Moves.fist();

	Impl->Clock += Seconds;
	const double Shut = 1.0 - FMath::Abs(Impl->Clock - Impl->NextBlink) / 0.07;
	if (Impl->Clock > Impl->NextBlink + 0.07) Impl->NextBlink = Impl->Clock + FMath::FRandRange(1.8, 5.5);

	Figure->SetMorphTarget(TEXT("blink"), static_cast<float>(FMath::Clamp(Shut, 0.0, 1.0)));
	Figure->SetMorphTarget(TEXT("alarm"), static_cast<float>(Impl->Alarm));
	Figure->SetMorphTarget(TEXT("strain"), static_cast<float>(Impl->Strain));
	Figure->SetMorphTarget(TEXT("fist"), static_cast<float>(Impl->Fist));
}
