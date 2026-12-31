#include "ZoomiesReport.h"

#include "HAL/PlatformProcess.h"
#include "Misc/OutputDeviceRedirector.h"
#include "Misc/Paths.h"

namespace
{
	FString Starter() { return FPaths::ConvertRelativePathToFull(FPaths::Combine(FPaths::ProjectDir(), TEXT("start.sh"))); }
}

bool ZoomiesReport::CanShow()
{
#if PLATFORM_MAC
	return FPaths::FileExists(Starter());
#else
	return false;
#endif
}

void ZoomiesReport::Show()
{
	if (!CanShow()) return;
	// The file is made from the log, so what is waiting to be written goes first.
	GLog->Flush();
	FProcHandle Handle = FPlatformProcess::CreateProc(TEXT("/bin/bash"), *FString::Printf(TEXT("\"%s\" --report"), *Starter()), true, true, true, nullptr, 0, nullptr, nullptr);
	FPlatformProcess::CloseProc(Handle);
}
