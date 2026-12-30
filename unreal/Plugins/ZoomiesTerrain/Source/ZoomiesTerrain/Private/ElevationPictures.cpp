#include "ElevationPictures.h"

#include "Async/Async.h"
#include "HAL/FileManager.h"
#include "IImageWrapper.h"
#include "IImageWrapperModule.h"
#include "Misc/FileHelper.h"
#include "Misc/Guid.h"
#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"

using namespace ZoomiesTerrain;

namespace
{
	/** About 8,000 pictures. */
	constexpr int64 MostOnDisk = 600LL * 1024 * 1024;
	constexpr int64 LeftAfterTidying = 400LL * 1024 * 1024;
}

FElevationPictures::FElevationPictures(TSharedRef<FQuietDownloads, ESPMode::ThreadSafe> InDownloads)
	: Images(FModuleManager::LoadModuleChecked<IImageWrapperModule>(TEXT("ImageWrapper")))
	, Folder(FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Elevation")))
	, Downloads(MoveTemp(InDownloads))
{
}

FString FElevationPictures::FileOf(const FPictureKey& Key) const
{
	return FPaths::Combine(Folder, FString::Printf(TEXT("%d-%d-%d.png"), Key.Zoom, Key.X, Key.Y));
}

void FElevationPictures::Fetch(const FPictureKey& Key, FDone Done)
{
	Async(EAsyncExecution::ThreadPool, [Self = AsShared(), Key, Done = MoveTemp(Done)]
	{
		if (Self->Downloads->IsStopped()) return;
		TArray<uint8> File;
		if (FFileHelper::LoadFileToArray(File, *Self->FileOf(Key), FILEREAD_Silent))
		{
			FPixels Pixels = Self->Decode(File);
			if (Pixels.IsWhole()) { Done(MoveTemp(Pixels)); return; }
		}
		const FString Url = FString::Printf(TEXT("https://elevation-tiles-prod.s3.amazonaws.com/terrarium/%d/%d/%d.png"), Key.Zoom, Key.X, Key.Y);
		Self->Downloads->Get(Url, [Self, Key, Done](int32 Status, const TArray<uint8>& Came)
		{
			if (Status == 200) Self->Finish(Key, Came, Done);
			else Done({});
		});
	});
}

void FElevationPictures::Finish(const FPictureKey& Key, TArray<uint8> File, FDone Done)
{
	Async(EAsyncExecution::ThreadPool, [Self = AsShared(), Key, File = MoveTemp(File), Done = MoveTemp(Done)]
	{
		FPixels Pixels = Self->Decode(File);
		const bool bGood = Pixels.IsWhole();
		Done(MoveTemp(Pixels));
		if (!bGood) return;
		// Under another name first, so that a game that ends halfway leaves no half picture.
		const FString Name = Self->FileOf(Key), Part = Name + TEXT(".") + FGuid::NewGuid().ToString() + TEXT(".part");
		if (FFileHelper::SaveArrayToFile(File, *Part, &IFileManager::Get(), FILEWRITE_Silent))
		{
			IFileManager::Get().Move(*Name, *Part, true, false, false, true);
		}
	});
}

FPixels FElevationPictures::Decode(const TArray<uint8>& File) const
{
	FPixels Pixels;
	const TSharedPtr<IImageWrapper> Wrapper = Images.CreateImageWrapper(EImageFormat::PNG);
	TArray64<uint8> Raw;
	if (Wrapper.IsValid() && Wrapper->SetCompressed(File.GetData(), File.Num()) && Wrapper->GetWidth() == Edge && Wrapper->GetHeight() == Edge
		&& Wrapper->GetRaw(ERGBFormat::RGBA, 8, Raw))
	{
		Pixels.Bytes.assign(Raw.GetData(), Raw.GetData() + Raw.Num());
	}
	return Pixels;
}

void FElevationPictures::Tidy() const
{
	struct FKeptFile { FString Name; FDateTime Date; int64 Size; };
	TArray<FKeptFile> Files;
	int64 Total = 0;
	IFileManager& Disk = IFileManager::Get();
	Disk.IterateDirectoryStat(*Folder, [&Files, &Total](const TCHAR* Name, const FFileStatData& About)
	{
		if (!About.bIsDirectory)
		{
			Files.Add({ Name, About.ModificationTime, About.FileSize });
			Total += About.FileSize;
		}
		return true;
	});
	if (Total <= MostOnDisk) return;
	Files.Sort([](const FKeptFile& A, const FKeptFile& B) { return A.Date < B.Date; });
	for (const FKeptFile& File : Files)
	{
		if (Total <= LeftAfterTidying) break;
		if (Disk.Delete(*File.Name, false, false, true)) Total -= File.Size;
	}
}
