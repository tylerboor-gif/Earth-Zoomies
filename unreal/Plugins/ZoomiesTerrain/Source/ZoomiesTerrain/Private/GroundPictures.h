#pragma once

#include <functional>

#include "CoreMinimal.h"
#include "../Core/BareGround.h"
#include "../Core/Photos.h"
#include "../Core/TerrainService.h"
#include "KeptFiles.h"

class IImageWrapperModule;

/** The pictures that the ground is made of: heights as colours, and photographs. Make it on the game thread; the rest may be called on any. */
class FGroundPictures : public TSharedFromThis<FGroundPictures, ESPMode::ThreadSafe>
{
public:
	using FDone = std::function<void(ZoomiesTerrain::FPixels)>;

	explicit FGroundPictures(const TSharedRef<FQuietDownloads, ESPMode::ThreadSafe>& Downloads);

	/** One file of Mapterhorn's bare heights, as it comes. */
	void FetchBare(const ZoomiesTerrain::FPictureKey& Key, std::function<void(ZoomiesTerrain::EBareAnswer, std::vector<uint8>)> Done);
	/** The older map of heights. */
	void FetchHeights(const ZoomiesTerrain::FPictureKey& Key, FDone Done);
	void FetchPhoto(const ZoomiesTerrain::FPhotoKey& Key, FDone Done);
	void Tidy() const;

private:
	void Fetch(FKeptFiles& From, const FString& Name, const FString& Url, FDone Done);
	ZoomiesTerrain::FPixels Decode(const TArray<uint8>& File) const;

	IImageWrapperModule& Images;
	const TSharedRef<FKeptFiles, ESPMode::ThreadSafe> Bare, Heights, Photos;
};
