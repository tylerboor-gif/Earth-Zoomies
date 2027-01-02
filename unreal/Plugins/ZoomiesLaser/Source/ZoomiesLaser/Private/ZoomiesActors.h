#pragma once

#include "CoreMinimal.h"
#include "Camera/CameraShakeBase.h"
#include "Core/Beam.h"
#include "GameFramework/Actor.h"

#include "ZoomiesActors.generated.h"

class UBoxComponent;
class UDecalComponent;
class UInstancedStaticMeshComponent;
class UMaterialInstanceDynamic;
class UMaterialInterface;
class UPointLightComponent;
class USoundAttenuation;
class USoundBase;
class UStaticMesh;
class UStaticMeshComponent;

/** The view jolts, and calms down again. */
UCLASS()
class UZoomiesRumblePattern : public UCameraShakePattern
{
	GENERATED_BODY()

private:
	virtual void GetShakePatternInfoImpl(FCameraShakeInfo& OutInfo) const override;
	virtual void StartShakePatternImpl(const FCameraShakePatternStartParams& Params) override { Time = 0.f; }
	virtual void UpdateShakePatternImpl(const FCameraShakePatternUpdateParams& Params, FCameraShakePatternUpdateResult& OutResult) override;
	virtual bool IsFinishedImpl() const override;

	float Time = 0.f;
};

UCLASS()
class UZoomiesRumble : public UCameraShakeBase
{
	GENERATED_BODY()

public:
	UZoomiesRumble(const FObjectInitializer& Init);
};

/** What is left of a building, in blocks, so that a hit redraws only a few of them. */
UCLASS(NotPlaceable, Transient)
class AZoomiesRuin : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesRuin();
	UStaticMeshComponent* Block(int32 Index);
	void ShowRuin();
	/** Whether Unreal would draw all of it at once, or still leave parts out while it makes their shaders ready. */
	bool CanBeDrawn() const;
	/** The edges here glow for a while. In the building's own space, centimetres. */
	void Heat(const FVector& At, float Radius);
	void Cool(float DeltaTime);
	/** Burns black here, more and more. In the building's own space, centimetres. */
	void Blacken(const FVector& At, float Radius);
	/** The heap grows out of the ground while the house comes down on it. */
	void Raise(int32 Index, float Height);

	uint64 Key = 0;

	/** Filled once, the city's slots first; keeps them alive. */
	UPROPERTY(Transient) TArray<TObjectPtr<UMaterialInterface>> Materials;
	/** Made, waiting to be shown together. */
	UPROPERTY(Transient) TArray<TObjectPtr<UStaticMesh>> Next;
	/** The edges' own material, also one of Materials. */
	UPROPERTY(Transient) TObjectPtr<UMaterialInstanceDynamic> Rim;
	UPROPERTY(Transient) TObjectPtr<UStaticMeshComponent> Rising;
	float Risen = 0.f, RiseFrom = 0.f;
	FVector4 Burnt[4] = {FVector4::Zero(), FVector4::Zero(), FVector4::Zero(), FVector4::Zero()}; // where, and how far it will reach
	float BurntBy[4] = {};
	int32 NextBurnt = 0;

private:
	UPROPERTY(Transient) TArray<TObjectPtr<UStaticMeshComponent>> Blocks;
	bool bShown = false;
	float Hot[4] = {};
	int32 NextHot = 0;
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
	UPROPERTY(Transient) TObjectPtr<UStaticMeshComponent> Slab;
	UPROPERTY(Transient) TObjectPtr<UStaticMeshComponent> Model;

	EPhase Phase = EPhase::Free;
	float Age = 0.f;
	float Keep = 25.f; // seconds it lies there

private:
	/** Whether something is right under it. */
	bool HasSupport() const;
	float FallSpeed = 0.f;
	bool bLanded = false;
	int32 Pushes = 0;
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

	void Throw(zbeam::Bit Bit, int32 Count, const FVector& At, const FVector& Along, float Force, float Scale = 1.f);
	/** Key: the building it is on, if any. */
	void Explode(const FVector& At, float Scale = 1.f);
	/** Pale dust that has settled around a fallen house. */
	void Settle(const FVector& At, const FVector2D& Size);
	void Burn(const FVector& At, USceneComponent* On, float Size, float Seconds, uint64 Key = 0);
	/** Nothing burns on this building any more. */
	void Douse(uint64 Key);
	/** The player feels it, less from afar. 1 is a car that blows up beside him. */
	void Rumble(const FVector& At, float Strength);
	void Mark(const FVector& At, const FVector& Normal, USceneComponent* On, float Size, bool bHot);
	void Flash(const FVector& At, float Strength);
	void Play(FName Sound, const FVector& At, float Volume = 1.f);
	void Clear();

	/** From this plugin's own assets, made by zoomieslaser_setup.py. Null before it has run. */
	static UMaterialInterface* Material(const TCHAR* Name);
	static USoundBase* Sound(const TCHAR* Name);
	/** What the player set for the laser and all it breaks: 1 is usual, 2 the most. */
	static float Loudness(const UObject* WorldContext);

	// Whether materials of houses near him still wait for the shaders that a broken house needs.
	bool IsWarming() const;
	void WarmAround(const FVector& At, float Reach);

private:
	struct FFire
	{
		TWeakObjectPtr<USceneComponent> On;
		bool bAttached = false;
		FVector At = FVector::ZeroVector; // relative to On, or in the world
		float Size = 1.f, Left = 0.f, Wait = 0.f, SmokeWait = 0.f, Age = 0.f;
		uint64 Key = 0;
	};
	void DrawMotes();
	void MakeSamples();
	void ShowSamples(float DeltaTime);
	void WarmHouses(const FVector& Spot, float DeltaTime);

	static constexpr int32 Kinds = 6; // things that are drawn: sparks, grit, glass, puffs, fire, blasts
	static constexpr int32 MostOfAKind = 420;
	static constexpr int32 MostMarks = 96;
	static constexpr int32 MostFires = 24;

	UPROPERTY(Transient) TArray<TObjectPtr<UInstancedStaticMeshComponent>> Clouds;
	UPROPERTY(Transient) TArray<TObjectPtr<UPointLightComponent>> Lights;
	UPROPERTY(Transient) TArray<TObjectPtr<UPointLightComponent>> FireLights;
	UPROPERTY(Transient) TArray<TObjectPtr<UDecalComponent>> Dusty;
	UPROPERTY(Transient) TArray<TObjectPtr<UDecalComponent>> Marks;
	UPROPERTY(Transient) TObjectPtr<USoundAttenuation> Fading;
	UPROPERTY(Transient) TArray<TObjectPtr<UObject>> Held;
	UPROPERTY(Transient) TObjectPtr<UStaticMesh> Sheet; // a flat square, one metre wide
	UPROPERTY(Transient) TArray<TObjectPtr<USceneComponent>> Samples; // a speck of everything, see MakeSamples
	UPROPERTY(Transient) TMap<TObjectPtr<UStaticMeshComponent>, float> HouseSamples; // and for how long they have been drawn
	UPROPERTY(Transient) TSet<TObjectPtr<UMaterialInterface>> Warm;

	zbeam::Motes Motes{1100};
	zbreak::Dice Dice{20261229};
	TArray<FFire> Fires;
	int32 Shown[Kinds] = {};
	int32 NextMark = 0, NextLight = 0;
	FVector LastEye = FVector::ZeroVector;
	float NextWarm = 0.f;
	float SampleSeconds = 0.f; // for how long they have been drawn
	TMap<FName, double> LastPlayed;
};
