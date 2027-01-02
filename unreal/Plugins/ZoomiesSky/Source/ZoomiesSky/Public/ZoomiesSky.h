#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"

#include "ZoomiesSky.generated.h"

class APostProcessVolume;
class UDirectionalLightComponent;
class UMaterialInstanceDynamic;
class USkyAtmosphereComponent;
class USkyLightComponent;
class UVolumetricCloudComponent;
class UZoomiesEarth;

/**
 * How the outdoors looks: the sun's colour, the light in the shade, clouds and their shadows, haze, exposure and the finish
 * of the picture. Somebody else owns the sun, the sky's light and the air, and places them; this only gives them their looks.
 *
 * How rich it may be is the console variable zoomies.Sky: 0 no clouds, 1 plain, 2 normal, 3 rich. It can change in flight.
 */
UCLASS(NotPlaceable, Transient)
class ZOOMIESSKY_API AZoomiesSky : public AActor
{
	GENERATED_BODY()

public:
	/** Null with -NoSky, which is how the game opens after this plugin has stopped it. */
	static AZoomiesSky* Make(UWorld* World, UDirectionalLightComponent* Sun, USkyLightComponent* Dome, USkyAtmosphereComponent* Air);

	AZoomiesSky();
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
	virtual void Tick(float Seconds) override;

	/** Where the player is or will land. While he is in space, the clouds gather around this place and leave it a gap. */
	void Gather(double Lon, double Lat);
	/** Metres above the ellipsoid of the ground there, once it is known: the clouds float above it. */
	void SetGround(double Height);
	/** False inside a wonder, which brings its own light and picture. */
	void SetShown(bool bShow);

	/** For trying things out: zoomies.SkyTry Name Value. Says what there is if the name is wrong. */
	void Try(const FString& Name, float Value);

private:
	void Dress();
	void Finish();
	void SetClouds();
	void FollowOrigin(const FTransform& OldToNew);
	FVector Eye() const;
	void Whirl(float Seconds);

	/** Every number of the look. Zoomies.SkyTry knows them by these names. */
	struct FLook
	{
		// The sun and the light in its shade.
		float SunRed = 1.0f, SunGreen = 0.9f, SunBlue = 0.76f;
		float SkyLight = 1.15f, SkyRed = 1.0f, SkyGreen = 0.95f, SkyBlue = 0.88f;
		/** In place of SkyLight and Low where Lumen bounces the light: it leaves shade darker than our stand-ins do. */
		float LumenSkyLight = 1.25f, LumenLow = 0.55f;
		/** Candelas a square metre: how bright sunlit ground looks from a wall in the shade. */
		float Ground = 3300.0f;
		/** Lux: what sunlit walls throw across a street onto those in the shade. */
		float Fill = 4500.0f;
		// The air.
		float Haze = 0.004f, HazeAhead = 0.8f, Blue = 0.0331f;
		// Clouds. Metres, and shares of one.
		float Share = 0.3f, Base = 1450.0f, Deep = 950.0f, Bite = 1.1f, Edge = 3.0f, Thick = 0.022f, Murk = 2.0f, Frill = 0.28f, Bright = 1.0f, CloudSky = 1.0f, CloudGround = 3000.0f, Shadow = 0.8f;
		/** How much of the sun a thick cloud takes from the land, seen from the ground: all of it looks like dusk there, because the exposure hardly follows. From 1,200 m up it is always all of it. */
		float Shade = 0.55f;
		// Exposure, in the steps of a camera.
		/** Darkest 12.5 lets the eye open for a house front in the shade. At 11.8 a sunny lawn before dark trees got pale; at 13.2 shade looked like dusk. */
		float Darkest = 12.5f, Brightest = 13.9f, Bias = 0.1f;
		// The finish.
		float Bloom = 0.5f, Vignette = 0.3f, Warmth = 6800.0f, Colour = 1.12f, Contrast = 1.07f, Shoulder = 0.26f, Toe = 0.55f, Slope = 0.88f, High = 0.8f, Low = 0.7f;
	};
	FLook Look;

	UPROPERTY() TObjectPtr<UZoomiesEarth> Earth;
	UPROPERTY() TObjectPtr<UDirectionalLightComponent> Sun;
	UPROPERTY() TObjectPtr<USkyLightComponent> Dome;
	UPROPERTY() TObjectPtr<USkyAtmosphereComponent> Air;
	UPROPERTY() TObjectPtr<UDirectionalLightComponent> Fill;
	UPROPERTY() TObjectPtr<UVolumetricCloudComponent> Clouds;
	UPROPERTY() TObjectPtr<UMaterialInstanceDynamic> Stuff;
	UPROPERTY() TObjectPtr<APostProcessVolume> Picture;

	/** Metres to add to a world position to find its place in the clouds' pictures. */
	FVector2D Shift = FVector2D::ZeroVector;
	FVector2D Middle = FVector2D::ZeroVector; // longitude and latitude
	double Rising = 0.0;
	float Shading = 1.0f; // how much of the sun a cloud takes from the land at this height, see FLook::Shade
	double Ground = 0.0, Floor = 0.0; // metres above the ellipsoid, wanted and as it is
	double Sees = 0.0;
	double Looked = 0.0;
	FQuat Looks = FQuat::Identity; // where the view pointed a frame ago
	float Whirls = 0.0f; // seconds for which it still counts as turning fast
	float Presence = 0.0f;
	int32 Rich = -1;
	bool bBounces = false; // Lumen does it
	bool bShown = true;
};
