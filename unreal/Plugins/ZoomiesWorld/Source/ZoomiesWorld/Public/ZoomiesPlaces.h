#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"

#include "ZoomiesPlaces.generated.h"

class AZoomiesTile;
struct FZoomiesPlacesInner;

/** The real homes and streets around the player, wherever on Earth that is. Works by itself once the game runs. */
UCLASS()
class ZOOMIESWORLD_API UZoomiesPlaces : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	static UZoomiesPlaces* Get(const UObject* WorldContext);

	/** For the opening drop: starts on this place before the player gets there. */
	void PrepareFor(double Lon, double Lat);
	/** From 0 to 1: how much of the ground around this place stands ready. */
	float GetReadiness(double Lon, double Lat) const;

	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void OnWorldBeginPlay(UWorld& World) override;
	virtual void Deinitialize() override;
	virtual void Tick(float Seconds) override;
	virtual TStatId GetStatId() const override;

private:
	void LookAround();
	void Want(const FIntPoint& Tile);

	TSharedPtr<FZoomiesPlacesInner> Inner;

	UPROPERTY(Transient)
	TMap<FIntPoint, TObjectPtr<AZoomiesTile>> Tiles;

	/** Tiles that were asked for, and when to ask again. */
	TMap<FIntPoint, double> Asked;
	double NextLook = 0.0;
	double PreparedUntil = 0.0;
	FVector2D Prepared = FVector2D::ZeroVector;
	FDelegateHandle Moved;
};
