#include "KeptFiles.h"

#include "Async/Async.h"
#include "GroundThreads.h"
#include "HAL/FileManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Guid.h"
#include "Misc/Paths.h"

FKeptFiles::FKeptFiles(TSharedRef<FQuietDownloads, ESPMode::ThreadSafe> InDownloads, const TCHAR* InFolder, int64 InMegabytes, int32 InDays)
	: Downloads(MoveTemp(InDownloads))
	, Folder(FPaths::Combine(FPaths::ProjectSavedDir(), InFolder))
	, Most(InMegabytes * 1024 * 1024)
	, Days(InDays)
{
}

void FKeptFiles::Get(const FString& Name, const FString& Url, FTake Take)
{
	Get(Name, [Url](TFunction<void(const FString&)> Found) { Found(Url); }, MoveTemp(Take));
}

void FKeptFiles::Get(const FString& Name, TFunction<void(TFunction<void(const FString& Url)>)> Find, FTake Take)
{
	GroundThreads::Do([Self = AsShared(), Path = FPaths::Combine(Folder, Name), Find = MoveTemp(Find), Take = MoveTemp(Take)]
	{
		if (Self->Downloads->IsStopped()) return;
		TArray<uint8> File;
		const bool bFresh = Self->Days == 0 || IFileManager::Get().GetFileAgeSeconds(*Path) < Self->Days * 86400.0;
		if (bFresh && FFileHelper::LoadFileToArray(File, *Path, FILEREAD_Silent) && !File.IsEmpty() && Take(File, false)) return;
		Find([Self, Path, Take](const FString& Url)
		{
			if (Url.IsEmpty())
			{
				GroundThreads::Do([Take] { Take({}, true); });
				return;
			}
			Self->Downloads->Get(Url, [Self, Path, Take](int32 Status, const TArray<uint8>& Came)
			{
				GroundThreads::Do([Self, Path, Take, File = Status == 200 ? Came : Status == 404 && Self->bMissing ? TArray<uint8>{ 0 } : TArray<uint8>()]
				{
					if (Take(File, true) && !File.IsEmpty()) Self->Keep(Path, File);
				});
			});
		});
	});
}

void FKeptFiles::Keep(const FString& Path, const TArray<uint8>& File) const
{
	// Under another name first, so that a game that ends halfway leaves no half file.
	const FString Part = Path + TEXT(".") + FGuid::NewGuid().ToString() + TEXT(".part");
	if (FFileHelper::SaveArrayToFile(File, *Part, &IFileManager::Get(), FILEWRITE_Silent)) IFileManager::Get().Move(*Path, *Part, true, false, false, true);
}

void FKeptFiles::Tidy() const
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
	if (Total <= Most) return;
	Files.Sort([](const FKeptFile& A, const FKeptFile& B) { return A.Date < B.Date; });
	for (const FKeptFile& File : Files)
	{
		if (Total <= Most / 3 * 2) break;
		if (Disk.Delete(*File.Name, false, false, true)) Total -= File.Size;
	}
}
