#include "ZoomiesImpactFxComponent.h"

#include "Camera/PlayerCameraManager.h"
#include "Components/DecalComponent.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "ProceduralMeshComponent.h"

#include "ZoomiesPlanet.h"

#include "../Core/Flight.h"
#include "../Core/ImpactFx.h"

namespace ZoomiesImpact
{
	constexpr int32 MostMarks = 6;
	constexpr double MarkLife = 90, MarkFade = 8, MarkOpens = 0.16;  // seconds

	FVector Cm(zoomies::Vec V) { return FVector(V.x * 100, V.y * 100, V.z * 100); }
	zoomies::Vec Metres(const FVector& V) { return {V.X / 100, V.Y / 100, V.Z / 100}; }
	FVector Way(zoomies::Vec V) { return FVector(V.x, V.y, V.z); }
	zoomies::Vec Way(const FVector& V) { return {V.X, V.Y, V.Z}; }

	UMaterialInterface* Load(const TCHAR* Name)
	{
		UMaterialInterface* Paint = LoadObject<UMaterialInterface>(nullptr, *FString::Printf(TEXT("/ZoomiesFlight/Materials/%s.%s"), Name, Name), nullptr, LOAD_NoWarn | LOAD_Quiet);
		if (!Paint) UE_LOG(LogTemp, Warning, TEXT("Zoomies Flight: %s is missing, so that part of a landing isn't drawn."), Name);
		return Paint;
	}
}

struct UZoomiesImpactFxComponent::FImpl
{
	struct FBlow { EZoomiesEvent Event; FVector At, Out, Along; double Speed, Strength; };
	zoomies::ImpactFx Fx;
	TArray<FBlow> Blows;  // since the last frame
	std::vector<zoomies::FxCorner> Corners;
	std::vector<zoomies::Vec> Facing;
	TArray<FVector> Points, Normals;
	TArray<FVector2D> UVs[4];
	double Ages[ZoomiesImpact::MostMarks] = {};
	int32 NextMark = 0, WarmMark = INDEX_NONE;
	bool bWarm = false;
	bool bDustMade = false, bStonesMade = false;

	void Put(UProceduralMeshComponent* Sheet, bool& bMade, const std::vector<int>& Triangles)
	{
		const int32 Many = static_cast<int32>(Corners.size());
		Points.SetNumUninitialized(Many);
		Normals.SetNumUninitialized(Many);
		for (TArray<FVector2D>& UV : UVs) UV.SetNumUninitialized(Many);
		for (int32 At = 0; At < Many; ++At)
		{
			Points[At] = ZoomiesImpact::Cm(Corners[At].at);
			Normals[At] = Facing.empty() ? FVector::UpVector : ZoomiesImpact::Way(Facing[At]);
			for (int32 Pair = 0; Pair < 4; ++Pair) UVs[Pair][At] = FVector2D(Corners[At].uv[Pair * 2], Corners[At].uv[Pair * 2 + 1]);
		}
		TArray<FProcMeshTangent> Tangents;
		if (!Facing.empty() || !bMade)
		{
			Tangents.SetNumUninitialized(Many);
			for (int32 At = 0; At < Many; ++At)
			{
				FVector Side, Other;
				Normals[At].FindBestAxisVectors(Side, Other);
				Tangents[At] = FProcMeshTangent(Side, false);
			}
		}
		if (bMade)
		{
			Sheet->UpdateMeshSection_LinearColor(0, Points, Normals, UVs[0], UVs[1], UVs[2], UVs[3], TArray<FLinearColor>(), Tangents, false);
			return;
		}
		Sheet->CreateMeshSection_LinearColor(0, Points, TArray<int32>(Triangles.data(), static_cast<int32>(Triangles.size())), Normals,
			UVs[0], UVs[1], UVs[2], UVs[3], TArray<FLinearColor>(), Tangents, false, false);
		bMade = true;
	}
};

UZoomiesImpactFxComponent::UZoomiesImpactFxComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
	SetUsingAbsoluteLocation(true);
	SetUsingAbsoluteRotation(true);
	Impl = MakePimpl<FImpl>();
}

UProceduralMeshComponent* UZoomiesImpactFxComponent::NewSheet(UMaterialInterface* Paint)
{
	if (!Paint) return nullptr;
	UProceduralMeshComponent* Sheet = NewObject<UProceduralMeshComponent>(GetOwner(), NAME_None, RF_Transient);
	Sheet->SetupAttachment(this);
	Sheet->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Sheet->SetGenerateOverlapEvents(false);
	Sheet->SetCanEverAffectNavigation(false);
	Sheet->SetCastShadow(false);
	Sheet->SetReceivesDecals(false);
	Sheet->bUseAsyncCooking = false;
	Sheet->SetVisibility(false);
	Sheet->RegisterComponent();
	Sheet->SetMaterial(0, Paint);
	return Sheet;
}

