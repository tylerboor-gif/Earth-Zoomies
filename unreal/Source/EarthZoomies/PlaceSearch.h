#pragma once

#include "CoreMinimal.h"

struct FPlace
{
	FString Name;
	double Lat = 0.0;
	double Lon = 0.0;
};

/** Finds an address or a place's name. Asks the US Census first for street addresses, then Photon (OpenStreetMap). */
namespace PlaceSearch
{
	/** Good places for a first drop. */
	const TArray<FPlace>& Favourites();

	/** Calls back once, on the game thread. Without a place, the text says why, for the player. */
	void Find(const FString& Text, TFunction<void(TOptional<FPlace>, const FString&)> Done);
}
