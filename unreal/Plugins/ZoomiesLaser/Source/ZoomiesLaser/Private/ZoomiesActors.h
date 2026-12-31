#pragma once

#include "CoreMinimal.h"
#include "Core/Beam.h"
#include "GameFramework/Actor.h"

#include "ZoomiesActors.generated.h"

class UBoxComponent;
class UDecalComponent;
class UInstancedStaticMeshComponent;
class UMaterialInterface;
class UPointLightComponent;
class UProceduralMeshComponent;
class USoundAttenuation;
class USoundBase;
class UStaticMesh;
class UStaticMeshComponent;

/** What is left of a building, in blocks, so that a hit redraws only a few of them. */
UCLASS(NotPlaceable, Transient)
class AZoomiesRuin : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesRuin();
	UProceduralMeshComponent* Block(int32 Index);
	void ShowRuin();

	uint64 Key = 0;

	/** Filled once, the city's slots first; keeps them alive. */
	UPROPERTY(Transient) TArray<TObjectPtr<UMaterialInterface>> Materials;

private:
	UPROPERTY(Transient) TArray<TObjectPtr<UProceduralMeshComponent>> Blocks;
	bool bShown = false;
};

/** A piece of wall, a burnt-out car or a falling tree. Used again and again. */
UCLASS(NotPlaceable, Transient)
class AZoomiesRubble : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesRubble();

	enum class EPhase : uint8 { Free, Ready, Loose, Settled, Sinking };

	void Free();
	// It belongs to a pool that keeps using it, so the engine must not destroy it when it falls out of the world.
	virtual void FellOutOfWorld(const UDamageType& DamageType) override { Free(); }
	virtual void OutsideWorldBounds() override { Free(); }
	void Let(const FVector& Velocity, const FVector& Spin);
	/** Returns true in the frame in which it lands hard. */
	bool Step(float DeltaTime);
	/** Blackens the model wherever it has no holes, leaves being mostly holes. */
	void Char();
	void SetBody(const FVector& HalfSize, float Kilograms);

	UPROPERTY(Transient) TObjectPtr<UBoxComponent> Body;
	UPROPERTY(Transient) TObjectPtr<UProceduralMeshComponent> Slab;
	UPROPERTY(Transient) TObjectPtr<UStaticMeshComponent> Model;

	EPhase Phase = EPhase::Free;
	float Age = 0.f;
	float Keep = 25.f; // seconds it lies there

private:
	float FallSpeed = 0.f;
	bool bLanded = false;
};

/** Sparks, smoke, fire, scorch marks, light and sound, each with a fixed limit. */
UCLASS(NotPlaceable, Transient)
class AZoomiesEffects : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesEffects();
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaTime) override;

	void Throw(zbeam::Bit Bit, int32 Count, const FVector& At, const FVector& Along, float Force);
	void Burn(const FVector& At, USceneComponent* On, float Size, float Seconds);
	void Mark(const FVector& At, const FVector& Normal, USceneComponent* On, float Size, bool bHot);
	void Flash(const FVector& At, float Strength);
	void Play(FName Sound, const FVector& At, float Volume = 1.f);
	void Clear();

	/** From this plugin's own assets, made by zoomieslaser_setup.py. Null before it has run. */
	static UMaterialInterface* Material(const TCHAR* Name);
	static USoundBase* Sound(const TCHAR* Name);

private:
	struct FFire
	{
		TWeakObjectPtr<USceneComponent> On;
		bool bAttached = false;
		FVector At = FVector::ZeroVector; // relative to On, or in the world
		float Size = 1.f, Left = 0.f, Wait = 0.f;
	};
	void DrawMotes();

	static constexpr int32 Kinds = 6;
	static constexpr int32 MostOfAKind = 220;
	static constexpr int32 MostMarks = 96;
	static constexpr int32 MostFires = 24;

	UPROPERTY(Transient) TArray<TObjectPtr<UInstancedStaticMeshComponent>> Clouds;
	UPROPERTY(Transient) TArray<TObjectPtr<UPointLightComponent>> Lights;
	UPROPERTY(Transient) TArray<TObjectPtr<UDecalComponent>> Marks;
	UPROPERTY(Transient) TObjectPtr<USoundAttenuation> Fading;
	UPROPERTY(Transient) TArray<TObjectPtr<UObject>> Held;

	zbeam::Motes Motes{700};
	zbreak::Dice Dice{20261229};
	TArray<FFire> Fires;
	int32 Shown[Kinds] = {};
	int32 NextMark = 0, NextLight = 0;
	TMap<FName, double> LastPlayed;
};
