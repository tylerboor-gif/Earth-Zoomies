#pragma once

#include "CoreMinimal.h"
#include "Engine/DataAsset.h"

#include "ZoomiesWonderBook.generated.h"

class UMaterialInterface;
class UStaticMesh;

/** One shape and all the places where it stands, relative to the wonder's middle. */
USTRUCT()
struct FZoomiesWonderPart
{
	GENERATED_BODY()

	UPROPERTY() TObjectPtr<UStaticMesh> Mesh;
	UPROPERTY() TArray<FTransform3f> Places;
	/** Empty, or one colour for each place. Materials read them as custom data 0 to 2. */
	UPROPERTY() TArray<FLinearColor> Tints;
	UPROPERTY() bool bSolid = false;
};

USTRUCT()
struct FZoomiesWonderLamp
{
	GENERATED_BODY()

	UPROPERTY() FVector At = FVector::ZeroVector;
	UPROPERTY() FLinearColor Color = FLinearColor::White;
	UPROPERTY() float Candelas = 0;
	UPROPERTY() float Reach = 0;
	UPROPERTY() bool bShadows = false;
	/** A beam that sweeps round, like a lighthouse's. */
	UPROPERTY() bool bSweeps = false;
};

USTRUCT()
struct FZoomiesWonderFire
{
	GENERATED_BODY()

	UPROPERTY() FVector Foot = FVector::ZeroVector;
	/** Metres. */
	UPROPERTY() float Wide = 1;
	UPROPERTY() float Tall = 1;
};

USTRUCT()
struct FZoomiesWonderWater
{
	GENERATED_BODY()

	UPROPERTY() FVector Middle = FVector::ZeroVector;
	/** Metres, east and south. */
	UPROPERTY() FVector2D Size = FVector2D::UnitVector;
	UPROPERTY() TObjectPtr<UMaterialInterface> Look;
};

/**
 * All that one wonder is made of. zoomieswonders_setup.py fills one for each wonder whose files are there;
 * AZoomiesWonder builds from it while the game runs. Positions are in centimetres, X east, Y south, Z up.
 */
UCLASS(BlueprintType)
class ZOOMIESWONDERS_API UZoomiesWonderBook : public UDataAsset
{
	GENERATED_BODY()

public:
	// For the setup script.
	UFUNCTION(BlueprintCallable, Category = "Zoomies") void AddPart(UStaticMesh* Mesh, const TArray<FTransform>& Places, const TArray<FLinearColor>& Tints, bool bSolid);
	UFUNCTION(BlueprintCallable, Category = "Zoomies") void AddLamp(FVector At, FLinearColor Color, float Candelas, float Reach, bool bShadows, bool bSweeps);
	UFUNCTION(BlueprintCallable, Category = "Zoomies") void AddFire(FVector Foot, float Wide, float Tall);
	UFUNCTION(BlueprintCallable, Category = "Zoomies") void AddWater(FVector Middle, FVector2D Size, UMaterialInterface* Look);
	UFUNCTION(BlueprintCallable, Category = "Zoomies") void SetFlame(UStaticMesh* Mesh, UMaterialInterface* Look);
	/** Plain land from where the wonder's own ends to the horizon, this high. If not 0, only from this far south on. */
	UFUNCTION(BlueprintCallable, Category = "Zoomies") void SetBeyond(float Height, float From, UMaterialInterface* Look);
	/** What a beam of light looks like from the side; it lies along Y and turns with each lamp that sweeps. */
	UFUNCTION(BlueprintCallable, Category = "Zoomies") void SetBeam(UStaticMesh* Mesh, UMaterialInterface* Look);
	/** Lux for the sun; the fog's colour is a brightness in candelas per square metre. */
	UFUNCTION(BlueprintCallable, Category = "Zoomies") void SetAir(FRotator SunWay, FLinearColor SunColor, float SunLux, FLinearColor Fog, float FogDensity, bool bAtNight);

	/** Which files and which version of the script this came from. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Zoomies") FString MadeFrom;

	UPROPERTY() TArray<FZoomiesWonderPart> Parts;
	UPROPERTY() TArray<FZoomiesWonderLamp> Lamps;
	UPROPERTY() TArray<FZoomiesWonderFire> Fires;
	UPROPERTY() TArray<FZoomiesWonderWater> Waters;
	UPROPERTY() TObjectPtr<UMaterialInterface> Beyond;
	UPROPERTY() float BeyondHeight = 0;
	UPROPERTY() float BeyondFrom = 0;
	UPROPERTY() TObjectPtr<UStaticMesh> BeamMesh;
	UPROPERTY() TObjectPtr<UMaterialInterface> BeamLook;
	UPROPERTY() TObjectPtr<UStaticMesh> FlameMesh;
	UPROPERTY() TObjectPtr<UMaterialInterface> FlameLook;
	UPROPERTY() FRotator Sun = FRotator(-40, 0, 0);
	UPROPERTY() FLinearColor SunTint = FLinearColor::White;
	UPROPERTY() float Lux = 10;
	UPROPERTY() FLinearColor Haze = FLinearColor::Black;
	UPROPERTY() float HazeDensity = 0.005f;
	UPROPERTY() bool bNight = false;
};
