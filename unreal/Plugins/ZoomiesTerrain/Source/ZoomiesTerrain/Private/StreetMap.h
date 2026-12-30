#pragma once

#include <cstdint>
#include <functional>
#include <vector>

#include "CoreMinimal.h"
#include "QuietDownloads.h"

/** Tiles of OpenStreetMap from OpenFreeMap, the same that the homes are built from. Make it on the game thread. */
class FStreetMap : public TSharedFromThis<FStreetMap, ESPMode::ThreadSafe>
{
public:
	/** Whether the tile came, and its file. */
	using FDone = std::function<void(bool, std::vector<std::uint8_t>)>;

	explicit FStreetMap(TSharedRef<FQuietDownloads, ESPMode::ThreadSafe> InDownloads) : Downloads(MoveTemp(InDownloads)) {}

	/** A column and row at zoom 14. On any thread. */
	void Fetch(int32 X, int32 Y, FDone Done);

private:
	void FetchNow(int32 X, int32 Y, FDone Done);

	const TSharedRef<FQuietDownloads, ESPMode::ThreadSafe> Downloads;
	/** Only the game thread touches these. The tiles' address changes every week, so it is asked for first. */
	FString Pattern;
	TArray<TFunction<void()>> Waiting;
};
