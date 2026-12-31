#include "ZoomiesMaking.h"

#include "AssetCompilingManager.h"
#include "HAL/PlatformProcess.h"
#include "HAL/PlatformTime.h"
#include "ZoomiesCoreLog.h"

int32 UZoomiesMaking::FinishAll()
{
#if WITH_EDITOR
	constexpr double SayEvery = 5.0, GiveUpAfter = 300.0; // seconds, the second without anything getting done
	FAssetCompilingManager& Works = FAssetCompilingManager::Get();
	const double Start = FPlatformTime::Seconds();
	double Said = 0.0, Moved = Start;
	int32 Least = MAX_int32, Left = 0;
	while ((Left = Works.GetNumRemainingAssets()) > 0)
	{
		const double Now = FPlatformTime::Seconds();
		if (Left < Least)
		{
			Least = Left;
			Moved = Now;
		}
		if (Now - Moved > GiveUpAfter)
		{
			UE_LOG(LogZoomies, Warning, TEXT("Earth Zoomies: %d things are left, and nothing moves. The game finishes them later."), Left);
			return Left;
		}
		if (Now - Said > SayEvery)
		{
			UE_LOG(LogZoomies, Display, TEXT("Earth Zoomies: finishing, %d things to go"), Left);
			Said = Now;
		}
		Works.ProcessAsyncTasks(true);
		FPlatformProcess::Sleep(0.02f);
	}
	UE_LOG(LogZoomies, Display, TEXT("Earth Zoomies: finished, after %.0f s more"), FPlatformTime::Seconds() - Start);
#endif
	return 0;
}
