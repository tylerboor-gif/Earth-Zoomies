#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"

#include "ZoomiesWonder.generated.h"

class UInstancedStaticMeshComponent;
class ULightComponentBase;
class USceneComponent;
class USpotLightComponent;
class UPostProcessComponent;
class UVolumetricCloudComponent;
class UZoomiesWonderBook;

/** One wonder, standing. It builds itself from its book a little each frame, so that the flight goes on smoothly meanwhile. */
UCLASS()
class ZOOMIESWONDERS_API AZoomiesWonder : public AActor
{
	GENERATED_BODY()

public:
	AZoomiesWonder();

	void Build(UZoomiesWonderBook* InBook);
	/** All of it stands. */
	bool IsWhole() const { return Book && NextPart >= NumParts; }
	/** 0 to 1. */
	float GetProgress() const;
	/** Its own sun, sky, fog, lamps and picture settings. Off until someone is inside, because they would light the Earth too. */
	void SetLit(bool bOn);

	virtual void Tick(float Seconds) override;

private:
	bool AddSome();
	void AddWaterAndFire();
	void AddAir();

	UPROPERTY() TObjectPtr<UZoomiesWonderBook> Book;
	UPROPERTY() TObjectPtr<UInstancedStaticMeshComponent> Part;
	/** What SetLit shows and hides. */
	UPROPERTY() TArray<TObjectPtr<USceneComponent>> Air;
	UPROPERTY() TArray<TObjectPtr<USpotLightComponent>> Beams;
	UPROPERTY() TObjectPtr<UPostProcessComponent> Picture;
	UPROPERTY() TObjectPtr<UVolumetricCloudComponent> Clouds;

	int32 NumParts = 0;
	int32 NextPart = 0;
	int32 NextPlace = 0;
	bool bLit = false;
};
