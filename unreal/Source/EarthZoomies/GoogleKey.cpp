#include "GoogleKey.h"

#include "HAL/FileManager.h"
#include "HAL/PlatformMisc.h"
#include "HAL/PlatformProcess.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

#if PLATFORM_MAC || PLATFORM_LINUX
#include <sys/stat.h>
#endif

namespace
{
	FString KeyFolder()
	{
#if PLATFORM_MAC
		const FString Settings = FPaths::Combine(FPlatformMisc::GetEnvironmentVariable(TEXT("HOME")), TEXT("Library/Application Support"));
#else
		const FString Settings = FPlatformProcess::UserSettingsDir();
#endif
		return FPaths::Combine(Settings, TEXT("Earth Zoomies"));
	}

	FString KeyFile() { return FPaths::Combine(KeyFolder(), TEXT("google-maps-key")); }
}

bool GoogleKey::LooksRight(const FString& Key)
{
	if (Key.Len() < 20 || Key.Len() > 120) return false;
	for (const TCHAR Letter : Key)
	{
		const bool bFine = (Letter >= 'a' && Letter <= 'z') || (Letter >= 'A' && Letter <= 'Z')
			|| (Letter >= '0' && Letter <= '9') || Letter == '-' || Letter == '_';
		if (!bFine) return false;
	}
	return true;
}

FString GoogleKey::Load()
{
	FString Key;
	if (!FPaths::FileExists(KeyFile()) || !FFileHelper::LoadFileToString(Key, *KeyFile())) return FString();
	Key.TrimStartAndEndInline();
	return LooksRight(Key) ? Key : FString();
}

bool GoogleKey::Save(const FString& Key)
{
	if (!LooksRight(Key) || !IFileManager::Get().MakeDirectory(*KeyFolder(), /*Tree=*/true)) return false;
#if PLATFORM_MAC || PLATFORM_LINUX
	// Only this user may read it, from the first byte on.
	const mode_t Before = umask(0077);
#endif
	const bool bSaved = FFileHelper::SaveStringToFile(Key, *KeyFile(), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
#if PLATFORM_MAC || PLATFORM_LINUX
	umask(Before);
	chmod(TCHAR_TO_UTF8(*KeyFile()), S_IRUSR | S_IWUSR);
#endif
	return bSaved;
}

bool GoogleKey::Remove()
{
	return IFileManager::Get().Delete(*KeyFile(), /*RequireExists=*/false);
}
