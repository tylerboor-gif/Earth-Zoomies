#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"

#include "ZoomiesGlobe.generated.h"

class AZoomiesGround;
class AZoomiesSky;
class ACesiumCartographicPolygon;
class ACesiumGeoreference;
class ACesiumSunSky;
class APostProcessVolume;
class AStaticMeshActor;
class UCesiumPolygonRasterOverlay;
class UZoomiesEarth;
class UZoomiesHoles;
class UZoomiesPlaces;
struct FCesium3DTilesetLoadFailureDetails;

/**
 * The Earth itself: ground, sun and sky. The only code that talks to Cesium.
 * With the player's Google key the ground is Google's 3D world, houses and all. Without it, it is
 * ZoomiesTerrain's real hills and photos, or photos on a smooth globe if those can't be had. The ground
 * stays from place to place: only a new key loads another one.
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
	/** Only the light. On a trip it goes along, so that the sun never jumps. */
	void LightUp(double Lon, double Lat);
	/** Loads the ground as it will look when he falls towards this place, until StopPreparing. */
	void PrepareFor(double Lon, double Lat);
	void StopPreparing();
	/** While he travels, a few times a second: true once the ground within 2.5 km of that place is sharp. Then the far sides are loaded too. */
	bool IsNearSharp();

	/**
	 * Finds the ground's height above the ellipsoid, in metres. Calls back once on the game thread, with nothing if
	 * nobody could say. Where our own homes will stand it waits a while for them, so that they are there before he
	 * falls, and then takes the bare ground. Asking again forgets the last question.
	 */
	void FindHeight(double Lon, double Lat, TFunction<void(TOptional<double>)> Done);
	/** The bare ground's height there, or straight below him if that is known at once. Rough, but never late. */
	double GuessHeight(const FVector& World) const;

	/** Loads the ground again, with or without Google, after the key has changed. */
	void ReloadGround();

	/** Hides the Earth and its light and stops loading it, while the player is inside a wonder. */
	void SetShown(bool bShow);

	/** Around the globe there are stars. Nobody sees them from below, so they are only drawn on a trip. */
	void ShowStars(bool bShow);

	/** Times the usual error. ZoomiesPace asks for it when the game is slow. */
	void SetCoarseness(double Times);
	/** Flying needs short frames. While the player waits, the ground may take longer in each and come sooner. */
	void SetHurry(bool bHurry);

	bool HasGoogle() const { return bGoogle; }
	/**
	 * With a Google key only: our own homes and streets instead of Google's photographed ones, which look right from the
	 * air and soft from the street. Both at once would stand inside each other.
	 */
	void SetOwnHomes(bool bOwn);
	bool HasOwnHomes() const { return !bGoogle || bOwnHomes; }
	/** 0 to 100. */
	float GetLoaded() const;
	/** What went wrong with Google's ground, for the player. Empty if nothing did. */
	const FText& GetTrouble() const { return Trouble; }

private:
	void FollowOrigin(const FTransform& OldToNew);
	void PlaceEarth();
	void LightPlainly();
	void LoadGround();
	void AddPhoto(const FString& Url, int32 Deepest);
	void AskHeight();
	void AskGoogle();
	void LookForHomes();
	void AnswerHeight(TOptional<double> Height);
	void PlacePreview();
	void ChooseHomes();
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
	/** Looks after the light, the clouds and the finish of the picture. Null with -NoSky. */
	UPROPERTY() TObjectPtr<AZoomiesSky> Weather;
	/** Only without it. */
	UPROPERTY() TObjectPtr<APostProcessVolume> Picture;

	UPROPERTY() TObjectPtr<AStaticMeshActor> Stars;
	UPROPERTY() TObjectPtr<UZoomiesPlaces> Places;
	/** Each tile of ZoomiesWorld that lies ready, with its corners. */
	TMap<FIntPoint, TArray<FVector2D>> Cuts;
	/** For ZoomiesTerrain's ground. */
	UPROPERTY() TObjectPtr<UZoomiesHoles> OwnHoles;
	/** For any other, Cesium's way. */
	UPROPERTY() TArray<TObjectPtr<ACesiumCartographicPolygon>> Holes;
	UPROPERTY() TObjectPtr<UCesiumPolygonRasterOverlay> Cutter;

	/** The height that somebody waits for. */
	struct FQuestion
	{
		double Lon = 0.0, Lat = 0.0;
		TFunction<void(TOptional<double>)> Done;
		TOptional<double> Bare;
		double Until = 0.0; // in the game's real seconds, then the bare ground will do
	};
	FQuestion Question;
	int32 Asked = 0; // so that an answer to an older question is ignored
	FTimerHandle Looking;

	TOptional<FVector2D> Preview;
	/**
	 * Straight down at first. Once the near ground is sharp, also to all four sides as far as the horizon, because he
	 * tumbles. All at once would load the far land first: Cesium begins where a camera points.
	 */
	TArray<int32> PreviewCameras;
	bool bNearSharp = false;

	FTimerHandle Cutting;
	FTimerHandle Telling;
	FDelegateHandle FailureHandle;
	FText Trouble;
	double Coarseness = 1;
	bool bGoogle = false;
	bool bHurrying = true;
	/** Google did not let us in. The free ground stands in until the key changes or the game starts again. */
	bool bGoogleFailed = false;
	bool bOwnHomes = false;
	bool bShown = true;
	/** ZoomiesTerrain's ground failed. */
	bool bSmooth = false;
};
