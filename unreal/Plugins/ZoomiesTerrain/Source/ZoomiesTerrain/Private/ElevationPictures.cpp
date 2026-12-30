#include "ElevationPictures.h"

#include "Async/Async.h"
#include "HAL/FileManager.h"
#include "HttpModule.h"
#include "IImageWrapper.h"
#include "IImageWrapperModule.h"
#include "Interfaces/IHttpRequest.h"
#include "Interfaces/IHttpResponse.h"
#include "Misc/FileHelper.h"
#include "Misc/Guid.h"
#include "Misc/Paths.h"
#include "Modules/ModuleManager.h"

using namespace ZoomiesTerrain;

namespace
{
	constexpr int32 Attempts = 3;
	/** Seconds for one attempt. Cesium gives up on its tile after 30, and two of these have to fit in. */
	constexpr float Patience = 10.0f;
	constexpr double OfflinePause = 10.0;
	/** About 8,000 pictures. */
	constexpr int64 MostOnDisk = 600LL * 1024 * 1024;
	constexpr int64 LeftAfterTidying = 400LL * 1024 * 1024;

	void Later(float Seconds, TFunction<void()> Do)
	{
		FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateLambda([Do = MoveTemp(Do)](float) { Do(); return false; }), Seconds);
	}
}

FElevationPictures::FElevationPictures()
	: Images(FModuleManager::LoadModuleChecked<IImageWrapperModule>(TEXT("ImageWrapper")))
	, Folder(FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("Elevation")))
{
	FHttpModule::Get();
}

FString FElevationPictures::FileOf(const FPictureKey& Key) const
{
	return FPaths::Combine(Folder, FString::Printf(TEXT("%d-%d-%d.png"), Key.Zoom, Key.X, Key.Y));
}

void FElevationPictures::Fetch(const FPictureKey& Key, FDone Done)
{
	Async(EAsyncExecution::ThreadPool, [Self = AsShared(), Key, Done = MoveTemp(Done)]
	{
		if (Self->bStopped) return;
		TArray<uint8> File;
		if (FFileHelper::LoadFileToArray(File, *Self->FileOf(Key), FILEREAD_Silent))
		{
			FPixels Pixels = Self->Decode(File);
			if (Pixels.IsWhole()) { Done(MoveTemp(Pixels)); return; }
		}
		AsyncTask(ENamedThreads::GameThread, [Self, Key, Done] { Self->Download(Key, 1, Done); });
	});
}

void FElevationPictures::Download(const FPictureKey& Key, int32 Attempt, FDone Done)
{
	if (bStopped) return;
	const uint32 Id = ++LastId;
	const TSharedRef<IHttpRequest, ESPMode::ThreadSafe> Request = FHttpModule::Get().CreateRequest();
	Request->SetURL(FString::Printf(TEXT("https://elevation-tiles-prod.s3.amazonaws.com/terrarium/%d/%d/%d.png"), Key.Zoom, Key.X, Key.Y));
	Request->SetVerb(TEXT("GET"));
	// Unreal writes the address of a request that times out to the log, and this one says where the player is. So it gets
	// no time limit from Unreal, and is called off here instead.
	Request->SetTimeout(0.0f);
	UnderWay.Add(Id, Request);
	Later(Patience, [Weak = AsWeak(), Id]
	{
		const TSharedPtr<FElevationPictures, ESPMode::ThreadSafe> Self = Weak.Pin();
		const TSharedPtr<IHttpRequest, ESPMode::ThreadSafe> Slow = Self ? Self->UnderWay.FindRef(Id) : nullptr;
		if (Slow) Slow->CancelRequest();
	});

	Request->OnProcessRequestComplete().BindLambda([Self = AsShared(), Id, Key, Attempt, Done = MoveTemp(Done), Began = FPlatformTime::Seconds()](FHttpRequestPtr, FHttpResponsePtr Response, bool bWorked)
	{
		Self->UnderWay.Remove(Id);
		if (Self->bStopped) return;
		const int32 Status = bWorked && Response.IsValid() ? Response->GetResponseCode() : 0;
		if (Status == 200)
		{
			Self->OfflineUntil = 0.0;
			Self->Finish(Key, Response->GetContent(), Done);
			return;
		}

		const double Now = FPlatformTime::Seconds();
		const bool bSlow = Now - Began > Patience * 0.9f;
		// Only a network that failed or a busy server gets better by asking again.
		const bool bWorthIt = (Status == 0 || Status == 429 || Status >= 500) && Now > Self->OfflineUntil;
		if (bWorthIt && Attempt < (bSlow ? 2 : Attempts))
		{
			Later(0.5f * Attempt, [Self, Key, Attempt, Done] { Self->Download(Key, Attempt + 1, Done); });
			return;
		}
		if (Status == 0) Self->OfflineUntil = Now + OfflinePause;
		Done({});
	});
	Request->ProcessRequest();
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

void FElevationPictures::Stop()
{
	bStopped = true;
	TMap<uint32, TSharedPtr<IHttpRequest, ESPMode::ThreadSafe>> Dropped = MoveTemp(UnderWay);
	UnderWay.Reset();
	for (const auto& [Id, Request] : Dropped)
	{
		Request->OnProcessRequestComplete().Unbind();
		Request->CancelRequest();
	}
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
