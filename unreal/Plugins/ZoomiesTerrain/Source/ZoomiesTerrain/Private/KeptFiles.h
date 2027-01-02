#pragma once

#include "CoreMinimal.h"
#include "QuietDownloads.h"

/** Files from the web that stay on the disk for the next flight. Make it on the game thread; Get may be called on any. */
class FKeptFiles : public TSharedFromThis<FKeptFiles, ESPMode::ThreadSafe>
{
public:
	/**
	 * Looks at a file, on some thread of the pool, and says whether it is a good one. First comes the one on the disk, if
	 * there is one, with bLast false. If that is missing or no good, a new one comes with bLast true: empty if it didn't
	 * come. Good new ones are kept.
	 */
	using FTake = TFunction<bool(const TArray<uint8>& File, bool bLast)>;

	/** Folder within Saved. Days: how long a file is good for, or 0 for ever. */
	FKeptFiles(TSharedRef<FQuietDownloads, ESPMode::ThreadSafe> InDownloads, const TCHAR* InFolder, int64 InMegabytes, int32 InDays = 0);

	void Get(const FString& Name, const FString& Url, FTake Take);
	/** From now on, a file that the server says it hasn't got comes as a single byte, and can be kept as that. Call it before the first Get. */
	void RememberMissing() { bMissing = true; }
	/** The same for a file whose address has to be found first. Find may be called on any thread, and calls back on any. */
	void Get(const FString& Name, TFunction<void(TFunction<void(const FString& Url)>)> Find, FTake Take);
	/** Deletes the oldest files once there are too many. */
	void Tidy() const;

private:
	void Keep(const FString& Path, const TArray<uint8>& File) const;

	const TSharedRef<FQuietDownloads, ESPMode::ThreadSafe> Downloads;
	const FString Folder;
	const int64 Most;
	const int32 Days;
	bool bMissing = false;
};
