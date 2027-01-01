#include "ZoomiesCoreLog.h"

#include "Async/Async.h"
#include "AudioDevice.h"
#include "AudioThread.h"
#include "Engine/Engine.h"
#include "HAL/Event.h"
#include "Misc/CoreDelegates.h"
#include "Misc/QueuedThreadPool.h"
#include "Modules/ModuleManager.h"
#include <atomic>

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

/**
 * Waits until every job that stands in Unreal's line for threads has begun, 5 seconds at most. One job sent after them
 * proves nothing: they get a place at the same time, and any thread may be first to begin. So as many jobs as there are
 * places hold all of them at the same moment: then nobody before them waits any longer.
 */
static bool LetLineMove()
{
	struct FGate
	{
		std::atomic<int32> Inside{ 0 };
		FEventRef Full{ EEventMode::ManualReset };
	};
	const TSharedRef<FGate, ESPMode::ThreadSafe> Gate = MakeShared<FGate, ESPMode::ThreadSafe>();
	const FTimespan Longest = FTimespan::FromSeconds(5.0);
	const int32 Places = FMath::Max(1, GThreadPool->GetNumThreads());
	for (int32 Place = 0; Place < Places; ++Place)
	{
		AsyncPool(*GThreadPool, [Gate, Places, Longest]
		{
			if (++Gate->Inside == Places) Gate->Full->Trigger();
			else Gate->Full->Wait(Longest);
		}, nullptr, EQueuedWorkPriority::Normal);
	}
	return Gate->Full->Wait(Longest);
}

/**
 * Unreal 5.9 stops with an error on leaving when a piece of music still waits for a thread to read it: it takes the piece
 * out of the queue and goes on counting it (FAudioChunkCache, NumberOfLoadsInFlight). So here all sound ends, and the queue
 * moves on until those pieces have begun, which Unreal waits for correctly.
 */
static void LetSoundFinish()
{
	FAudioDeviceHandle Device = GEngine ? GEngine->GetMainAudioDevice() : FAudioDeviceHandle();
	if (!Device || !GThreadPool) return;
	Device->StopAllSounds(true);
	FAudioCommandFence Said;
	Said.BeginFence();
	Said.Wait();
	LetLineMove();
}

class FZoomiesCoreModule : public FDefaultModuleImpl
{
	virtual void StartupModule() override
	{
		FCoreDelegates::OnEnginePreExit.AddStatic(&LetSoundFinish);
#if PLATFORM_MAC
		FCoreDelegates::OnHandleSystemError.AddStatic(&NameWhereItStopped);
#endif
	}
};

IMPLEMENT_MODULE(FZoomiesCoreModule, ZoomiesCore)
