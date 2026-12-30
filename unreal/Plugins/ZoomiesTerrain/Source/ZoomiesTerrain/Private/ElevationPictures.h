#pragma once

#include <functional>

#include "CoreMinimal.h"
#include "../Core/TerrainService.h"
#include "QuietDownloads.h"

class IImageWrapperModule;

/**
 * Gets elevation pictures from the web and keeps them on disk for the next flight. Make it on the game thread; Fetch
 * may be called on any.
 */
class FElevationPictures : public TSharedFromThis<FElevationPictures, ESPMode::ThreadSafe>
{
public:
	using FDone = std::function<void(ZoomiesTerrain::FPixels)>;

	explicit FElevationPictures(TSharedRef<FQuietDownloads, ESPMode::ThreadSafe> InDownloads);

	void Fetch(const ZoomiesTerrain::FPictureKey& Key, FDone Done);
	/** Deletes the oldest pictures once there are too many. */
	void Tidy() const;

private:
	/** Takes a finished download apart, on another thread. */
	void Finish(const ZoomiesTerrain::FPictureKey& Key, TArray<uint8> File, FDone Done);
	ZoomiesTerrain::FPixels Decode(const TArray<uint8>& File) const;
	FString FileOf(const ZoomiesTerrain::FPictureKey& Key) const;

	IImageWrapperModule& Images;
	FString Folder;
	const TSharedRef<FQuietDownloads, ESPMode::ThreadSafe> Downloads;
};
