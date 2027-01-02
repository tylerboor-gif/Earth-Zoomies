#pragma once

#include "CoreMinimal.h"
#include "../Core/QuestPlay.h"
#include "../Core/QuestShapes.h"
#include "GameFramework/Actor.h"

#include "QuestThings.generated.h"

class UMaterialInstanceDynamic;
class UPointLightComponent;
class UProceduralMeshComponent;
class USceneComponent;
class USphereComponent;

namespace QuestLook
{
	/** The core counts in metres, Unreal in centimetres. */
	inline FVector Cm(const zquest::Vec& V) { return FVector(V.x, V.y, V.z) * 100.0; }
	inline FVector Way(const zquest::Vec& V) { return FVector(V.x, V.y, V.z); }
	inline zquest::Vec Metres(const FVector& V) { return { V.X / 100, V.Y / 100, V.Z / 100 }; }
	inline zquest::Vec Plain(const FVector& V) { return { V.X, V.Y, V.Z }; }
	inline FLinearColor Color(const zquest::Color& C) { return FLinearColor(C.r, C.g, C.b); }

	struct FPart
	{
		UProceduralMeshComponent* Mesh = nullptr;
		UMaterialInstanceDynamic* Look = nullptr;
		/** 1 is about as bright as white paper. */
		void Shine(float Strength, const FLinearColor* Color = nullptr) const;
	};
	/** Material is one of those that zoomiesquest_setup.py makes, such as "Light" for M_Quest_Light. */
	FPart Add(AActor* To, const zquest::Mesh& Shape, const TCHAR* Material, const FLinearColor& Color, float Strength, USceneComponent* On = nullptr);
	void Fill(UProceduralMeshComponent* Mesh, const zquest::Mesh& Shape);
}

/** The golden rings in the sky. */
UCLASS(NotPlaceable)
class AZoomiesQuestRings : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesQuestRings();
	void Show(const std::vector<zquest::Ring>& Rings, int32 Next);
	/** He went through this one. */
	void Burst(int32 Index);
	virtual void Tick(float Seconds) override;

private:
	struct FRing
	{
		QuestLook::FPart Hoop, Veil;
		double Size = 1;
		double Gone = -1; // seconds since he went through
	};
	TArray<FRing> Hoops;
	int32 Next = 0;
	double Clock = 0;
};

/** What stands in the wonder: the bowls with their signs, and the prize in its lock. The actor stands in the wonder's middle. */
UCLASS(NotPlaceable)
class AZoomiesQuestLock : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesQuestLock();
	void Build(const zquest::Quest& Quest);
	void Show(int32 InLit, bool bInTaken) { Lit = InLit; bTaken = bInTaken; }
	/** This one was wrong. */
	void Refuse(int32 Sign);
	virtual void Tick(float Seconds) override;

private:
	struct FSign
	{
		QuestLook::FPart Plate, Frame, Fire, Shaft, Halo;
		UPointLightComponent* Light = nullptr;
		FLinearColor Color;
		double Size = 1;    // metres
		double Burning = 0; // 0 to 1
		double Wrong = 0;   // seconds left of glowing red
	};
	struct FHoop
	{
		QuestLook::FPart Part;
		FVector Axis;
		double Shut = 1;    // 0 to 1
	};
	TArray<FSign> Signs;
	TArray<FHoop> Hoops;
	QuestLook::FPart Flames[3];
	QuestLook::FPart Heart, Beam, Halo;
	UPROPERTY() TObjectPtr<USceneComponent> Prize;
	UPROPERTY() TObjectPtr<USphereComponent> Wall;
	UPROPERTY() TObjectPtr<UPointLightComponent> Glow;
	int32 Lit = 0;
	bool bTaken = false;
	bool bOutside = false;  // he has been outside the lock since it is there
	double Clock = 0;
};

/** One bolt of lightning. Gone in half a second. */
UCLASS(NotPlaceable)
class AZoomiesQuestStrike : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesQuestStrike();
	void Build(const FVector& From, const FVector& To, uint32 Seed);
	virtual void Tick(float Seconds) override;

private:
	QuestLook::FPart Bolt, Halo;
	UPROPERTY() TObjectPtr<UPointLightComponent> Flash;
	double Age = 0;
};