void UZoomiesImpactFxComponent::BeginPlay()
{
	Super::BeginPlay();
	Flight = GetOwner()->FindComponentByClass<UZoomiesFlightComponent>();
	if (!Flight) return;
	AddTickPrerequisiteComponent(Flight);
	Flight->OnFlightEvent.AddUniqueDynamic(this, &UZoomiesImpactFxComponent::HearEvent);
	Flight->OnRebased.AddUObject(this, &UZoomiesImpactFxComponent::Move);
	if (UMaterialInterface* const Paint = ZoomiesImpact::Load(TEXT("M_Impact_Dust"))) DustPaint = UMaterialInstanceDynamic::Create(Paint, this);
	Dust = NewSheet(DustPaint);
	Stones = NewSheet(ZoomiesImpact::Load(TEXT("M_Impact_Stone")));
	if (Stones) Stones->SetCastShadow(true);
	CrackPaint = ZoomiesImpact::Load(TEXT("M_Impact_Crack"));
}

void UZoomiesImpactFxComponent::OnComponentDestroyed(bool bDestroyingHierarchy)
{
	for (UDecalComponent* Mark : Marks) if (IsValid(Mark)) Mark->DestroyComponent();
	Marks.Reset();
	Super::OnComponentDestroyed(bDestroyingHierarchy);
}

void UZoomiesImpactFxComponent::HearEvent(EZoomiesEvent Event, FVector Location, FVector Direction, double Speed, double Strength)
{
	if (Event == EZoomiesEvent::HeroLanding || Event == EZoomiesEvent::TakeOff || Event == EZoomiesEvent::Touchdown || Event == EZoomiesEvent::Scuff)
	{
		Impl->Blows.Add({ Event, Location, Direction, Flight->Velocity / 100, Speed, Strength });
	}
}

void UZoomiesImpactFxComponent::Move(const FTransform& OldToNew)
{
	const FQuat Turn = OldToNew.GetRotation();
	Impl->Fx.rebase(ZoomiesImpact::Way(Turn.GetAxisX()), ZoomiesImpact::Way(Turn.GetAxisY()), ZoomiesImpact::Way(Turn.GetAxisZ()), ZoomiesImpact::Metres(OldToNew.GetTranslation()));
	for (FImpl::FBlow& Blow : Impl->Blows)
	{
		Blow.At = OldToNew.TransformPosition(Blow.At);
		Blow.Out = Turn.RotateVector(Blow.Out);
		Blow.Along = Turn.RotateVector(Blow.Along);
	}
	for (UDecalComponent* Mark : Marks)
	{
		if (Mark) Mark->SetWorldLocationAndRotation(OldToNew.TransformPosition(Mark->GetComponentLocation()), Turn * Mark->GetComponentQuat());
	}
}

void UZoomiesImpactFxComponent::Crack(const FVector& Location, const FVector& Out, double Strength, EZoomiesFooting Footing, const FLinearColor& Tint)
{
	if (!CrackPaint) return;
	// He kneels in the middle of it, and the cracks belong on the ground, not on him.
	TInlineComponentArray<UPrimitiveComponent*> His(GetOwner());
	for (UPrimitiveComponent* One : His) if (One->bReceivesDecals) One->SetReceivesDecals(false);
	const int32 Index = Impl->NextMark;
	Impl->NextMark = (Index + 1) % ZoomiesImpact::MostMarks;
	if (!Marks.IsValidIndex(Index))
	{
		UDecalComponent* Mark = NewObject<UDecalComponent>(GetOwner(), NAME_None, RF_Transient);
		Mark->SetupAttachment(this);
		Mark->SetUsingAbsoluteLocation(true);
		Mark->SetUsingAbsoluteRotation(true);
		Mark->SetUsingAbsoluteScale(true);
		Mark->SetFadeScreenSize(0.004f);
		Mark->RegisterComponent();
		Marks.Add(Mark);
		MarkPaints.Add(UMaterialInstanceDynamic::Create(CrackPaint, this));
		Mark->SetDecalMaterial(MarkPaints[Index]);
	}
	const bool bRoof = Footing == EZoomiesFooting::Roof || Footing == EZoomiesFooting::Deck;
	const double Size = FMath::Lerp(bRoof ? 2.6 : 3.2, bRoof ? 4.6 : 8.5, FMath::Clamp(Strength, 0.0, 1.0));  // metres from the middle to the edge
	// Not deep: what is below a roof or a bridge must stay whole. Deep enough for a bumpy lawn.
	Marks[Index]->DecalSize = FVector(110, Size * 100, Size * 100);
	FRotator Turn = FRotationMatrix::MakeFromX(-Out).Rotator();
	Turn.Roll = FMath::FRandRange(0.f, 360.f);
	// Shingles lie in level rows.
	if (bRoof) Turn = FRotationMatrix::MakeFromXZ(-Out, GetOwner()->GetActorUpVector()).Rotator();
	Marks[Index]->SetWorldLocationAndRotation(Location, Turn);
	Marks[Index]->SetVisibility(true);
	Marks[Index]->MarkRenderStateDirty();
	MarkPaints[Index]->SetScalarParameterValue(TEXT("Size"), static_cast<float>(Size));
	MarkPaints[Index]->SetScalarParameterValue(TEXT("Seed"), FMath::FRand());
	MarkPaints[Index]->SetScalarParameterValue(TEXT("Soil"), Footing == EZoomiesFooting::Turf ? 1.f : Footing == EZoomiesFooting::Earth ? 2.f : Footing == EZoomiesFooting::Roof ? -1.f : Footing == EZoomiesFooting::Deck ? -2.f : 0.f);
	MarkPaints[Index]->SetVectorParameterValue(TEXT("Tint"), Tint);
	MarkPaints[Index]->SetScalarParameterValue(TEXT("Fade"), 1.f);
	MarkPaints[Index]->SetScalarParameterValue(TEXT("Reach"), 0.f);
	Impl->Ages[Index] = 0;
}

void UZoomiesImpactFxComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!Flight) return;
	zoomies::ImpactFx& Fx = Impl->Fx;
	for (const FImpl::FBlow& Blow : Impl->Blows)
	{
		const zoomies::Vec At = ZoomiesImpact::Metres(Blow.At), Out = ZoomiesImpact::Way(Blow.Out), Along = ZoomiesImpact::Way(Blow.Along);
		if (Blow.Event == EZoomiesEvent::HeroLanding)
		{
			FLinearColor Tint(0, 0, 0, 0);
			const EZoomiesFooting Footing = Flight->GetFootingAt(Blow.At, Blow.Out, Tint);
			UE_LOG(LogTemp, Display, TEXT("Zoomies Flight: he hits ground of kind %d (paving, turf, earth, rock, roof, flat roof) and colour %.3f %.3f %.3f"), static_cast<int32>(Footing), Tint.R, Tint.G, Tint.B);
			const bool bRoof = Footing == EZoomiesFooting::Roof || Footing == EZoomiesFooting::Deck;
			// Nothing stands for paving's own colours.
			if (Footing == EZoomiesFooting::Paving) Tint = FLinearColor(0, 0, 0, 0);
			else if (bRoof && Tint.R + Tint.G + Tint.B < 0.01f) Tint = FLinearColor(0.12f, 0.11f, 0.1f);
			else if (Tint.R + Tint.G + Tint.B < 0.01f && Footing != EZoomiesFooting::Turf) Tint = FLinearColor(0.17f, 0.125f, 0.082f);
			Fx.slam(At, Out, Blow.Strength, static_cast<zoomies::Footing>(Footing), { Tint.R, Tint.G, Tint.B }, [this, &Out](zoomies::Vec Spot, double Deep, zoomies::Vec& Found, zoomies::Vec& Facing)
			{
				// Pieces lie on what is really there: beside a ridge or a curb that isn't the height he stands at.
				FHitResult Hit;
				const FVector From(Spot.x * 100, Spot.y * 100, Spot.z * 100), Down(Out.x * -100, Out.y * -100, Out.z * -100);
				const FCollisionQueryParams Query(SCENE_QUERY_STAT(ZoomiesRubble), true, GetOwner());
				if (!GetWorld()->LineTraceSingleByChannel(Hit, From, From + Down * Deep, ECC_Visibility, Query) || Hit.bStartPenetrating) return false;
				if (FVector::DotProduct(Hit.ImpactNormal, Down) > -30) return false;
				Found = ZoomiesImpact::Metres(Hit.ImpactPoint);
				Facing = ZoomiesImpact::Way(Hit.ImpactNormal);
				return true;
			});
			Crack(Blow.At, Blow.Out, Blow.Strength, Footing, Tint);
			if (DustPaint) DustPaint->SetVectorParameterValue(TEXT("Tint"), Footing == EZoomiesFooting::Turf || bRoof ? FLinearColor(0, 0, 0, 0) : Tint);
		}
		else if (Blow.Event == EZoomiesEvent::TakeOff)
		{
			// The event is at the middle of him, and he leaves from his boots. A hop raises none.
			const double Feet = Flight->UpdatedPrimitive ? Flight->UpdatedPrimitive->GetCollisionShape().GetCapsuleHalfHeight() / 100 : 0.9;
			if (Blow.Strength > 0.15 && !Flight->GetFlight().overWater()) Fx.kick(At - Out * Feet, Out, Along, Blow.Strength);
		}
		else if (Blow.Strength > 0.12) Fx.kick(At, Out, Along, Blow.Strength * 0.8);
	}
	Impl->Blows.Reset();
	const APlayerCameraManager* Eye = UGameplayStatics::GetPlayerCameraManager(this, 0);
	Fx.update(FMath::Min(DeltaTime, 0.1f), Eye ? ZoomiesImpact::Metres(Eye->GetCameraLocation()) : Flight->GetFlight().position());

	for (int32 Index = 0; Index < Marks.Num(); ++Index)
	{
		if (!Marks[Index]->IsVisible()) continue;
		const double Was = Impl->Ages[Index], Age = Impl->Ages[Index] += DeltaTime;
		if (Was < ZoomiesImpact::MarkOpens)
		{
			const double Open = FMath::Clamp(Age / ZoomiesImpact::MarkOpens, 0.0, 1.0);
			MarkPaints[Index]->SetScalarParameterValue(TEXT("Reach"), static_cast<float>(1 - FMath::Square(1 - Open)));
		}
		if (Age > ZoomiesImpact::MarkLife - ZoomiesImpact::MarkFade)
		{
			MarkPaints[Index]->SetScalarParameterValue(TEXT("Fade"), static_cast<float>(FMath::Clamp((ZoomiesImpact::MarkLife - Age) / ZoomiesImpact::MarkFade, 0.0, 1.0)));
			if (Age > ZoomiesImpact::MarkLife) Marks[Index]->SetVisibility(false);
		}
	}

	// Unreal only makes a material ready once something is drawn with it, and shows a grey grid until then.
	// So all of it is drawn during the first fall: the dust and stones as a speck, the cracks without a trace,
	// 30 m in front of where the camera will be, as it moves on by metres before this frame is drawn.
	const bool bWarm = Eye && Flight->GetState().bOpeningFall && Fx.puffs() == 0 && Fx.stonesLeft() == 0;
	const FVector Ahead = Eye ? Eye->GetCameraRotation().Vector() : FVector::ForwardVector;
	const FVector Spot = Eye ? Eye->GetCameraLocation() + Flight->Velocity * DeltaTime + Ahead * 3000 : FVector::ZeroVector;
	if (bWarm != Impl->bWarm && CrackPaint)
	{
		if (bWarm) Crack(Spot, -Ahead, 0, EZoomiesFooting::Paving, FLinearColor(0, 0, 0, 0));
		else if (Marks.IsValidIndex(Impl->WarmMark) && Impl->Ages[Impl->WarmMark] < 0) Marks[Impl->WarmMark]->SetVisibility(false);
		if (bWarm) Impl->WarmMark = (Impl->NextMark + ZoomiesImpact::MostMarks - 1) % ZoomiesImpact::MostMarks;
	}
	Impl->bWarm = bWarm;
	if (bWarm && Marks.IsValidIndex(Impl->WarmMark))
	{
		MarkPaints[Impl->WarmMark]->SetScalarParameterValue(TEXT("Fade"), 0.f);
		Marks[Impl->WarmMark]->SetWorldLocation(Spot);
		Impl->Ages[Impl->WarmMark] = -1;
	}

	const bool bDust = Dust && (bWarm || Fx.puffs() > 0), bStones = Stones && (bWarm || Fx.stonesLeft() > 0);
	if (Dust && Dust->IsVisible() != bDust) Dust->SetVisibility(bDust);
	if (Stones && Stones->IsVisible() != bStones) Stones->SetVisibility(bStones);
	if (!bDust && !bStones) return;
	SetWorldLocationAndRotation(ZoomiesImpact::Cm(Fx.origin()), FRotationMatrix::MakeFromXZ(ZoomiesImpact::Way(Fx.x()), ZoomiesImpact::Way(Fx.up())).ToQuat());
	SetWorldScale3D(FVector(bWarm ? 0.00001 : 1));
	if (bWarm) SetWorldLocation(Spot);
	if (bDust && !(bWarm && Impl->bDustMade))
	{
		Fx.dust(Impl->Corners);
		if (bWarm) Impl->Corners[0].at = { 1, 1, 0 };  // what has no size at all is never drawn
		Impl->Facing.clear();
		Impl->Put(Dust, Impl->bDustMade, zoomies::WaterFx::quads(zoomies::ImpactFx::kPuffs));
	}
	// Most of the time they only lie there.
	if (bStones && !(bWarm && Impl->bStonesMade) && (Fx.takeStonesMoved() || bWarm || !Impl->bStonesMade))
	{
		Fx.stones(Impl->Corners, Impl->Facing);
		if (bWarm) Impl->Corners[0].at = { 1, 1, 0 };
		Impl->Put(Stones, Impl->bStonesMade, zoomies::ImpactFx::stoneTriangles());
	}
}
