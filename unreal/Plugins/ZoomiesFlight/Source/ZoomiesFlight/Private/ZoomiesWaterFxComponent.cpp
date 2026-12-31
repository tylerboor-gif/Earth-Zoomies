#include "ZoomiesWaterFxComponent.h"

#include "Camera/PlayerCameraManager.h"
#include "Components/CapsuleComponent.h"
#include "GameFramework/Actor.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "ProceduralMeshComponent.h"

#include "../Core/Flight.h"
#include "../Core/WaterFx.h"

namespace ZoomiesWaterSheets
{
	enum ESheet { Wake, Patch, Rings, Spray, Count };
	const TCHAR* const Names[Count] = { TEXT("Wake"), TEXT("Patch"), TEXT("Ring"), TEXT("Spray") };

	FVector Cm(zoomies::Vec V) { return FVector(V.x * 100, V.y * 100, V.z * 100); }
	zoomies::Vec Metres(const FVector& V) { return {V.X / 100, V.Y / 100, V.Z / 100}; }
	FVector Way(zoomies::Vec V) { return FVector(V.x, V.y, V.z); }
	zoomies::Vec Way(const FVector& V) { return {V.X, V.Y, V.Z}; }
}

using namespace ZoomiesWaterSheets;

struct UZoomiesWaterFxComponent::FImpl
{
	zoomies::WaterFx Fx;
	std::vector<zoomies::FxCorner> Corners;
	TArray<double> Splashes;  // since the last frame
	TArray<FVector> Points, Normals;
	TArray<FVector2D> UVs[3];
	bool bMade[Count] = {};
};

UZoomiesWaterFxComponent::UZoomiesWaterFxComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
	SetUsingAbsoluteLocation(true);
	SetUsingAbsoluteRotation(true);
	Impl = MakePimpl<FImpl>();
}

void UZoomiesWaterFxComponent::BeginPlay()
{
	Super::BeginPlay();
	Flight = GetOwner()->FindComponentByClass<UZoomiesFlightComponent>();
	if (!Flight) return;
	AddTickPrerequisiteComponent(Flight);
	Flight->OnFlightEvent.AddUniqueDynamic(this, &UZoomiesWaterFxComponent::HearEvent);
	Flight->OnRebased.AddUObject(this, &UZoomiesWaterFxComponent::Move);
	for (int32 Index = 0; Index < Count; ++Index)
	{
		const FString Name = FString::Printf(TEXT("M_Water_%s"), Names[Index]);
		UMaterialInterface* Paint = LoadObject<UMaterialInterface>(nullptr, *FString::Printf(TEXT("/ZoomiesFlight/Materials/%s.%s"), *Name, *Name), nullptr, LOAD_NoWarn | LOAD_Quiet);
		UProceduralMeshComponent* Sheet = nullptr;
		if (!Paint)
		{
			UE_LOG(LogTemp, Warning, TEXT("Zoomies Flight: %s is missing, so that part of the water's reaction isn't drawn."), *Name);
		}
		else
		{
			Sheet = NewObject<UProceduralMeshComponent>(GetOwner(), NAME_None, RF_Transient);
			Sheet->SetupAttachment(this);
			Sheet->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Sheet->SetGenerateOverlapEvents(false);
			Sheet->SetCanEverAffectNavigation(false);
			Sheet->SetCastShadow(false);
			Sheet->bUseAsyncCooking = false;
			// From the water up: a later sheet is drawn over an earlier one.
			Sheet->SetTranslucentSortPriority(Index + 1);
			Sheet->SetVisibility(false);
			Sheet->RegisterComponent();
			if (Index <= Patch) Paint = Paints.Add_GetRef(UMaterialInstanceDynamic::Create(Paint, this));
			Sheet->SetMaterial(0, Paint);
		}
		Sheets.Add(Sheet);
	}
}

double UZoomiesWaterFxComponent::GetLoudness() const { return Impl->Fx.loudness(); }

void UZoomiesWaterFxComponent::HearEvent(EZoomiesEvent Event, FVector, FVector, double, double Strength)
{
	if (Event == EZoomiesEvent::Splash) Impl->Splashes.Add(Strength);
}

void UZoomiesWaterFxComponent::Move(const FTransform& OldToNew)
{
	const FQuat Turn = OldToNew.GetRotation();
	Impl->Fx.rebase(Way(Turn.GetAxisX()), Way(Turn.GetAxisY()), Way(Turn.GetAxisZ()), Metres(OldToNew.GetTranslation()));
}

void UZoomiesWaterFxComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!Flight || !Flight->UpdatedPrimitive || Sheets.Num() != Count) return;
	const zoomies::Flight& Him = Flight->GetFlight();
	zoomies::WaterFx& Fx = Impl->Fx;

	const double Feet = Flight->UpdatedPrimitive->GetCollisionShape().GetCapsuleHalfHeight() / 100;
	zoomies::WaterLook Look;
	Look.over = Him.overWater() && Flight->IsComponentTickEnabled();
	Look.clearance = Him.clearance();
	Look.up = Him.up();
	// Far from the ground the spot below him means nothing, but what he left on the water must stay put.
	Look.surface = Him.position() - Him.up() * (Feet + FMath::Min(Him.clearance(), 20000.0));
	Look.velocity = Him.velocity();
	Look.facing = Him.pose().facing;
	Look.in = Him.inWater();
	Look.under = Him.mode() == zoomies::Mode::Underwater;
	const APlayerCameraManager* Eye = UGameplayStatics::GetPlayerCameraManager(this, 0);
	Look.eye = Eye ? Metres(Eye->GetCameraLocation()) : Him.position();
	Fx.update(DeltaTime, Look);
	// He may be in the air again by the time he is drawn, so a splash goes where the water below him is.
	for (const double Strength : Impl->Splashes) Fx.splash(Strength);
	Impl->Splashes.Reset();

	SetWorldLocationAndRotation(Cm(Fx.origin()), FRotationMatrix::MakeFromXZ(Way(Fx.x()), Way(Fx.up())).ToQuat());

	// Unreal only makes a material ready once something is drawn with it, and shows a grey grid until then.
	// So during the first fall every sheet is drawn, as a speck 30 m in front of where the camera will be:
	// it moves on by metres before this frame is drawn.
	const bool bWarm = Eye && Flight->GetState().bOpeningFall && Him.clearance() > 200;
	SetWorldScale3D(FVector(bWarm ? 0.00001 : 1));
	if (bWarm) SetWorldLocation(Eye->GetCameraLocation() + Flight->Velocity * DeltaTime + Eye->GetCameraRotation().Vector() * 3000);
	const bool bShown[Count] = { bWarm || Fx.showsWake(), bWarm || Fx.showsPatch(), bWarm || Fx.showsRings(), bWarm || Fx.drops() > 0 };
	for (int32 Index = 0; Index < Count; ++Index)
	{
		UProceduralMeshComponent* Sheet = Sheets[Index];
		if (!Sheet) continue;
		if (Sheet->IsVisible() != bShown[Index]) Sheet->SetVisibility(bShown[Index]);
		if (!bShown[Index] || ((Index == Patch || bWarm) && Impl->bMade[Index])) continue;

		std::vector<int> Triangles;
		if (Index == Wake) Fx.wake(Impl->Corners);
		else if (Index == Patch) Fx.patch(Impl->Corners, Triangles);
		else if (Index == Rings) Fx.rings(Impl->Corners);
		else Fx.spray(Impl->Corners);
		if (bWarm) Impl->Corners[0].at = { 1, 1, 0 };  // what has no size at all is never drawn

		const int32 Many = static_cast<int32>(Impl->Corners.size());
		Impl->Points.SetNumUninitialized(Many);
		Impl->Normals.Init(FVector::UpVector, Many);
		for (TArray<FVector2D>& UV : Impl->UVs) UV.SetNumUninitialized(Many);
		for (int32 At = 0; At < Many; ++At)
		{
			const zoomies::FxCorner& Corner = Impl->Corners[At];
			Impl->Points[At] = Cm(Corner.at);
			for (int32 Pair = 0; Pair < 3; ++Pair) Impl->UVs[Pair][At] = FVector2D(Corner.uv[Pair * 2], Corner.uv[Pair * 2 + 1]);
		}
		const TArray<FVector2D> None;
		if (Impl->bMade[Index])
		{
			Sheet->UpdateMeshSection_LinearColor(0, Impl->Points, Impl->Normals, Impl->UVs[0], Impl->UVs[1], Impl->UVs[2], None, TArray<FLinearColor>(), TArray<FProcMeshTangent>(), false);
			continue;
		}
		if (Index == Wake) Triangles = zoomies::WaterFx::wakeTriangles();
		if (Index == Rings) Triangles = zoomies::WaterFx::quads(zoomies::WaterFx::kRings);
		if (Index == Spray) Triangles = zoomies::WaterFx::quads(zoomies::WaterFx::kDrops);
		TArray<FProcMeshTangent> Tangents;
		Tangents.Init(FProcMeshTangent(1, 0, 0), Many);
		Sheet->CreateMeshSection_LinearColor(0, Impl->Points, TArray<int32>(Triangles.data(), static_cast<int32>(Triangles.size())), Impl->Normals,
			Impl->UVs[0], Impl->UVs[1], Impl->UVs[2], None, TArray<FLinearColor>(), Tangents, false, false);
		Impl->bMade[Index] = true;
	}
	if (bShown[Wake] || bShown[Patch])
	{
		const TPair<const TCHAR*, double> Numbers[] = {
			{ TEXT("Push"), Fx.push() }, { TEXT("Churn"), Fx.churn() }, { TEXT("Fast"), Fx.fast() }, { TEXT("Clock"), FMath::Fmod(Fx.clock(), 3600.0) },
			{ TEXT("DriftX"), Fx.driftX() }, { TEXT("DriftY"), Fx.driftY() }, { TEXT("AlongX"), Fx.alongX() }, { TEXT("AlongY"), Fx.alongY() } };
		for (UMaterialInstanceDynamic* Paint : Paints) for (const TPair<const TCHAR*, double>& Number : Numbers) Paint->SetScalarParameterValue(Number.Key, static_cast<float>(Number.Value));
	}
}
