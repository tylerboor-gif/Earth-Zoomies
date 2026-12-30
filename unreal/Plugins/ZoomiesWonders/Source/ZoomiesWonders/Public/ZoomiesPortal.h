#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"

#include "ZoomiesPortal.generated.h"

class UInstancedStaticMeshComponent;
class UMaterialInstanceDynamic;
class UMaterialInterface;
class UStaticMeshComponent;

/** What the gates of one wonder look like: a window in a golden ring, and a shaft of light to find it by. UZoomiesPortals decides where they stand and what they do. */
UCLASS()
class ZOOMIESWONDERS_API AZoomiesPortal : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesPortal();

	/** Adds a gate. Radii in metres. The window's middle, and the way through it, are relative to this actor. */
	void AddGate(const FVector& Middle, const FVector& Through, double Wide, double High, UMaterialInterface* Window, UMaterialInterface* Gold);
	/** A shaft of light standing on the ground. Metres. */
	void AddShaft(const FVector& Foot, double Wide, double Tall, UMaterialInterface* Light);
	/** 0: only light swirls in the ring. 1: one sees the other side and can fly through. */
	void SetOpen(float Share);

	virtual void Tick(float Seconds) override;

private:
	struct FWindow
	{
		TWeakObjectPtr<UStaticMeshComponent> Sheet;
		TWeakObjectPtr<UMaterialInstanceDynamic> Look;
	};
	TArray<FWindow> Windows;
	FQuat Told = FQuat(0, 0, 0, 0);
	float Open = 0;
	float Wanted = 0;
};
