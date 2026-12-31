#include "ZoomiesCoreLog.h"

#include "Misc/CoreDelegates.h"
#include "Modules/ModuleManager.h"

#if PLATFORM_MAC
#include "HAL/PlatformStackWalk.h"
#include <dlfcn.h>
#include <mach-o/dyld.h>
#include <unistd.h>
#endif

DEFINE_LOG_CATEGORY(LogZoomies);

#if PLATFORM_MAC
/**
 * When the game stops, Unreal's own report leaves the lines of our code empty on a Mac. This names the plugin of each.
 * start.sh reads it, and opens the game again without that part. Runs while the game is breaking down: nothing here may
 * ask for memory, and it writes past Unreal's log.
 */
static void NameWhereItStopped()
{
	uint64 Stack[64];
	// Anything but null makes Unreal take the stack of what broke, not of this function.
	const uint32 Depth = FPlatformStackWalk::CaptureStackBackTrace(Stack, UE_ARRAY_COUNT(Stack), Stack);
	const uint32 Files = _dyld_image_count();
	for (uint32 Index = 0; Index < Depth; ++Index)
	{
		uint64 Start = 0;
		const char* File = nullptr;
		for (uint32 Other = 0; Other < Files; ++Other)
		{
			const uint64 At = reinterpret_cast<uint64>(_dyld_get_image_header(Other));
			if (At > Start && At <= Stack[Index])
			{
				Start = At;
				File = _dyld_get_image_name(Other);
			}
		}
		const char* Name = File ? strrchr(File, '/') : nullptr;
		if (!Name || !strstr(Name, "Zoomies")) continue;
		Dl_info Nearest = {};
		const bool bNamed = dladdr(reinterpret_cast<const void*>(Stack[Index]), &Nearest) != 0 && Nearest.dli_sname;
		char Line[512];
		snprintf(Line, sizeof(Line), "\nEarth Zoomies: stopped in %s +0x%llx %s\n", Name + 1,
			static_cast<unsigned long long>(Stack[Index] - Start), bNamed ? Nearest.dli_sname : "");
		write(STDOUT_FILENO, Line, strlen(Line));
	}
}
#endif

class FZoomiesCoreModule : public FDefaultModuleImpl
{
	virtual void StartupModule() override
	{
#if PLATFORM_MAC
		FCoreDelegates::OnHandleSystemError.AddStatic(&NameWhereItStopped);
#endif
	}
};

IMPLEMENT_MODULE(FZoomiesCoreModule, ZoomiesCore)
