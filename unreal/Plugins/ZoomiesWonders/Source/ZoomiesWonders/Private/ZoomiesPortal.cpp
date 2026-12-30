#include "ZoomiesPortal.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInstanceDynamic.h"

namespace
{
	constexpr double Around = 1.18; // the sheet is this much larger than the ring, for the glow around it
	constexpr int32 Blocks = 56;    // that make up a ring

	UStaticMesh* Shape(const TCHAR* Name)
	{
		return LoadObject<UStaticMesh>(nullptr, *FString::Printf(TEXT("/Engine/BasicShapes/%s.%s"), Name, Name));
	}

	template <typename T>
	T* Add(AActor* To, UStaticMesh* Mesh, UMaterialInterface* Look)
	{
		T* Made = NewObject<T>(To);
		Made->SetMobility(EComponentMobility::Movable);
		Made->SetupAttachment(To->GetRootComponent());
		Made->SetStaticMesh(Mesh);
		if (Look) Made->SetMaterial(0, Look);
		Made->SetCollisionProfileName(UCollisionProfile::NoCollision_ProfileName);
		Made->SetCastShadow(false);
		return Made;
	}
}

AZoomiesPortal::AZoomiesPortal()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Ground"));
	RootComponent->SetMobility(EComponentMobility::Movable);
}

void AZoomiesPortal::AddGate(const FVector& Middle, const FVector& Through, double Wide, double High, UMaterialInterface* Window, UMaterialInterface* Gold)
{
	// Across and Up span the window; seen from where Through points, Across goes to the left.
	const FVector Across = (FVector::UpVector ^ Through).GetSafeNormal();
	const FVector Up = (Through ^ Across).GetSafeNormal();

	// The engine's plane is one metre wide and faces Z, and its picture runs down along Y.
	UStaticMeshComponent* Sheet = Add<UStaticMeshComponent>(this, Shape(TEXT("Plane")), nullptr);
	Sheet->SetRelativeLocationAndRotation(Middle, FRotationMatrix::MakeFromXY(Across, -Up).ToQuat());
	Sheet->SetRelativeScale3D(FVector(Wide, High, 1) * FVector(2 * Around, 2 * Around, 1));
	Sheet->RegisterComponent();
	UMaterialInstanceDynamic* Look = nullptr;
	if (Window)
	{
		Look = UMaterialInstanceDynamic::Create(Window, this);
		Look->SetScalarParameterValue(TEXT("Aspect"), static_cast<float>(Wide / High));
		Look->SetScalarParameterValue(TEXT("Open"), 0);
		Sheet->SetMaterial(0, Look);
	}
	Windows.Add({ Sheet, Look });
	Told = FQuat(0, 0, 0, 0);

	// Every fourth block stands out, like the stones of an arch.
	UInstancedStaticMeshComponent* Ring = Add<UInstancedStaticMeshComponent>(this, Shape(TEXT("Cube")), Gold);
	Ring->RegisterComponent();
	const double Length = UE_TWO_PI * FMath::Sqrt((Wide * Wide + High * High) / 2) / Blocks;
	for (int32 Index = 0; Index < Blocks; ++Index)
	{
		const double Turn = UE_TWO_PI * Index / Blocks;
		const FVector Out = Across * FMath::Cos(Turn) * Wide + Up * FMath::Sin(Turn) * High;
		const FVector Along = (Up * FMath::Cos(Turn) * High - Across * FMath::Sin(Turn) * Wide).GetSafeNormal();
		const double Thick = Wide * (Index % 4 == 0 ? 0.085 : 0.052);
		const FQuat Way = FRotationMatrix::MakeFromXZ(Along, Through).ToQuat();
		Ring->AddInstance(FTransform(Way, Middle + Out * 100, FVector(Length * 0.94, Thick, Thick * 1.2)));
	}
}

void AZoomiesPortal::AddShaft(const FVector& Foot, double Wide, double Tall, UMaterialInterface* Light)
{
	if (!Light) return;
	for (int32 Side = 0; Side < 3; ++Side)
	{
		const FVector Across = FVector(FMath::Cos(UE_PI * Side / 3), FMath::Sin(UE_PI * Side / 3), 0);
		UStaticMeshComponent* Sheet = Add<UStaticMeshComponent>(this, Shape(TEXT("Plane")), Light);
		Sheet->SetRelativeLocationAndRotation(Foot + FVector(0, 0, Tall * 50), FRotationMatrix::MakeFromXY(Across, FVector::DownVector).ToQuat());
		Sheet->SetRelativeScale3D(FVector(Wide, Tall, 1));
		Sheet->RegisterComponent();
	}
}

void AZoomiesPortal::SetOpen(float Share) { Wanted = Share; }

void AZoomiesPortal::Tick(float Seconds)
{
	Super::Tick(Seconds);
	const FQuat Now = GetActorQuat();
	const bool bTurned = !Now.Equals(Told);
	const float Before = Open;
	Open = FMath::FInterpConstantTo(Open, Wanted, Seconds, 0.8f);
	if (!bTurned && Open == Before) return;
	Told = Now;
	for (const FWindow& Window : Windows)
	{
		UMaterialInstanceDynamic* Look = Window.Look.Get();
		const UStaticMeshComponent* Sheet = Window.Sheet.Get();
		if (!Look || !Sheet) continue;
		Look->SetScalarParameterValue(TEXT("Open"), Open);
		// The material slides its picture by where the eye is, so it has to know how the window stands.
		Look->SetVectorParameterValue(TEXT("Across"), FLinearColor(Sheet->GetForwardVector()));
		Look->SetVectorParameterValue(TEXT("Down"), FLinearColor(Sheet->GetRightVector()));
		Look->SetVectorParameterValue(TEXT("Facing"), FLinearColor(Sheet->GetUpVector()));
	}
}
