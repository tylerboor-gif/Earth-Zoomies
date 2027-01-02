#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "ZoomiesStage.h"

#include "ZoomiesPlaces.generated.h"

class AZoomiesSkyline;
class AZoomiesTile;
class UMaterialInstanceDynamic;
class UStaticMesh;
struct FZoomiesPlacesInner;

struct FZoomiesGroundFacts
{
	/** A street, a walk, a drive, or the paved ground of a centre. */
	bool bPaved = false;
	/** Green by the photograph. Dry grass is not. */
	bool bGrass = false;
	/** Away from the ground. */
	FVector Normal = FVector::UpVector;
	/** How the ground looks around there by the photograph, some 20 m wide, linear. Alpha 0 while that isn't known. On a roof this is its own, though that is no ground. */
	FLinearColor Colour = FLinearColor(0, 0, 0, 0);
};

/** A tile stands: drawn, solid, with its own ground. Corners as longitude and latitude: north-west, north-east, south-east, south-west. */
DECLARE_MULTICAST_DELEGATE_TwoParams(FZoomiesTileReady, FIntPoint /*Id*/, const TArray<FVector2D>& /*Corners*/);
DECLARE_MULTICAST_DELEGATE_OneParam(FZoomiesTileGone, FIntPoint /*Id*/);

/** The real homes and streets around the player, wherever on Earth that is. Works by itself once the game runs. */
UCLASS()
class ZOOMIESWORLD_API UZoomiesPlaces : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	static UZoomiesPlaces* Get(const UObject* WorldContext);

	/** The globe's own ground may be cut away below this tile now. */
	FZoomiesTileReady OnTileReady;
	/** Just before the tile goes. Only for tiles that were ready. */
	FZoomiesTileGone OnTileGone;
	/** For those who start listening late: the tiles that are ready. */
	TArray<FIntPoint> GetReadyTiles() const;
	static TArray<FVector2D> CornersOf(const FIntPoint& Tile);

	/** What GetBare answers has changed. */
	FSimpleMulticastDelegate OnBare;
	/** Land that another part has given back and that none of our tiles covers yet, in longitude and latitude. The globe has to stay there. */
	TArray<TArray<FVector2D>> GetBare() const;

	/** For the opening drop: starts on this place before the player gets there. */
	void PrepareFor(double Lon, double Lat);
	/** No grass grows here any more, such as in a crater. World position and centimetres. */
	void Flatten(const FVector& Where, float Radius);
	/** Is this spot on the ground a lawn, by the photograph and the map? World position. Craters don't count. */
	bool IsGrass(const FVector& Where) const;
	/** What lies at this spot? False where none of our ground does, such as on a roof or beyond the tiles. World position. */
	bool FindGround(const FVector& Where, FZoomiesGroundFacts& Out) const;
	/** False takes all homes and streets down and asks for none, true starts again. For a ground that brings its own houses, such as Google's. */
	void SetWanted(bool bNow);
	/** From 0 to 1: how far the homes, streets and ground of this place are. 1: he can land there. */
	float GetReadiness(double Lon, double Lat) const;

	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void OnWorldBeginPlay(UWorld& World) override;
	virtual void Deinitialize() override;
	virtual void Tick(float Seconds) override;
	virtual TStatId GetStatId() const override;

private:
	void StartBuilder(bool bApart);
	void SendClaims();
	void OnClaims();
	void LetGoOfAll();
	void LetGoOf(const FIntPoint& Tile);
	void LookAround();
	void Want(const FIntPoint& Tile);
	void BuildKinds();
	void KeepClear(const FIntPoint& Tile, AZoomiesTile& Of) const;
	/** Asks for tall buildings further off, one tile at a time, and hides those whose own tile stands. */
	void AskPhoto(const FIntPoint& Tile, AZoomiesTile& Of);
	void AskTrees(const FIntPoint& Tile);
	void LookFar(double Lon, double Lat, bool bMayAsk);
	void Measure(double Lon, double Lat, double Speed);

	TSharedPtr<FZoomiesPlacesInner> Inner;

	UPROPERTY(Transient)
	TMap<FIntPoint, TObjectPtr<AZoomiesTile>> Tiles;

	/** Tiles that stand although their land has changed. Each goes when its new version in Tiles can take its place. */
	UPROPERTY(Transient)
	TMap<FIntPoint, TObjectPtr<AZoomiesTile>> Replaced;

	/** Tiles far behind him that are being taken down, a little in each frame. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<AZoomiesTile>> Leaving;

	/** What stands in many copies: trees by their kind in src/plants/species.js, a metre tall, then props and cars. Kept here so that they live. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UStaticMesh>> Models;

	/** The pictures of far trees have to know whether Lumen carries the light. */
	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> FarTrees;
	float Bounce = -1.f;
	void TuneFarTrees();
	/** A tile has come or gone, so others must know on which sides they stand alone. */
	bool bSidesChanged = false;
	/** Tiles that were asked for, and when to ask again. */
	TMap<FIntPoint, double> Asked;
	/** Tiles whose trees did not come, and when to ask again. */
	TMap<FIntPoint, double> Treeless;
	/** When each tile was asked for, for the log. */
	TMap<FIntPoint, double> Began;
	/** Those that stand, be it in their old version. */
	TSet<FIntPoint> Ready;
	/** How often the land of a tile has changed. What was asked for before the last change is dropped. */
	TMap<FIntPoint, int32> Versions;
	/** The claims that the builder knows, and the corners of those taken back while tiles of ours still leave their land out. */
	TArray<FZoomiesClaim> Told;
	TArray<TArray<FVector2D>> GivenBack;
	/** Asked for and not here yet. */
	TSet<FIntPoint> Coming;
	bool bWanted = true;

	/** Tall buildings seen from afar, by street tile. Nothing where there are none. */
	UPROPERTY(Transient)
	TMap<FIntPoint, TObjectPtr<AZoomiesSkyline>> Skyline;
	/** The one asked for, until when to wait for it, and when to try again after a failure. */
	FIntPoint FarAsked = FIntPoint(-1, -1);
	double FarUntil = 0.0, FarAgain = 0.0;
	/** Grows when all is let go, so that what comes late is dropped. */
	int32 FarRound = 0;
	double NextLook = 0.0;
	/** The spot of the last laser scan, and when another may start. */
	FVector2D Measured = FVector2D(1000.0, 1000.0);
	double NextMeasure = 0.0;
	double PreparedUntil = 0.0;
	FVector2D Prepared = FVector2D::ZeroVector;
	bool bGoalStands = false; // the homes there, and as far around as he sees them well
	/** The spot that the builder knows he is at, in tiles. */
	FVector2D ToldHere = FVector2D::ZeroVector;
	FDelegateHandle Moved, Claimed, Landed;
	bool bToldClaims = false;
};
