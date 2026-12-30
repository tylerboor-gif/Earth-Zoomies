#pragma once

#include <atomic>
#include <functional>

#include "Containers/Ticker.h"
#include "CoreMinimal.h"
#include "../Core/TerrainService.h"

class IHttpRequest;
class IImageWrapperModule;

/**
 * Gets elevation pictures from the web and keeps them on disk for the next flight. Make it on the game thread; Fetch
 * may be called on any.
 */
class FElevationPictures : public TSharedFromThis<FElevationPictures, ESPMode::ThreadSafe>
{
public:
	using FDone = std::function<void(ZoomiesTerrain::FPixels)>;

	FElevationPictures();

	void Fetch(const ZoomiesTerrain::FPictureKey& Key, FDone Done);
	/** Drops everything under way. On the game thread. */
	void Stop();
	/** Deletes the oldest pictures once there are too many. */
	void Tidy() const;

private:
	void Download(const ZoomiesTerrain::FPictureKey& Key, int32 Attempt, FDone Done);
	/** Takes a finished download apart, on another thread. */
	void Finish(const ZoomiesTerrain::FPictureKey& Key, TArray<uint8> File, FDone Done);
	ZoomiesTerrain::FPixels Decode(const TArray<uint8>& File) const;
	FString FileOf(const ZoomiesTerrain::FPictureKey& Key) const;

	IImageWrapperModule& Images;
	FString Folder;
	/** Only the game thread touches these two. */
	TMap<uint32, TSharedPtr<IHttpRequest, ESPMode::ThreadSafe>> UnderWay;
	uint32 LastId = 0;
	/** Until when one attempt is enough, because the last one found no internet. */
	double OfflineUntil = 0.0;
	std::atomic<bool> bStopped = false;
};
