#pragma once

#include "Components/SceneComponent.h"
#include "CoreMinimal.h"
#include "Templates/PimplPtr.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesImpactFxComponent.generated.h"

class UDecalComponent;
class UMaterialInstanceDynamic;
class UProceduralMeshComponent;

/** Draws what a landing does to the ground: cracks, broken slabs, stones and dust. Needs a flight component on the same actor. */
UCLASS(ClassGroup = Movement, meta = (BlueprintSpawnableComponent))
class ZOOMIESFLIGHT_API UZoomiesImpactFxComponent : public USceneComponent
{
	GENERATED_BODY()

public:
	UZoomiesImpactFxComponent();
	virtual void BeginPlay() override;
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
	virtual void OnComponentDestroyed(bool bDestroyingHierarchy) override;

private:
	struct FImpl;
	TPimplPtr<FImpl> Impl;

	UFUNCTION() void HearEvent(EZoomiesEvent Event, FVector Location, FVector Direction, double Speed, double Strength);
	void Move(const FTransform& OldToNew);
	void Crack(const FVector& Location, const FVector& Out, double Strength, EZoomiesFooting Footing, const FLinearColor& Tint);
	UProceduralMeshComponent* NewSheet(UMaterialInterface* Paint);

	UPROPERTY(Transient) TObjectPtr<UZoomiesFlightComponent> Flight;
	UPROPERTY(Transient) TObjectPtr<UMaterialInstanceDynamic> DustPaint;
	UPROPERTY(Transient) TObjectPtr<UProceduralMeshComponent> Dust;
	UPROPERTY(Transient) TObjectPtr<UProceduralMeshComponent> Stones;
	UPROPERTY(Transient) TObjectPtr<UMaterialInterface> CrackPaint;
	/** The last few marks he left. They stay where they are when he flies off. */
	UPROPERTY(Transient) TArray<TObjectPtr<UDecalComponent>> Marks;
	UPROPERTY(Transient) TArray<TObjectPtr<UMaterialInstanceDynamic>> MarkPaints;
};
