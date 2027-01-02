#include "GroundPictures.h"

#include "IImageWrapper.h"
#include "IImageWrapperModule.h"
#include "Modules/ModuleManager.h"

using namespace ZoomiesTerrain;

FGroundPictures::FGroundPictures(const TSharedRef<FQuietDownloads, ESPMode::ThreadSafe>& Downloads)
	: Images(FModuleManager::LoadModuleChecked<IImageWrapperModule>(TEXT("ImageWrapper")))
	// About 6,000 pictures of heights and 50,000 photos.
	, Bare(MakeShared<FKeptFiles, ESPMode::ThreadSafe>(Downloads, TEXT("BareGround"), 600))
	, Heights(MakeShared<FKeptFiles, ESPMode::ThreadSafe>(Downloads, TEXT("Elevation"), 200))
	, Photos(MakeShared<FKeptFiles, ESPMode::ThreadSafe>(Downloads, TEXT("Photos"), 800))
{
	Bare->RememberMissing();
}

void FGroundPictures::FetchBare(const FPictureKey& Key, std::function<void(EBareAnswer, std::vector<uint8>)> Done)
{
	Bare->Get(FString::Printf(TEXT("%d-%d-%d.webp"), Key.Zoom, Key.X, Key.Y), FString::Printf(TEXT("https://tiles.mapterhorn.com/%d/%d/%d.webp"), Key.Zoom, Key.X, Key.Y),
		[Done = MoveTemp(Done)](const TArray<uint8>& File, bool bLast)
	{
		const bool bMissing = File.Num() == 1, bGood = bMissing || (File.Num() > 20 && !FMemory::Memcmp(File.GetData() + 8, "WEBP", 4));
		if (bGood) Done(bMissing ? EBareAnswer::Missing : EBareAnswer::Came, std::vector<uint8>(File.GetData(), File.GetData() + File.Num()));
		else if (bLast) Done(EBareAnswer::Failed, {});
		return bGood;
	});
}

void FGroundPictures::FetchHeights(const FPictureKey& Key, FDone Done)
{
	// In the far south its finer pictures show the rock below the ice, or nothing.
	if (Key.Zoom > 4 && Key.Y >= (1 << Key.Zoom) * 0.7096)
	{
		Done({});
		return;
	}
	Fetch(*Heights, FString::Printf(TEXT("%d-%d-%d.png"), Key.Zoom, Key.X, Key.Y),
		FString::Printf(TEXT("https://elevation-tiles-prod.s3.amazonaws.com/terrarium/%d/%d/%d.png"), Key.Zoom, Key.X, Key.Y), MoveTemp(Done));
}

void FGroundPictures::FetchPhoto(const FPhotoKey& Key, FDone Done)
{
	const bool bWorld = Key.Source == EPhotoSource::World;
	Fetch(*Photos, FString::Printf(TEXT("%s-%d-%d-%d.jpg"), bWorld ? TEXT("world") : TEXT("america"), Key.Zoom, Key.X, Key.Y),
		bWorld ? FString::Printf(TEXT("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025/default/WGS84/%d/%d/%d.jpg"), Key.Zoom, Key.Y, Key.X)
			: FString::Printf(TEXT("https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/%d/%d/%d"), Key.Zoom, Key.Y, Key.X), MoveTemp(Done));
}

void FGroundPictures::Fetch(FKeptFiles& From, const FString& Name, const FString& Url, FDone Done)
{
	From.Get(Name, Url, [Self = AsShared(), Done = MoveTemp(Done)](const TArray<uint8>& File, bool bLast)
	{
		FPixels Pixels = Self->Decode(File);
		const bool bGood = Pixels.IsWhole();
		if (bGood || bLast) Done(bGood ? MoveTemp(Pixels) : FPixels());
		return bGood;
	});
}

FPixels FGroundPictures::Decode(const TArray<uint8>& File) const
{
	FPixels Pixels;
	if (File.IsEmpty()) return Pixels;
	// The photos of America are JPEG, but PNG along its border.
	const EImageFormat Format = Images.DetectImageFormat(File.GetData(), File.Num());
	if (Format != EImageFormat::PNG && Format != EImageFormat::JPEG) return Pixels;
	const TSharedPtr<IImageWrapper> Wrapper = Images.CreateImageWrapper(Format);
	TArray64<uint8> Raw;
	if (Wrapper.IsValid() && Wrapper->SetCompressed(File.GetData(), File.Num()) && Wrapper->GetWidth() == Edge && Wrapper->GetHeight() == Edge
		&& Wrapper->GetRaw(ERGBFormat::RGBA, 8, Raw))
	{
		Pixels.Bytes.assign(Raw.GetData(), Raw.GetData() + Raw.Num());
	}
	return Pixels;
}

void FGroundPictures::Tidy() const
{
	Bare->Tidy();
	Heights->Tidy();
	Photos->Tidy();
}
