#pragma once

#include <cstdint>
#include <functional>
#include <vector>

#include "CoreMinimal.h"
#include "KeptFiles.h"

/** Tiles of OpenStreetMap from OpenFreeMap, the same that the homes are built from. Make it on the game thread. */
class FStreetMap : public TSharedFromThis<FStreetMap, ESPMode::ThreadSafe>
{
public:
	/** Whether the tile came, and its file. */
	using FDone = std::function<void(bool, std::vector<std::uint8_t>)>;

	explicit FStreetMap(const TSharedRef<FQuietDownloads, ESPMode::ThreadSafe>& InDownloads);

	/** On any thread. */
	void Fetch(int32 Zoom, int32 X, int32 Y, FDone Done);
	void Tidy() const { Files->Tidy(); }

private:
	/** The address with {z}, {x} and {y} in it, or nothing. */
	void FindPattern(TFunction<void(const FString&)> Found);

	const TSharedRef<FQuietDownloads, ESPMode::ThreadSafe> Downloads;
	const TSharedRef<FKeptFiles, ESPMode::ThreadSafe> Files;
	/** Only the game thread touches these. The tiles' address changes every week, so it is asked for first. */
	FString Pattern;
	TArray<TFunction<void(const FString&)>> Waiting;
};
