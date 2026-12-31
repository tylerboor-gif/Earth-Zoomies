#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"

#include "ZoomiesGlobe.generated.h"

class AZoomiesGround;
class ACesiumCartographicPolygon;
class ACesiumGeoreference;
class ACesiumSunSky;
class UCesiumPolygonRasterOverlay;
class UZoomiesEarth;
class UZoomiesPlaces;
struct FCesium3DTilesetLoadFailureDetails;

/**
 * The Earth itself: ground, sun and sky. The only code that talks to Cesium.
 * With the player's Google key the ground is Google's 3D world. Without it, it is
 * aerial photos on ZoomiesTerrain's real hills, or on a smooth globe if those can't be had.
 */
UCLASS()
class AZoomiesGlobe : public AActor
{
	GENERATED_BODY()

public:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;

	/** Moves the world to a place on Earth and lights it for a late afternoon there. */
	void GoTo(double Lon, double Lat);

	/**
	 * Finds the ground's height above the ellipsoid, in metres. Calls back once on the game
	 * thread, with nothing if Google's ground could not say. Without Google it waits a while for
	 * the homes of ZoomiesWorld, so that they stand before he falls, and then takes the bare ground.
	 */
	void FindHeight(double Lon, double Lat, TFunction<void(TOptional<double>)> Done);

	/** Loads the ground again, with or without Google, after the key has changed. */
	void ReloadGround();

	/** Hides the Earth and its light and stops loading it, while the player is inside a wonder. */
	void SetShown(bool bShow);

	/** Times the usual error. ZoomiesPace asks for it when the game is slow. */
	void SetCoarseness(double Times);
	/** Flying needs short frames. While the player waits, the ground may take longer in each and come sooner. */
	void SetHurry(bool bHurry);

	bool HasGoogle() const { return bGoogle; }
	/** 0 to 100. */
	float GetLoaded() const;
	/** What went wrong with Google's ground, for the player. Empty if nothing did. */
	const FText& GetTrouble() const { return Trouble; }

private:
	void FollowOrigin(const FTransform& OldToNew);
	void WaitForGround(double Lon, double Lat, double Until, TSharedRef<TOptional<double>> Bare, TFunction<void(TOptional<double>)> Done);
	void LoadGround();
	void AddPhotos();
	/** Hides this ground where ZoomiesWorld has laid its own, better one. */
	void CutOut(FIntPoint Tile, const TArray<FVector2D>& Corners);
	void FillIn(FIntPoint Tile);
	void CutSoon();
	void Cut();
	void OnGroundFailed(const FCesium3DTilesetLoadFailureDetails& Details);

	UPROPERTY() TObjectPtr<UZoomiesEarth> Earth;
	UPROPERTY() TObjectPtr<ACesiumGeoreference> Georeference;
	UPROPERTY() TObjectPtr<ACesiumSunSky> Sky;
	UPROPERTY() TObjectPtr<AZoomiesGround> Ground;

	UPROPERTY() TObjectPtr<UZoomiesPlaces> Places;
	/** Each tile of ZoomiesWorld that lies ready, with its corners. */
	TMap<FIntPoint, TArray<FVector2D>> Cuts;
	UPROPERTY() TArray<TObjectPtr<ACesiumCartographicPolygon>> Holes;
	UPROPERTY() TObjectPtr<UCesiumPolygonRasterOverlay> Cutter;

	FTimerHandle Cutting;
	FTimerHandle Telling;
	FDelegateHandle FailureHandle;
	FText Trouble;
	double Coarseness = 1;
	bool bGoogle = false;
	bool bHurrying = true;
	/** Google did not let us in. The free ground stands in until the key changes or the game starts again. */
	bool bGoogleFailed = false;
	/** ZoomiesTerrain's ground failed. */
	bool bSmooth = false;
};
